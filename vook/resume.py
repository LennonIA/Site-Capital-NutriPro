"""Currículos: validação segura do upload, extração de texto (sem API paga), minimização de dados e estruturação.

Princípios
- Receber o currículo nunca depende da leitura: se qualquer etapa falhar, o arquivo fica guardado e vai para revisão humana.
- Cada informação tem origem: declarado (candidato), extraido (lido do documento), inferido (dedução do sistema), revisado (pessoa).
- Nada é inventado: só entra o que está no texto. Dados pessoais irrelevantes ou sensíveis não são guardados no texto pesquisável.
"""
import base64
import binascii
import hashlib
import io
import re
import shutil
import subprocess
import tempfile
import time
import unicodedata
import zipfile
from datetime import date

MAX_BYTES = 5 * 1024 * 1024
RISKY_PDF = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/RichMedia", b"/XFA", b"/OpenAction")
EXTENSIONS = {"application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
              "application/msword": "doc", "image/png": "png", "image/jpeg": "jpg"}


# ------------------------------------------------------------------ texto
def fold(value):
    return "".join(c for c in unicodedata.normalize("NFKD", str(value or "").lower()) if not unicodedata.combining(c))


def canon(token):
    """Singular e masculino genérico, para casar 'padeiras' com 'Padeiro' e 'operadores' com 'operador'."""
    t = token
    if len(t) > 4:
        if t.endswith("oes") or t.endswith("aes"):
            t = t[:-3] + "ao"
        elif t.endswith("res") or t.endswith("zes"):
            t = t[:-2]
        elif t.endswith("ns"):
            t = t[:-2] + "m"
        elif t.endswith("s") and not t.endswith("ss"):
            t = t[:-1]
    if len(t) > 5:
        if t.endswith("eira"):
            t = t[:-4] + "eiro"
        elif t.endswith("ora"):
            t = t[:-3] + "or"
    return t


def tokens(text):
    return [canon(t) for t in re.findall(r"[a-z0-9]+", fold(text))]


def build_vocab(pairs):
    """pairs: [(frase, nome canônico)] -> {tupla de tokens: nome}. Usa o catálogo de profissões e seus sinônimos."""
    vocab = {}
    for phrase, label in pairs:
        key = tuple(tokens(phrase))
        if key and len(" ".join(key)) >= 4:
            vocab.setdefault(key, label)
    return vocab


def find_phrases(text, vocab, maxlen=5):
    """Encontra frases do vocabulário no texto (mais longa primeiro). Retorna lista de (nome, posição inicial)."""
    toks = tokens(text)
    found, i = [], 0
    while i < len(toks):
        hit = None
        for n in range(min(maxlen, len(toks) - i), 0, -1):
            label = vocab.get(tuple(toks[i:i + n]))
            if label:
                hit = (label, i, n)
                break
        if hit:
            found.append((hit[0], hit[1]))
            i += hit[2]
        else:
            i += 1
    return found


# ------------------------------------------------------------------ upload
def decode_upload(data, field, require):
    """Valida o arquivo recebido (base64) e devolve (nome, mime, bytes). Recusa conteúdo ativo e formatos fora da lista."""
    name = re.sub(r"[^\w.\- ]", "", field(data, "name", 120, False) or "curriculo")[:80] or "curriculo"
    raw = field(data, "data", 7_200_000)
    try:
        content = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        require(False, "Arquivo inválido.", 400)
    require(0 < len(content) <= MAX_BYTES, "O arquivo deve ter até 5 MB. Se for foto, aproxime o documento ou use outra foto.", 400)
    if content.startswith(b"%PDF-"):
        require(not any(m in content for m in RISKY_PDF), "PDF com conteúdo ativo (scripts ou anexos) não é aceito. Gere o PDF novamente ou envie uma foto.", 400)
        require(b"%%EOF" in content[-2048:], "PDF incompleto ou corrompido.", 400)
        return name, "application/pdf", content
    if content.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as z:
                names = z.namelist()
                require(len(names) < 800 and sum(i.file_size for i in z.infolist()) < 60_000_000, "Arquivo Word inválido.", 400)
                require("word/document.xml" in names, "Envie um arquivo Word (.docx), PDF ou foto.", 400)
                require(not any("vbaproject" in n.lower() or n.lower().startswith("word/embeddings") for n in names), "Documento com macros ou objetos embutidos não é aceito.", 400)
        except zipfile.BadZipFile:
            require(False, "Arquivo Word corrompido.", 400)
        return name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", content
    if content.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        require(not name.lower().endswith("m"), "Documento com macros não é aceito.", 400)
        return name, "application/msword", content
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        require(content.rstrip().endswith(b"IEND\xaeB`\x82"), "Imagem PNG incompleta ou corrompida.", 400)
        return name, "image/png", content
    if content.startswith(b"\xff\xd8\xff"):
        require(content.rstrip(b"\x00").endswith(b"\xff\xd9"), "Imagem JPG incompleta ou corrompida.", 400)
        return name, "image/jpeg", content
    require(False, "Formato não aceito. Envie PDF, Word (.docx/.doc) ou foto (JPG/PNG).", 400)


def sha(content):
    return hashlib.sha256(content).hexdigest()


# ------------------------------------------------------------------ extração de texto
def _run(cmd, timeout=40, stdin=None):
    try:
        out = subprocess.run(cmd, input=stdin, capture_output=True, timeout=timeout, check=False)
        return out.stdout.decode("utf-8", "replace") if out.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def extract_text(mime, content):
    """Retorna (texto, método). Texto vazio = precisa de leitura por OCR/pessoa; nunca levanta exceção."""
    try:
        if mime == "application/pdf":
            text = ""
            try:
                from pypdf import PdfReader
                reader = PdfReader(io.BytesIO(content))
                text = "\n".join((page.extract_text() or "") for page in reader.pages[:12])
            except Exception:  # noqa: BLE001
                text = ""
            if len(text.strip()) < 40 and shutil.which("pdftotext"):
                with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
                    f.write(content)
                    f.flush()
                    text = _run(["pdftotext", "-layout", "-l", "12", f.name, "-"])
            if len(text.strip()) >= 40:
                return text, "pdf-texto"
            if shutil.which("pdftoppm") and shutil.which("tesseract"):  # PDF escaneado
                with tempfile.TemporaryDirectory() as tmp:
                    with open(tmp + "/in.pdf", "wb") as f:
                        f.write(content)
                    _run(["pdftoppm", "-r", "200", "-l", "3", "-png", tmp + "/in.pdf", tmp + "/p"], 60)
                    import glob
                    text = "\n".join(_run(["tesseract", p, "-", "-l", "por"], 60) for p in sorted(glob.glob(tmp + "/p*.png")))
                if len(text.strip()) >= 40:
                    return text, "ocr-servidor"
            return "", ""
        if mime.endswith("wordprocessingml.document"):
            with zipfile.ZipFile(io.BytesIO(content)) as z:
                xml = z.read("word/document.xml").decode("utf-8", "replace")
            xml = re.sub(r"</w:p>", "\n", xml)
            xml = re.sub(r"<w:tab/>|<w:br/>", " ", xml)
            text = re.sub(r"<[^>]+>", "", xml)
            text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&apos;", "'")
            return text, "docx"
        if mime == "application/msword":
            if shutil.which("antiword"):
                with tempfile.NamedTemporaryFile(suffix=".doc") as f:
                    f.write(content)
                    f.flush()
                    text = _run(["antiword", f.name])
                    if text.strip():
                        return text, "doc"
            runs = re.findall(rb"(?:[\x20-\x7e\xc0-\xff]\x00){6,}", content)  # texto UTF-16 do formato antigo
            text = "\n".join(r.decode("utf-16-le", "ignore") for r in runs)
            return (text, "doc-basico") if len(text.strip()) > 80 else ("", "")
        if mime.startswith("image/") and shutil.which("tesseract"):
            with tempfile.NamedTemporaryFile(suffix=".img") as f:
                f.write(content)
                f.flush()
                text = _run(["tesseract", f.name, "-", "-l", "por"], 60)
            return (text, "ocr-servidor") if len(text.strip()) >= 20 else ("", "")
    except Exception:  # noqa: BLE001
        return "", ""
    return "", ""


# ------------------------------------------------------------------ minimização
DROP_LINE = re.compile(r"(estado civil|filhos?\b|religi|data de nascimento|nascid[oa]|\bidade\b|naturalidade|nacionalidade|\bsexo\b|\bra[cç]a\b|\bcor\b|\bcpf\b|\brg\b|t[ií]tulo de eleitor|\bpis\b|reservista|c[oô]njuge|gestante|deficien)", re.I)


def redact(text):
    """Remove do texto pesquisável dados pessoais irrelevantes ou sensíveis e identificadores (CPF, telefones, e-mails)."""
    kept = []
    for line in str(text or "").splitlines():
        if DROP_LINE.search(line):
            continue
        line = re.sub(r"\b\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2}\b", "[doc]", line)
        line = re.sub(r"\b\d{2}[.\s]?\d{3}[.\s]?\d{3}[/\s]?\d{4}[-\s]?\d{2}\b", "[doc]", line)
        line = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "[e-mail]", line)
        line = re.sub(r"\(?\b\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}\b", "[telefone]", line)
        if line.strip():
            kept.append(line.strip())
    return "\n".join(kept)[:20000]


# ------------------------------------------------------------------ estruturação
MONTHS = {"jan": 1, "fev": 2, "mar": 3, "abr": 4, "mai": 5, "jun": 6, "jul": 7, "ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12}
_D = r"(?:(?:\d{1,2}[/.]){0,2}|(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?[/\s]*(?:de\s+)?)(?:19|20)\d{2}"
RANGE = re.compile(r"(" + _D + r")\s*(?:a|à|até|ate|-|–|—)\s*(" + _D + r"|atual(?:mente)?|presente|hoje|até o momento)", re.I)
NOW_WORD = re.compile(r"atual|presente|hoje|momento", re.I)
EDU = re.compile(r"(ensino|forma[cç][aã]o|gradua[cç][aã]o|col[eé]gio|escola|faculdade|universidade|bacharel|tecn[oó]logo|supletivo|\beja\b|conclu[ií]d[oa])", re.I)
COMPANY_WORDS = re.compile(r"(ltda|\bme\b|s/?a\b|eireli|padaria|panificadora|confeitaria|restaurante|lanchonete|mercado|supermercado|atacad|hotel|pousada|ind[uú]stria|f[aá]brica|buffet|bar\b|pizzaria|hamburgueria|cozinha|a[cç]ougue|rede\b|grupo\b|cia\b)", re.I)
SEGMENTS = {"padaria": ("padaria", "panificadora", "confeitaria"), "restaurante": ("restaurante", "pizzaria", "churrascaria", "buffet", "hamburgueria"),
            "supermercado": ("supermercado", "mercado", "atacado", "hipermercado"), "indústria": ("indústria", "industria", "fábrica", "fabrica", "frigorífico"),
            "hotel": ("hotel", "pousada", "resort"), "lanchonete": ("lanchonete", "cafeteria", "café", "cafe")}
SKILLS = {
    "fermentação": ("fermentacao", "massa madre", "fermentacao natural"), "massas": ("massas", "massa folhada", "massa de pizza"), "pães": ("paes", "pao frances", "pao de queijo"),
    "bolos": ("bolos", "bolo"), "confeitaria": ("confeitaria", "confeitar", "doces finos"), "salgados": ("salgados", "coxinha", "empada", "pastel", "esfiha"),
    "pizza": ("pizza", "pizzaria"), "chapa": ("chapa", "chapeiro", "hamburguer", "lanche"), "atendimento ao cliente": ("atendimento", "atendimento ao cliente"),
    "caixa": ("caixa", "frente de caixa", "pdv", "fechamento de caixa"), "estoque": ("estoque", "inventario", "reposicao"), "higiene e boas práticas": ("boas praticas", "higiene", "bpf", "appcc"),
    "manipulação de alimentos": ("manipulacao de alimentos", "manipulador de alimentos"), "produção industrial": ("producao industrial", "linha de producao", "industria alimenticia", "producao em escala"),
    "forno": ("forno", "forneiro"), "cozinha": ("cozinha", "cozinheiro", "preparo de alimentos"), "açougue": ("acougue", "cortes de carne"), "frios e laticínios": ("frios", "laticinios", "fatiador"),
    "limpeza": ("limpeza", "higienizacao", "servicos gerais"), "liderança de equipe": ("lideranca", "supervisao", "encarregado", "gestao de equipe"), "ficha técnica": ("ficha tecnica", "fichas tecnicas"),
    "vendas": ("vendas", "vendedor", "venda"), "embalagem": ("embalagem", "embalar", "empacotamento"),
}
COURSE_LINE = re.compile(r"(curso|capacita[cç][aã]o|treinamento|certifica[cç][aã]o|\bnr[- ]?\d+|senai|senac|boas pr[aá]ticas|manipula[cç][aã]o de alimentos|appcc|workshop)", re.I)
NUMWORDS = {"um": 1, "uma": 1, "dois": 2, "duas": 2, "tres": 3, "quatro": 4, "cinco": 5, "seis": 6, "sete": 7, "oito": 8, "nove": 9, "dez": 10, "onze": 11, "doze": 12, "quinze": 15, "vinte": 20}
STATED = re.compile(r"(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte)\s+(anos?|meses)(?:\s+de\s+experiencia)?(?:\s+(?:como|em|na|no|de|com))?\s+([a-z ]{3,40})")


def ym_of(text):
    """'03/2021', 'mar/2021', '01/03/2021', '2021' -> (ano, mês|None)."""
    t = fold(text)
    m = re.search(r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-]((?:19|20)\d{2})\b", t)
    if m and 1 <= int(m.group(2)) <= 12:
        return int(m.group(3)), int(m.group(2))
    m = re.search(r"\b(0?[1-9]|1[0-2])[/.\-]((?:19|20)\d{2})\b", t)
    if m:
        return int(m.group(2)), int(m.group(1))
    m = re.search(r"\b(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?[/\s]*(?:de\s+)?((?:19|20)\d{2})\b", t)
    if m:
        return int(m.group(2)), MONTHS[m.group(1)]
    m = re.search(r"\b((?:19|20)\d{2})\b", t)
    return (int(m.group(1)), None) if m else None


def _clean(value):
    return re.sub(r"\s+", " ", str(value or "").replace("|", " ").replace("•", " ")).strip(" :;,-–—.")


def months_between(start, end):
    (y1, m1), (y2, m2) = start, end
    m1, m2 = m1 or 1, m2 or 12
    return max(1, (y2 - y1) * 12 + (m2 - m1) + 1)


def union_months(intervals):
    """Soma meses sem contar períodos sobrepostos. intervals: [(ym_inicio, ym_fim)] com ym = ano*12+mês-1."""
    total, end = 0, -1
    for a, b in sorted(i for i in intervals if i[0] is not None and i[1] is not None and i[1] >= i[0]):
        a = max(a, end + 1)
        if b >= a:
            total += b - a + 1
            end = b
    return total


def parse(text, vocab):
    """Estrutura o texto: experiências (função, empresa, período), funções, competências, cursos e segmentos.
    Tudo marcado como 'extraido' (ou 'inferido'); nada é inventado."""
    today = date.today()
    lines = [re.sub(r"\s+", " ", l).strip() for l in str(text or "").splitlines() if l.strip()]
    experiences, claimed = [], set()
    for i, line in enumerate(lines):
        m = RANGE.search(line)
        if not m:
            continue
        if EDU.search(line) or (i and EDU.search(lines[i - 1]) and not COMPANY_WORDS.search(line)):
            continue
        start = ym_of(m.group(1))
        end = (today.year, today.month) if NOW_WORD.search(m.group(2)) else ym_of(m.group(2))
        if not start or not end or end < start or start[0] < 1970:
            continue
        rest = RANGE.sub(" ", line)
        around = [rest] + ([lines[i - 1]] if i else []) + ([lines[i + 1]] if i + 1 < len(lines) else [])
        role = ""
        for chunk in around:
            hits = find_phrases(chunk, vocab)
            if hits:
                role = hits[0][0]
                break
        pieces = [p for p in (_clean(x) for x in re.split(r"\s*(?:\||—|–|\s-\s|,|\(|\)|·|\bna\b|\bno\b|\bem\b)\s*", rest)) if len(p) >= 3]
        labelled = ""
        for j in range(max(0, i - 2), min(len(lines), i + 3)):
            lm = re.match(r"(?:empresa|empregador|local|estabelecimento)\s*[:\-]\s*(.+)", lines[j], re.I)
            if lm:
                labelled = _clean(lm.group(1))
        company = labelled
        if not company:
            pool = pieces + [_clean(x) for x in re.split(r"\s*(?:\||—|–|\s-\s|,)\s*", lines[i - 1])] if i else pieces
            for p in pool:
                if COMPANY_WORDS.search(p) and fold(p) != fold(role):
                    company = p
                    break
            if not company:
                company = next((p for p in pieces if fold(p) != fold(role) and not find_phrases(p, vocab) and p[:1].isupper()), "")
        a, b = start[0] * 12 + (start[1] or 1) - 1, end[0] * 12 + (end[1] or 12) - 1
        if not start[1] and not end[1] and not NOW_WORD.search(m.group(2)):
            b = max(a + 5, end[0] * 12 - 1)  # só anos (2019 a 2024): conta 5 anos, sem arredondar a favor do candidato
        if not NOW_WORD.search(m.group(2)) and not end[1] and end[0] == today.year:
            b = min(b, today.year * 12 + today.month - 1)
        experiences.append({"role": role, "company": company[:90], "period": f"{m.group(1).strip()} a {m.group(2).strip()}"[:40],
                            "start_ym": a, "end_ym": b, "months": b - a + 1})
    # afirmações explícitas: "5 anos de experiência como padeiro"
    stated = {}
    for m in STATED.finditer(fold(text)):
        n = int(m.group(1)) if m.group(1).isdigit() else NUMWORDS.get(m.group(1), 0)
        months = n * (12 if m.group(2).startswith("ano") else 1)
        hits = find_phrases(m.group(3), vocab)
        if hits and 0 < months <= 600:
            stated[hits[0][0]] = max(stated.get(hits[0][0], 0), months)
    roles = {}
    for e in experiences:
        if e["role"]:
            roles.setdefault(e["role"], []).append((e["start_ym"], e["end_ym"]))
    role_years = {r: round(union_months(v) / 12 * 2) / 2 for r, v in roles.items()}
    for r, months in stated.items():
        role_years[r] = max(role_years.get(r, 0), round(months / 12 * 2) / 2)
    objective = ""
    for l in lines:
        if re.match(r"(objetivo|interesse|pretens[aã]o|cargo pretendido|vaga pretendida)", fold(l)):
            objective += " " + l
    desired = {label for label, _ in find_phrases(objective, vocab)}
    mentioned = {label for label, _ in find_phrases(" ".join(l for l in lines if not COURSE_LINE.search(l)), vocab)}
    folded = " " + " ".join(tokens(text)) + " "
    skills = sorted(name for name, phrases in SKILLS.items() if any(" " + " ".join(tokens(p)) + " " in folded for p in phrases))
    courses = []
    for l in lines:
        if COURSE_LINE.search(l) and 6 <= len(l) <= 120 and not RANGE.search(l) and l not in courses:
            courses.append(l)
    segments, inferred_skills = set(), set()
    for e in experiences:
        blob = fold(e["company"])
        for seg, words in SEGMENTS.items():
            if any(fold(w) in blob for w in words):
                segments.add(seg)
        if any(w in blob for w in ("industria", "fabrica", "frigorifico")):
            inferred_skills.add("produção industrial")
    all_ranges = [(e["start_ym"], e["end_ym"]) for e in experiences]
    total_years = round(union_months(all_ranges) / 12 * 2) / 2
    if stated and not total_years:
        total_years = max(round(m / 12 * 2) / 2 for m in stated.values())
    return {"experiences": experiences[:15], "role_years": role_years, "desired": sorted(desired), "mentioned": sorted(mentioned - desired),
            "skills": skills, "inferred_skills": sorted(inferred_skills - set(skills)), "courses": courses[:12], "segments": sorted(segments), "years": total_years}
