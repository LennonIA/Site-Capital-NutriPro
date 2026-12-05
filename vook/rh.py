"""Capital Nutri RH · Central de Inteligência de RH e Banco de Talentos.

Reaproveita do projeto original: catálogo de profissões (e seus sinônimos), perfil de profissional, matching explicável,
agenda/entrevistas, WhatsApp e auditoria. Tudo aqui é auxílio ao gestor: nenhuma decisão de contratação é automática.
"""
import json
import re
import secrets
import time
from datetime import date, datetime, timedelta

import commerce
import messaging
import professions
import resume

DAY = 86400
AVAIL = {"imediata": "Imediata", "15_dias": "Em até 15 dias", "30_dias": "Em até 30 dias", "temporario": "Somente temporário / diárias", "aberto": "Empregado, aberto a propostas"}
STATUS = {"novo": "Novo", "em_analise": "Em análise", "disponivel": "Disponível", "em_processo": "Em processo", "contratado": "Contratado", "inativo": "Inativo"}
STAGES = [("curriculo_recebido", "Currículo recebido"), ("em_analise", "Em análise"), ("pre_selecionado", "Pré-selecionado"), ("contato_realizado", "Contato realizado"),
          ("entrevista_agendada", "Entrevista agendada"), ("entrevistado", "Entrevistado"), ("aprovado", "Aprovado"), ("documentacao_pendente", "Documentação pendente"), ("contratado", "Contratado")]
STAGE_KEYS = [k for k, _ in STAGES]
KINDS = {"abertura": "Abertura de loja", "producao": "Equipe de produção", "reposicao": "Reposição de funcionários", "atendimento": "Equipe de atendimento", "temporario": "Profissionais temporários"}
CONSENT_VERSION = "2026-12-02"
SENSITIVE_QUERY = {"mulher", "mulheres", "homem", "homens", "feminino", "feminina", "masculino", "jovem", "jovens", "idoso", "idosa", "idosos", "gestante", "casada", "casado", "solteira", "solteiro",
                   "negro", "negra", "branca", "branco", "evangelico", "evangelica", "catolico", "catolica", "religiao", "deficiente", "pcd", "aparencia", "gordo", "magra", "idade", "filhos", "nascido"}
NUMWORDS = resume.NUMWORDS
DEFAULT_QUESTIONNAIRES = [
    ("Entrevista padrão", "entrevista", ["Experiência na função", "Conhecimento técnico", "Higiene e boas práticas", "Comunicação", "Disponibilidade de horário", "Postura profissional"]),
    ("Avaliação técnica · produção (padaria/confeitaria)", "tecnica", ["Técnica e acabamento", "Organização da bancada", "Seguir receita e ficha técnica", "Ritmo e produtividade", "Higiene e segurança"]),
    ("Avaliação · atendimento e caixa", "tecnica", ["Atendimento ao cliente", "Operação de caixa/PDV", "Cálculo e conferência", "Organização do balcão", "Trabalho em equipe"]),
]
FEATURE_KEYS = ("rh", "marketplace", "finance", "founders")


def now():
    return int(time.time())


def fold(v):
    return resume.fold(v)


def norm_phone(p):
    d = "".join(ch for ch in str(p or "") if ch.isdigit())
    if len(d) >= 12 and d.startswith("55"):
        d = d[2:]
    return d


def ym_now():
    t = date.today()
    return t.year * 12 + t.month - 1


def jdump(x):
    return json.dumps(x, ensure_ascii=False)


def rows(db, sql, args=()):
    return [dict(r) for r in db.execute(sql, args)]


def setting_int(db, key, default):
    try:
        return int(commerce.setting(db, key) or default)
    except ValueError:
        return default


# ------------------------------------------------------------------ vocabulário de profissões (catálogo reaproveitado)
_vocab_cache = {}


def vocab(db):
    sig = (db.execute("SELECT count(*) FROM catalog WHERE kind='role'").fetchone()[0], db.execute("SELECT count(*) FROM profession_alias").fetchone()[0])
    if _vocab_cache.get("sig") != sig:
        pairs = [(r[0], r[0]) for r in db.execute("SELECT label FROM catalog WHERE kind='role'")] + [(r[0], r[1]) for r in db.execute("SELECT alias,label FROM profession_alias")]
        _vocab_cache.update(sig=sig, vocab=resume.build_vocab(pairs))
    return _vocab_cache["vocab"]


def seed(db):
    for key in ("auto_parse", "auto_dedupe", "auto_suggest"):
        db.execute("INSERT OR IGNORE INTO setting(key,value,updated) VALUES (?,?,unixepoch())", ("rh_" + key, "1"))
    db.execute("INSERT OR IGNORE INTO setting(key,value,updated) VALUES ('rh_retention_months','12',unixepoch())")
    db.execute("INSERT OR IGNORE INTO setting(key,value,updated) VALUES ('rh_bank_retention_months','24',unixepoch())")
    if not db.execute("SELECT 1 FROM rh_questionnaire").fetchone():
        for title, kind, criteria in DEFAULT_QUESTIONNAIRES:
            db.execute("INSERT INTO rh_questionnaire(title,kind,criteria) VALUES (?,?,?)", (title, kind, jdump(criteria)))


def log_auto(db, key, detail):
    db.execute("INSERT INTO rh_automation_log(key,detail,created) VALUES (?,?,unixepoch())", (key, detail[:300]))


def enabled(db, key):
    return commerce.setting(db, "rh_" + key) != "0"


# ------------------------------------------------------------------ candidatos
def add_role(db, cid, role, kind, source, years=None):
    db.execute("INSERT OR IGNORE INTO rh_role(candidate_id,role,kind,years,source) VALUES (?,?,?,?,?)", (cid, role, kind, years, source))


def role_label(db, text):
    return professions.normalize(db, text, "currículo") if text.strip() else ""


def recalc(db, cid):
    """Anos de experiência = união dos períodos (declarados e lidos), sem contar sobreposição."""
    spans = [(r["start_ym"], r["end_ym"]) for r in db.execute("SELECT start_ym,end_ym FROM rh_experience WHERE candidate_id=?", (cid,)) if r["start_ym"] is not None]
    declared = sum((r["months"] or 0) for r in db.execute("SELECT months FROM rh_experience WHERE candidate_id=? AND start_ym IS NULL", (cid,)))
    stated = db.execute("SELECT max(years) FROM rh_role WHERE candidate_id=? AND years IS NOT NULL", (cid,)).fetchone()[0] or 0
    years = max(round((resume.union_months(spans) + declared) / 12 * 2) / 2, 0)
    db.execute("UPDATE rh_candidate SET years_exp=?,updated=? WHERE id=?", (max(years, stated if not spans else 0), now(), cid))


def role_years_from_experiences(db, cid):
    per = {}
    for r in db.execute("SELECT role,start_ym,end_ym,months FROM rh_experience WHERE candidate_id=? AND role<>''", (cid,)):
        per.setdefault(r["role"], []).append(r)
    for role, items in per.items():
        spans = [(i["start_ym"], i["end_ym"]) for i in items if i["start_ym"] is not None]
        months = resume.union_months(spans) + sum((i["months"] or 0) for i in items if i["start_ym"] is None)
        db.execute("UPDATE rh_role SET years=? WHERE candidate_id=? AND role=? AND source IN ('declarado','extraido','revisado') AND kind IN ('exercida','principal')",
                   (round(months / 12 * 2) / 2, cid, role))


def apply_parse(db, cid, file_id, text, method):
    """Guarda o texto (minimizado) e estrutura os dados. Informações já confirmadas por pessoa são preservadas."""
    clean = resume.redact(text)
    db.execute("UPDATE rh_file SET text=?,method=? WHERE id=?", (clean, method, file_id))
    if not clean.strip():
        db.execute("UPDATE rh_candidate SET parse_status='revisar',updated=? WHERE id=?", (now(), cid))
        return {"read": False}
    data = resume.parse(clean, vocab(db))
    db.execute("DELETE FROM rh_role WHERE candidate_id=? AND source IN ('extraido','inferido')", (cid,))
    db.execute("DELETE FROM rh_skill WHERE candidate_id=? AND source IN ('extraido','inferido')", (cid,))
    db.execute("DELETE FROM rh_experience WHERE candidate_id=? AND source='extraido' AND confirmed=0", (cid,))
    db.execute("DELETE FROM rh_course WHERE candidate_id=? AND source='extraido'", (cid,))
    for e in data["experiences"]:
        db.execute("INSERT INTO rh_experience(candidate_id,role,company,period,start_ym,end_ym,months,source) VALUES (?,?,?,?,?,?,?,'extraido')",
                   (cid, e["role"], e["company"], e["period"], e["start_ym"], e["end_ym"], e["months"]))
    for role, years in data["role_years"].items():
        add_role(db, cid, role, "exercida", "extraido", years)
    for role in data["desired"]:
        add_role(db, cid, role, "desejada", "extraido")
    for role in data["mentioned"]:
        add_role(db, cid, role, "secundaria", "extraido")
    for skill in data["skills"]:
        db.execute("INSERT OR IGNORE INTO rh_skill VALUES (?,?,?)", (cid, skill, "extraido"))
    for skill in data["inferred_skills"]:
        db.execute("INSERT OR IGNORE INTO rh_skill VALUES (?,?,?)", (cid, skill, "inferido"))
    for seg in data["segments"]:
        db.execute("INSERT OR IGNORE INTO rh_skill VALUES (?,?,?)", (cid, "experiência em " + seg, "inferido"))
    for course in data["courses"]:
        db.execute("INSERT INTO rh_course(candidate_id,title,source) VALUES (?,?,'extraido')", (cid, course))
    recalc(db, cid)
    found = bool(data["experiences"] or data["skills"] or data["role_years"])
    db.execute("UPDATE rh_candidate SET parse_status=? WHERE id=? AND parse_status<>'revisado'", ("lido" if found else "revisar", cid))
    log_auto(db, "auto_parse", f"candidato {cid}: {len(data['experiences'])} experiência(s), {len(data['skills'])} competência(s) [{method}]")
    return {"read": True, "experiences": len(data["experiences"])}


def process_pending(connect, limit=10):
    """Lê currículos recebidos (em segundo plano). Falhas deixam o candidato em 'revisar' sem perder o arquivo."""
    done = 0
    with connect() as db:
        if not enabled(db, "auto_parse"):
            return 0
        pending = db.execute("""SELECT f.id,f.candidate_id,f.mime,f.payload FROM rh_file f JOIN rh_candidate c ON c.id=f.candidate_id
            WHERE c.parse_status='pendente' AND f.text='' ORDER BY f.id LIMIT ?""", (limit,)).fetchall()
    for f in pending:
        text, method = resume.extract_text(f["mime"], f["payload"])
        with connect() as db:
            apply_parse(db, f["candidate_id"], f["id"], text, method or "sem-texto")
        done += 1
    return done


def find_duplicates(db, cid):
    c = db.execute("SELECT * FROM rh_candidate WHERE id=?", (cid,)).fetchone()
    reasons = {}
    if c["phone_norm"]:
        for r in db.execute("SELECT id FROM rh_candidate WHERE phone_norm=? AND id<>? AND anonymized=0 AND merged_into IS NULL", (c["phone_norm"], cid)):
            reasons.setdefault(r["id"], []).append("mesmo WhatsApp")
    if c["email"]:
        for r in db.execute("SELECT id FROM rh_candidate WHERE lower(email)=lower(?) AND id<>? AND anonymized=0 AND merged_into IS NULL", (c["email"], cid)):
            reasons.setdefault(r["id"], []).append("mesmo e-mail")
    key = fold(c["name"]).strip()
    for r in db.execute("SELECT id,name FROM rh_candidate WHERE lower(city)=lower(?) AND id<>? AND anonymized=0 AND merged_into IS NULL", (c["city"], cid)):
        if fold(r["name"]).strip() == key:
            reasons.setdefault(r["id"], []).append("mesmo nome e cidade")
    for other, whys in reasons.items():
        why = " + ".join(whys)
        a, b = min(other, cid), max(other, cid)
        db.execute("INSERT OR IGNORE INTO rh_duplicate(a,b,reason,created) VALUES (?,?,?,unixepoch())", (a, b, why))
    h = db.execute("SELECT candidate_id FROM rh_file WHERE sha256=(SELECT sha256 FROM rh_file WHERE candidate_id=? ORDER BY id DESC LIMIT 1) AND candidate_id<>?", (cid, cid)).fetchone()
    if h:
        a, b = min(h[0], cid), max(h[0], cid)
        db.execute("INSERT OR IGNORE INTO rh_duplicate(a,b,reason,created) VALUES (?,?,?,unixepoch())", (a, b, "mesmo arquivo de currículo"))
    return len(reasons)


def submit(db, data, field, number, require, ip_source=""):
    """Candidatura pública (sem conta). Dados declarados; leitura do currículo acontece depois e é revisável."""
    require(not data.get("website"), "Dados inválidos.", 400)
    require(data.get("consent") is True, "Para enviar, é preciso autorizar o uso dos dados na seleção (aviso de privacidade).", 400)
    name = field(data, "name", 120)
    require(len(name) >= 3 and " " in name.strip(), "Informe o nome completo.", 400)
    phone = "".join(ch for ch in field(data, "phone", 30) if ch.isdigit())
    require(10 <= len(phone) <= 13, "WhatsApp inválido. Use DDD + número.", 400)
    email = field(data, "email", 254, False).lower()
    require(not email or (email.count("@") == 1 and "." in email.split("@")[1]), "E-mail inválido.", 400)
    city = field(data, "city", 80)
    primary = role_label(db, field(data, "primary_role", 80))
    require(primary, "Informe sua profissão principal.", 400)
    avail = field(data, "availability", 20, False) or "imediata"
    require(avail in AVAIL, "Disponibilidade inválida.", 400)
    others = data.get("secondary_roles") or []
    require(isinstance(others, list) and len(others) <= 8 and all(isinstance(x, str) and len(x) <= 80 for x in others), "Funções inválidas.", 400)
    exps = data.get("experiences") or []
    require(isinstance(exps, list) and len(exps) <= 5, "Experiências inválidas.", 400)
    text = field(data, "experience_text", 2500, False)
    file = data.get("file") if isinstance(data.get("file"), dict) else None
    require(file or text.strip() or exps, "Envie seu currículo ou conte um pouco da sua experiência.", 400)
    salary = number(data, "salary", 0, 100000) if data.get("salary") not in (None, "") else 0
    opening = None
    if data.get("opening") not in (None, "", 0):
        opening = db.execute("SELECT o.id FROM rh_opening o JOIN rh_project p ON p.id=o.project_id WHERE o.id=? AND o.public=1 AND p.status='aberto'", (number(data, "opening", 1),)).fetchone()
        require(opening, "Esta vaga não está mais disponível.", 404)
    stored = resume.decode_upload(file, field, require) if file else None
    bank = data.get("bank_consent") is True
    cid = db.execute("""INSERT INTO rh_candidate(name,phone,phone_norm,email,city,neighborhood,primary_role,experience_text,availability,salary,temp_ok,
        consent_at,consent_version,bank_consent,bank_consent_at,source,opening_id,parse_status,created,updated)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,unixepoch(),?,?,CASE WHEN ? THEN unixepoch() END,?,?,?,unixepoch(),unixepoch())""",
                     (name, phone, norm_phone(phone), email, city, field(data, "neighborhood", 80, False), primary, text, avail, salary, int(data.get("temp_ok") is True),
                      CONSENT_VERSION, int(bank), int(bank), ip_source[:120], opening["id"] if opening else None, "pendente" if stored else "sem_curriculo")).lastrowid
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:  # protocolo aleatório: não dá para adivinhar o de outra pessoa
        protocol = "CNR-" + "".join(secrets.choice(alphabet) for _ in range(6))
        if not db.execute("SELECT 1 FROM rh_candidate WHERE protocol=?", (protocol,)).fetchone():
            break
    db.execute("UPDATE rh_candidate SET protocol=? WHERE id=?", (protocol, cid))
    add_role(db, cid, primary, "principal", "declarado")
    for r in others:
        label = role_label(db, r)
        if label and label != primary:
            add_role(db, cid, label, "secundaria", "declarado")
    for e in exps:
        if not isinstance(e, dict):
            continue
        role, company, tempo = role_label(db, str(e.get("role") or "")[:80]), str(e.get("company") or "")[:90], str(e.get("time") or "")[:30]
        if not (role or company):
            continue
        months = 0
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*(ano|mes)", fold(tempo))
        if m:
            months = int(round(float(m.group(1).replace(",", ".")) * (12 if m.group(2) == "ano" else 1)))
        db.execute("INSERT INTO rh_experience(candidate_id,role,company,period,months,source) VALUES (?,?,?,?,?,'declarado')", (cid, role, company, tempo, months or None))
        if role:
            add_role(db, cid, role, "exercida", "declarado", round(months / 12 * 2) / 2 if months else None)
    if stored:
        name_f, mime, content = stored
        db.execute("INSERT INTO rh_file(candidate_id,name,mime,size,sha256,payload,created) VALUES (?,?,?,?,?,?,unixepoch())", (cid, name_f, mime, len(content), resume.sha(content), content))
    recalc(db, cid)
    if opening:
        db.execute("INSERT OR IGNORE INTO rh_application(candidate_id,opening_id,stage,source,created,updated) VALUES (?,?,'curriculo_recebido','portal',unixepoch(),unixepoch())", (cid, opening["id"]))
        db.execute("INSERT INTO rh_stage_log(application_id,from_stage,to_stage,note,created) SELECT id,NULL,'curriculo_recebido','Candidatura pelo portal',unixepoch() FROM rh_application WHERE candidate_id=? AND opening_id=?", (cid, opening["id"]))
    if enabled(db, "auto_dedupe"):
        n = find_duplicates(db, cid)
        if n:
            log_auto(db, "auto_dedupe", f"candidato {cid}: {n} possível(is) duplicidade(s)")
    return {"protocol": protocol, "candidate": cid}


def anonymize(db, cid, reason="solicitação do titular"):
    for t in ("rh_file", "rh_role", "rh_skill", "rh_experience", "rh_course", "rh_note"):
        db.execute(f"DELETE FROM {t} WHERE candidate_id=?", (cid,))
    db.execute("""UPDATE rh_candidate SET name='Dados removidos',phone='',phone_norm='',email='',city='',neighborhood='',primary_role='',experience_text='',admin_notes='',
        temp_notes='',salary=0,years_exp=0,bank_consent=0,user_id=NULL,anonymized=1,status='inativo',parse_status='sem_curriculo',updated=unixepoch() WHERE id=?""", (cid,))
    db.execute("UPDATE rh_duplicate SET status='dismissed' WHERE (a=? OR b=?) AND status='pending'", (cid, cid))
    log_auto(db, "lgpd", f"candidato {cid} anonimizado ({reason})")


def retention(db):
    """Prazos de retenção: sem banco de talentos e sem processo ativo -> anonimiza; com banco -> prazo maior."""
    short, long_ = setting_int(db, "rh_retention_months", 12), setting_int(db, "rh_bank_retention_months", 24)
    n = 0
    for c in db.execute("""SELECT c.id,c.bank_consent,c.updated FROM rh_candidate c WHERE c.anonymized=0 AND c.status NOT IN ('contratado')
            AND NOT EXISTS (SELECT 1 FROM rh_application a WHERE a.candidate_id=c.id AND a.result IS NULL AND a.stage<>'contratado')""").fetchall():
        limit = (long_ if c["bank_consent"] else short) * 30 * DAY
        if c["updated"] < now() - limit:
            anonymize(db, c["id"], "prazo de retenção")
            n += 1
    return n


def merge(db, keep, drop):
    k, d = (db.execute("SELECT * FROM rh_candidate WHERE id=?", (x,)).fetchone() for x in (keep, drop))
    for col in ("email", "neighborhood", "experience_text", "admin_notes"):
        if not k[col] and d[col]:
            db.execute(f"UPDATE rh_candidate SET {col}=? WHERE id=?", (d[col], keep))
    db.execute("UPDATE rh_candidate SET bank_consent=max(bank_consent,?),temp_ok=max(temp_ok,?),salary=CASE WHEN salary=0 THEN ? ELSE salary END WHERE id=?", (d["bank_consent"], d["temp_ok"], d["salary"], keep))
    db.execute("UPDATE rh_file SET candidate_id=? WHERE candidate_id=?", (keep, drop))
    for t, cols in (("rh_role", "role,kind,years,source"), ("rh_skill", "skill,source")):
        for r in db.execute(f"SELECT {cols} FROM {t} WHERE candidate_id=?", (drop,)).fetchall():
            ph = ",".join("?" * (len(r) + 1))
            db.execute(f"INSERT OR IGNORE INTO {t}(candidate_id,{cols}) VALUES ({ph})", (keep, *tuple(r)))
        db.execute(f"DELETE FROM {t} WHERE candidate_id=?", (drop,))
    for t in ("rh_experience", "rh_course", "rh_note", "rh_wa_log"):
        db.execute(f"UPDATE {t} SET candidate_id=? WHERE candidate_id=?", (keep, drop))
    for a in db.execute("SELECT id,opening_id FROM rh_application WHERE candidate_id=?", (drop,)).fetchall():
        if db.execute("SELECT 1 FROM rh_application WHERE candidate_id=? AND opening_id=?", (keep, a["opening_id"])).fetchone():
            db.execute("DELETE FROM rh_stage_log WHERE application_id=?", (a["id"],))
            db.execute("DELETE FROM rh_interview WHERE application_id=?", (a["id"],))
            db.execute("DELETE FROM rh_application WHERE id=?", (a["id"],))
        else:
            db.execute("UPDATE rh_application SET candidate_id=? WHERE id=?", (keep, a["id"]))
    db.execute("""UPDATE rh_candidate SET merged_into=?,anonymized=1,name='(cadastro mesclado)',phone='',phone_norm='',email='',city='',neighborhood='',primary_role='',experience_text='',status='inativo' WHERE id=?""", (keep, drop))
    db.execute("UPDATE rh_duplicate SET status='merged' WHERE (a=? AND b=?) OR (a=? AND b=?)", (keep, drop, drop, keep))
    recalc(db, keep)


# ------------------------------------------------------------------ busca (filtros + linguagem natural)
def load_bundle(db, ids=None):
    """Carrega candidatos com funções, competências, experiências e texto em poucas consultas."""
    where = "c.anonymized=0 AND c.merged_into IS NULL"
    cands = {r["id"]: dict(r) for r in db.execute(f"SELECT c.* FROM rh_candidate c WHERE {where}")}
    if ids is not None:
        cands = {i: c for i, c in cands.items() if i in ids}
    for c in cands.values():
        c.update(roles=[], skills=set(), exps=[], text="", courses=[])
    for r in db.execute("SELECT candidate_id,role,kind,years,source FROM rh_role"):
        if r["candidate_id"] in cands:
            cands[r["candidate_id"]]["roles"].append(dict(r))
    for r in db.execute("SELECT candidate_id,skill FROM rh_skill"):
        if r["candidate_id"] in cands:
            cands[r["candidate_id"]]["skills"].add(r["skill"])
    for r in db.execute("SELECT candidate_id,role,company,period,months,source FROM rh_experience"):
        if r["candidate_id"] in cands:
            cands[r["candidate_id"]]["exps"].append(dict(r))
    for r in db.execute("SELECT candidate_id,group_concat(text,' ') t FROM rh_file GROUP BY candidate_id"):
        if r["candidate_id"] in cands:
            cands[r["candidate_id"]]["text"] = r["t"] or ""
    for r in db.execute("SELECT candidate_id,title FROM rh_course"):
        if r["candidate_id"] in cands:
            cands[r["candidate_id"]]["courses"].append(r["title"])
    return cands


def role_years(c, role):
    ys = [r["years"] for r in c["roles"] if r["role"] == role and r["years"] is not None]
    return max(ys) if ys else None


def has_role(c, role, kinds=("principal", "secundaria", "exercida")):
    return any(r["role"] == role and r["kind"] in kinds for r in c["roles"])


def parse_query(db, q):
    """Entende pedidos em português. Retorna filtros + o que foi entendido + critérios pessoais ignorados."""
    f = {"roles": [], "mode": "or", "min_years": None, "immediate": False, "temp": False, "skills": [], "segments": [], "city": "", "text": []}
    folded = fold(q)
    toks = re.findall(r"[a-z0-9]+", folded)
    ignored = sorted({t for t in toks if t in SENSITIVE_QUERY} | ({"sem filhos"} if "sem filhos" in folded else set()))
    v = vocab(db)
    f["roles"] = list(dict.fromkeys(label for label, _ in resume.find_phrases(q, v)))
    if any(w in folded for w in ("tambem", "alem de", "ao mesmo tempo")):
        f["mode"] = "and"
    m = re.search(r"(?:mais de|acima de|pelo menos|no minimo|minimo de|ao menos|mais que|com)?\s*(\d{1,2}|" + "|".join(NUMWORDS) + r")\s+anos?", folded)
    if m:
        f["min_years"] = float(int(m.group(1)) if m.group(1).isdigit() else NUMWORDS[m.group(1)])
    f["immediate"] = "imediat" in folded
    f["temp"] = bool(re.search(r"temporari|diaria|freelanc|eventual|extras?\b", folded))
    padded = " " + " ".join(resume.tokens(q)) + " "
    role_tokens = set(resume.tokens(" ".join(f["roles"])))
    for skill, phrases in resume.SKILLS.items():
        usable = [p for p in phrases if not set(resume.tokens(p)) <= role_tokens]  # 'chapeiro' é função, não competência da busca
        if any(" " + " ".join(resume.tokens(p)) + " " in padded for p in usable):
            f["skills"].append(skill)
    labels_f = " ".join(fold(r) for r in f["roles"])
    for seg, words in resume.SEGMENTS.items():
        if any(" " + " ".join(resume.tokens(w)) + " " in padded for w in words) and not any(fold(w) in labels_f for w in words):
            f["segments"].append(seg)
    places = {r[0] for r in db.execute("SELECT DISTINCT city FROM rh_candidate WHERE city<>'' UNION SELECT DISTINCT neighborhood FROM rh_candidate WHERE neighborhood<>''")}
    for place in sorted(places, key=len, reverse=True):
        if len(place) >= 3 and " " + fold(place) + " " in " " + " ".join(toks) + " ":
            f["city"] = place
            break
    u = []
    if f["roles"]:
        u.append(("Funções: " + (" e " if f["mode"] == "and" else " ou ").join(f["roles"])))
    if f["min_years"] is not None:
        u.append(f"Experiência mínima: {f['min_years']:g} ano(s)")
    if f["immediate"]:
        u.append("Disponibilidade imediata")
    if f["temp"]:
        u.append("Aceita trabalho temporário")
    if f["skills"]:
        u.append("Competências: " + ", ".join(f["skills"]))
    if f["segments"]:
        u.append("Já trabalhou em: " + ", ".join(f["segments"]))
    if f["city"]:
        u.append("Local: " + f["city"])
    return f, u, ignored


def skill_in_role(skill, role):
    return fold(skill) in fold(role)


def run_filters(cands, f, include=None):
    out = []
    for c in cands.values():
        reasons, ok = [], True
        if f.get("status") and c["status"] not in f["status"]:
            continue
        if f.get("parse_status") and c["parse_status"] != f["parse_status"]:
            continue
        if f.get("bank") and not c["bank_consent"]:
            continue
        if f.get("availability") and c["availability"] != f["availability"]:
            continue
        roles = f.get("roles") or []
        if roles:
            hits = [r for r in roles if has_role(c, r)]
            if (f.get("mode") == "and" and len(hits) != len(roles)) or not hits:
                continue
            for r in hits:
                yrs = role_years(c, r)
                kind = next((x["kind"] for x in c["roles"] if x["role"] == r and x["kind"] in ("principal", "secundaria", "exercida")), "")
                reasons.append(f"{r}: " + ({"principal": "função principal", "secundaria": "função secundária", "exercida": "experiência na função"}[kind]) + (f" · {yrs:g} ano(s)" if yrs else ""))
        mn = f.get("min_years")
        if mn is not None:
            ref = max([role_years(c, r) or 0 for r in roles], default=0) if len(roles) == 1 else c["years_exp"]
            if (ref or 0) < mn:
                continue
            reasons.append(f"Experiência: {ref:g} ano(s) (mínimo {mn:g})")
        if f.get("immediate"):
            if c["availability"] != "imediata":
                continue
            reasons.append("Disponível imediatamente")
        if f.get("temp"):
            if not (c["temp_ok"] or c["availability"] == "temporario"):
                continue
            reasons.append("Aceita trabalho temporário")
        if f.get("city"):
            if fold(f["city"]) not in (fold(c["city"]), fold(c["neighborhood"])):
                continue
            reasons.append("Local: " + (c["neighborhood"] if fold(f["city"]) == fold(c["neighborhood"]) else c["city"]))
        for s in f.get("skills") or []:
            if s not in c["skills"]:
                ok = False
                break
            src = "citada no currículo" if any(True for _ in [0]) else ""
            reasons.append(f"Competência: {s} ({src})")
        if not ok:
            continue
        for seg in f.get("segments") or []:
            comps = [e["company"] for e in c["exps"] if e["company"] and any(fold(w) in fold(e["company"]) for w in resume.SEGMENTS[seg])]
            if not comps and ("experiência em " + seg) not in c["skills"]:
                ok = False
                break
            reasons.append(f"Já trabalhou em {seg}" + (f" ({comps[0]})" if comps else " (inferido do currículo)"))
        if not ok:
            continue
        terms = [fold(t) for t in (f.get("text") or []) if t]
        if terms:
            blob = fold(" ".join([c["name"], c["primary_role"], c["experience_text"], c["text"], " ".join(c["skills"]), " ".join(r["role"] for r in c["roles"]), c["city"], c["neighborhood"]]))
            if not all(t in blob for t in terms):
                continue
            reasons.append("Contém: " + ", ".join(f["text"]))
        score = len(reasons) * 10 + min(c["years_exp"], 10)
        out.append((score, c, reasons))
    out.sort(key=lambda x: (-x[0], x[1]["name"]))
    return out


def summary(c, reasons=None):
    labels = list(dict.fromkeys([r["role"] for r in c["roles"] if r["kind"] in ("principal", "secundaria", "exercida")]))
    return {"id": c["id"], "protocol": c["protocol"], "name": c["name"], "phone": c["phone"], "city": c["city"], "neighborhood": c["neighborhood"], "primary_role": c["primary_role"],
            "roles": labels, "years": c["years_exp"], "availability": AVAIL.get(c["availability"], c["availability"]), "status": c["status"], "parse_status": c["parse_status"],
            "bank": bool(c["bank_consent"]), "temp_ok": bool(c["temp_ok"]), "created": c["created"], "reasons": reasons or []}


def search(db, q="", filters=None, limit=150):
    filters = dict(filters or {})
    understood, ignored = [], []
    if q.strip():
        parsed, understood, ignored = parse_query(db, q)
        for k in ("roles", "mode", "min_years", "immediate", "temp", "skills", "segments", "city"):
            if parsed[k] and not filters.get(k):
                filters[k] = parsed[k]
        if not understood:
            filters["text"] = [t for t in re.findall(r"[\wÀ-ÿ]{3,}", q)][:4]
            understood = ["Busca por texto: " + ", ".join(filters["text"])]
    for k in ("min_years",):
        if filters.get(k) in ("", None):
            filters.pop(k, None)
        else:
            filters[k] = float(filters[k])
    for k in ("immediate", "temp", "bank"):
        filters[k] = bool(filters.get(k)) and filters[k] not in ("0", "false")
    for k in ("status",):
        if isinstance(filters.get(k), str):
            filters[k] = [s for s in filters[k].split(",") if s]
    if filters.get("role"):
        label = professions.lookup(db, filters["role"]) or filters["role"]
        filters["roles"] = [label] + [r for r in filters.get("roles", []) if r != label]
    if filters.get("text") and isinstance(filters["text"], str):
        filters["text"] = [filters["text"]]
    result = run_filters(load_bundle(db), filters)
    return {"total": len(result), "items": [summary(c, r) for _, c, r in result[:limit]], "understood": understood, "ignored": ignored,
            "notice": ("Critérios pessoais (" + ", ".join(ignored) + ") não são usados para classificar ou excluir candidatos.") if ignored else ""}


# ------------------------------------------------------------------ matching vaga x banco de talentos
def score_for(c, op, unit):
    crit = []
    role_pts = 35 if has_role(c, op["role"]) else (15 if has_role(c, op["role"], ("desejada",)) else 0)
    crit.append(("Função", 35, role_pts, "Tem a função no perfil" if role_pts == 35 else "Função desejada (sem experiência declarada)" if role_pts else "Sem a função"))
    ys = role_years(c, op["role"])
    ref = ys if ys is not None else c["years_exp"]
    need = op["min_years"] or 0
    exp_pts = (round(20 * min(ref / need, 1)) if need else (20 if ref >= 1 else 8))
    crit.append(("Experiência", 20, exp_pts, f"{ref:g} ano(s) de experiência" + (f" (mínimo {need:g})" if need else "")))
    req = " ".join(resume.tokens(op["requirements"]))
    wanted = [s for s, phrases in resume.SKILLS.items() if any(" " + " ".join(resume.tokens(p)) + " " in " " + req + " " for p in phrases)]
    if wanted:
        hit = [s for s in wanted if s in c["skills"]]
        crit.append(("Competências", 15, round(15 * len(hit) / len(wanted)), f"{len(hit)} de {len(wanted)} requisitos (" + (", ".join(hit) or "nenhum") + ")"))
    else:
        crit.append(("Competências", 15, 10, "Vaga sem requisitos específicos"))
    av = {"imediata": 15, "15_dias": 12, "30_dias": 8, "aberto": 6, "temporario": 15 if op["temporary"] else 4}[c["availability"]]
    crit.append(("Disponibilidade", 15, av, AVAIL[c["availability"]]))
    loc, why = 0, "Local diferente"
    if unit:
        if unit["neighborhood"] and fold(unit["neighborhood"]) == fold(c["neighborhood"]):
            loc, why = 15, "Mesmo bairro"
        elif unit["city"] and fold(unit["city"]) == fold(c["city"]):
            loc, why = 10, "Mesma cidade"
    else:
        loc, why = 8, "Unidade sem local definido"
    crit.append(("Localização", 15, loc, why))
    return {"score": sum(x[2] for x in crit), "criteria": [{"name": n, "max": m, "points": p, "detail": d} for n, m, p, d in crit]}


def match_opening(db, opening_id, limit=30):
    op = db.execute("SELECT o.*,p.unit_id,p.client_id FROM rh_opening o JOIN rh_project p ON p.id=o.project_id WHERE o.id=?", (opening_id,)).fetchone()
    if not op:
        return None
    unit = db.execute("SELECT * FROM rh_unit WHERE id=?", (op["unit_id"],)).fetchone() if op["unit_id"] else None
    applied = {r[0] for r in db.execute("SELECT candidate_id FROM rh_application WHERE opening_id=?", (opening_id,))}
    in_project = {r[0] for r in db.execute("SELECT a.candidate_id FROM rh_application a JOIN rh_opening o ON o.id=a.opening_id WHERE o.project_id=?", (op["project_id"],))}
    out = []
    for c in load_bundle(db).values():
        if c["status"] in ("contratado", "inativo") or c["id"] in applied:
            continue
        if not (c["bank_consent"] or c["id"] in in_project):
            continue  # candidatura a outra vaga não autoriza uso em novas oportunidades
        s = score_for(c, dict(op), unit)
        if s["criteria"][0]["points"] == 0:
            continue
        out.append({**summary(c), **s})
    out.sort(key=lambda x: (-x["score"], x["name"]))
    return {"opening": dict(op), "items": out[:limit], "total": len(out), "note": "Sugestões para apoiar o gestor. A decisão é sempre humana."}


# ------------------------------------------------------------------ projetos, funil e entrevistas
def stage_name(k):
    return dict(STAGES).get(k, k)


def move(db, app_id, stage, author, note="", admission=""):
    a = db.execute("SELECT a.*,o.role,o.quantity,o.project_id FROM rh_application a JOIN rh_opening o ON o.id=a.opening_id WHERE a.id=?", (app_id,)).fetchone()
    if not a:
        raise LookupError("candidatura")
    if stage == "contratado":
        hired = db.execute("SELECT count(*) FROM rh_application WHERE opening_id=? AND stage='contratado' AND result IS NULL AND id<>?", (a["opening_id"], app_id)).fetchone()[0]
        if hired >= a["quantity"]:
            raise ValueError("Todas as vagas desta função já foram preenchidas.")
    old = a["stage"]
    db.execute("UPDATE rh_application SET stage=?,result=NULL,updated=unixepoch() WHERE id=?", (stage, app_id))
    db.execute("INSERT INTO rh_stage_log(application_id,from_stage,to_stage,author,note,created) VALUES (?,?,?,?,?,unixepoch())", (app_id, old, stage, author, note[:500]))
    cand = db.execute("SELECT * FROM rh_candidate WHERE id=?", (a["candidate_id"],)).fetchone()
    if stage == "contratado":
        proj = db.execute("SELECT * FROM rh_project WHERE id=?", (a["project_id"],)).fetchone()
        if not db.execute("SELECT 1 FROM rh_employee WHERE candidate_id=? AND client_id=? AND status<>'desligado'", (cand["id"], proj["client_id"])).fetchone():
            db.execute("INSERT INTO rh_employee(client_id,unit_id,candidate_id,name,role,admission,created) VALUES (?,?,?,?,?,?,unixepoch())",
                       (proj["client_id"], proj["unit_id"], cand["id"], cand["name"], a["role"], admission or date.today().isoformat()))
        db.execute("UPDATE rh_candidate SET status='contratado',updated=unixepoch() WHERE id=?", (cand["id"],))
    elif cand["status"] in ("novo", "em_analise", "disponivel", "contratado"):
        db.execute("UPDATE rh_candidate SET status='em_processo',updated=unixepoch() WHERE id=?", (cand["id"],))
    db.execute("UPDATE rh_candidate SET updated=unixepoch() WHERE id=?", (cand["id"],))


def project_view(db, pid, scope=None):
    p = db.execute("""SELECT p.*,c.name client,u.name unit,u.city unit_city,u.neighborhood unit_neighborhood FROM rh_project p JOIN rh_client c ON c.id=p.client_id
        LEFT JOIN rh_unit u ON u.id=p.unit_id WHERE p.id=?""", (pid,)).fetchone()
    if not p or (scope is not None and p["client_id"] not in scope):
        return None
    ops = rows(db, "SELECT * FROM rh_opening WHERE project_id=? ORDER BY id", (pid,))
    apps = rows(db, """SELECT a.id,a.candidate_id,a.opening_id,a.stage,a.result,a.updated,a.created,c.name,c.phone,c.city,c.neighborhood,c.years_exp,c.availability,c.status,o.role
        FROM rh_application a JOIN rh_candidate c ON c.id=a.candidate_id JOIN rh_opening o ON o.id=a.opening_id WHERE o.project_id=? ORDER BY a.updated DESC""", (pid,))
    t = now()
    for a in apps:
        a["days"] = max(0, (t - a["updated"]) // DAY)
        a["availability"] = AVAIL.get(a["availability"], a["availability"])
        a["interview"] = (rows(db, "SELECT starts,mode,status FROM rh_interview WHERE application_id=? ORDER BY starts DESC LIMIT 1", (a["id"],)) or [None])[0]
    total = hired = 0
    for o in ops:
        o["hired"] = sum(1 for a in apps if a["opening_id"] == o["id"] and a["stage"] == "contratado" and not a["result"])
        o["candidates"] = sum(1 for a in apps if a["opening_id"] == o["id"] and not a["result"])
        total += o["quantity"]
        hired += min(o["hired"], o["quantity"])
    return {"project": dict(p), "openings": ops, "applications": apps, "total": total, "hired": hired, "stages": STAGES}


def compare(db, opening_id):
    op = db.execute("SELECT * FROM rh_opening WHERE id=?", (opening_id,)).fetchone()
    items, criteria = [], []
    for a in db.execute("SELECT a.id,a.stage,c.name,c.years_exp,c.id cid FROM rh_application a JOIN rh_candidate c ON c.id=a.candidate_id WHERE a.opening_id=? AND a.result IS NULL", (opening_id,)):
        sums = {}
        for iv in db.execute("SELECT scores FROM rh_interview WHERE application_id=? AND status='realizada'", (a["id"],)):
            for k, v in json.loads(iv["scores"] or "{}").items():
                sums.setdefault(k, []).append(v)
        avg = {k: round(sum(v) / len(v), 1) for k, v in sums.items()}
        for k in avg:
            if k not in criteria:
                criteria.append(k)
        items.append({"application": a["id"], "name": a["name"], "stage": stage_name(a["stage"]), "years": a["years_exp"], "scores": avg,
                      "overall": round(sum(avg.values()) / len(avg), 2) if avg else None})
    items.sort(key=lambda x: -(x["overall"] or 0))
    return {"opening": dict(op) if op else None, "criteria": criteria, "items": items}


# ------------------------------------------------------------------ painel e pendências
def day_start():
    t = now() - 3 * 3600  # horário de Brasília
    return t - t % DAY + 3 * 3600


def dashboard(db, client=None):
    one = lambda sql, a=(): db.execute(sql, a).fetchone()[0]
    live = "anonymized=0 AND merged_into IS NULL"
    t = now()
    by_role = rows(db, f"""SELECT r.role,count(DISTINCT r.candidate_id) n FROM rh_role r JOIN rh_candidate c ON c.id=r.candidate_id
        WHERE {live.replace('anonymized', 'c.anonymized').replace('merged_into', 'c.merged_into')} AND r.kind IN ('principal','secundaria','exercida') GROUP BY r.role ORDER BY n DESC LIMIT 15""")
    fill = db.execute("""SELECT avg(a.updated-a.created) FROM rh_application a WHERE a.stage='contratado' AND a.result IS NULL""").fetchone()[0]
    opening_fill = db.execute("""SELECT avg(x.t-o.created) FROM rh_opening o JOIN (SELECT opening_id,min(updated) t FROM rh_application WHERE stage='contratado' AND result IS NULL GROUP BY opening_id) x ON x.opening_id=o.id""").fetchone()[0]
    per_client = rows(db, """SELECT c.name,count(DISTINCT p.id) projetos,coalesce(sum(o.quantity),0) vagas,
        (SELECT count(*) FROM rh_application a JOIN rh_opening o2 ON o2.id=a.opening_id JOIN rh_project p2 ON p2.id=o2.project_id WHERE p2.client_id=c.id AND a.stage='contratado' AND a.result IS NULL) contratados
        FROM rh_client c LEFT JOIN rh_project p ON p.client_id=c.id AND p.status='aberto' LEFT JOIN rh_opening o ON o.project_id=p.id GROUP BY c.id ORDER BY vagas DESC""")
    per_unit = rows(db, """SELECT u.name,c.name client,coalesce(sum(o.quantity),0) vagas,
        (SELECT count(*) FROM rh_application a JOIN rh_opening o2 ON o2.id=a.opening_id JOIN rh_project p2 ON p2.id=o2.project_id WHERE p2.unit_id=u.id AND a.stage='contratado' AND a.result IS NULL) contratados
        FROM rh_unit u JOIN rh_client c ON c.id=u.client_id LEFT JOIN rh_project p ON p.unit_id=u.id AND p.status='aberto' LEFT JOIN rh_opening o ON o.project_id=p.id GROUP BY u.id ORDER BY vagas DESC LIMIT 20""")
    funnel = {k: one("SELECT count(*) FROM rh_application WHERE stage=? AND result IS NULL", (k,)) for k in STAGE_KEYS}
    stale = one("SELECT count(*) FROM rh_application WHERE result IS NULL AND stage NOT IN ('contratado') AND updated<?", (t - 5 * DAY,))
    total_open = one("SELECT coalesce(sum(o.quantity),0) FROM rh_opening o JOIN rh_project p ON p.id=o.project_id WHERE p.status='aberto'")
    filled = one("""SELECT coalesce(sum(min(x.h,o.quantity)),0) FROM rh_opening o JOIN rh_project p ON p.id=o.project_id
        JOIN (SELECT opening_id,count(*) h FROM rh_application WHERE stage='contratado' AND result IS NULL GROUP BY opening_id) x ON x.opening_id=o.id WHERE p.status='aberto'""")
    return {"kpis": {
        "Profissionais cadastrados": one(f"SELECT count(*) FROM rh_candidate WHERE {live}"),
        "Currículos recebidos hoje": one(f"SELECT count(*) FROM rh_candidate WHERE {live} AND created>=?", (day_start(),)),
        "Currículos aguardando processamento": one(f"SELECT count(*) FROM rh_candidate WHERE {live} AND parse_status IN ('pendente','revisar')"),
        "No banco de talentos (autorizados)": one(f"SELECT count(*) FROM rh_candidate WHERE {live} AND bank_consent=1"),
        "Processos seletivos ativos": one("SELECT count(*) FROM rh_project WHERE status='aberto'"),
        "Vagas abertas (posições)": max(0, total_open - filled), "Vagas preenchidas": filled,
        "Entrevistas agendadas": one("SELECT count(*) FROM rh_interview WHERE status='agendada' AND starts>=?", (t,)),
        "Contratações realizadas": one("SELECT count(*) FROM rh_application WHERE stage='contratado' AND result IS NULL"),
        "Tempo médio de preenchimento": (f"{opening_fill / DAY:.1f} dias" if opening_fill is not None else "—"),
        "Candidaturas paradas há 5+ dias": stale,
        "Possíveis duplicados": one("SELECT count(*) FROM rh_duplicate WHERE status='pending'"),
    }, "by_role": by_role, "funnel": [{"stage": k, "name": n, "count": funnel[k]} for k, n in STAGES], "per_client": per_client, "per_unit": per_unit}


def tasks(db):
    t, out = now(), []
    one = lambda sql, a=(): db.execute(sql, a).fetchone()[0]
    n = one("SELECT count(*) FROM rh_candidate WHERE anonymized=0 AND merged_into IS NULL AND parse_status IN ('pendente','revisar')")
    if n:
        out.append({"kind": "curriculos", "text": f"{n} currículo(s) aguardando leitura ou revisão", "page": "rh_talent", "filter": "parse_status=pendente"})
    n = one("SELECT count(*) FROM rh_duplicate WHERE status='pending'")
    if n:
        out.append({"kind": "duplicados", "text": f"{n} possível(is) cadastro(s) duplicado(s) para revisar", "page": "rh_talent", "tab": "duplicates"})
    for a in db.execute("""SELECT a.id,c.name,o.role,a.stage,a.updated,p.id pid FROM rh_application a JOIN rh_candidate c ON c.id=a.candidate_id JOIN rh_opening o ON o.id=a.opening_id
            JOIN rh_project p ON p.id=o.project_id WHERE a.result IS NULL AND a.stage NOT IN ('contratado') AND a.updated<? ORDER BY a.updated LIMIT 10""", (t - 5 * DAY,)):
        out.append({"kind": "parada", "text": f"{a['name']} ({a['role']}) parado em “{stage_name(a['stage'])}” há {(t - a['updated']) // DAY} dias", "page": "rh_projects", "project": a["pid"]})
    for i in db.execute("""SELECT i.id,i.starts,c.id cid,c.name,c.phone,o.role FROM rh_interview i JOIN rh_application a ON a.id=i.application_id JOIN rh_candidate c ON c.id=a.candidate_id
            JOIN rh_opening o ON o.id=a.opening_id WHERE i.status='agendada' AND i.starts BETWEEN ? AND ? ORDER BY i.starts""", (t, t + DAY)):
        out.append({"kind": "lembrete", "text": f"Lembrete: entrevista de {i['name']} ({i['role']}) em {datetime.fromtimestamp(i['starts'] - 3 * 3600).strftime('%d/%m %H:%M')}", "candidate": i["cid"], "template": "rh_confirmar_horario"})
    n = one("SELECT count(*) FROM rh_application WHERE stage='documentacao_pendente' AND result IS NULL")
    if n:
        out.append({"kind": "documentos", "text": f"{n} candidato(s) com documentação pendente", "page": "rh_projects"})
    for o in db.execute("""SELECT o.id,o.role,o.quantity,p.title,p.id pid,p.start_date,
            (SELECT count(*) FROM rh_application a WHERE a.opening_id=o.id AND a.result IS NULL AND a.stage IN ('pre_selecionado','contato_realizado','entrevista_agendada','entrevistado','aprovado','documentacao_pendente','contratado')) ativos,
            (SELECT count(*) FROM rh_application a WHERE a.opening_id=o.id AND a.stage='contratado' AND a.result IS NULL) hired
            FROM rh_opening o JOIN rh_project p ON p.id=o.project_id WHERE p.status='aberto'""").fetchall():
        if o["hired"] < o["quantity"] and o["ativos"] == 0:
            out.append({"kind": "vaga_sem_candidato", "text": f"{o['title']}: {o['role']} ({o['quantity'] - o['hired']} vaga(s)) sem candidatos pré-selecionados", "page": "rh_projects", "project": o["pid"], "opening": o["id"]})
    limit = (date.today() + timedelta(days=30)).isoformat()
    for tr in db.execute("""SELECT t.title,t.valid_until,e.name FROM rh_training t JOIN rh_employee e ON e.id=t.employee_id WHERE e.status='ativo' AND t.valid_until<>'' AND t.valid_until<=? ORDER BY t.valid_until LIMIT 15""", (limit,)):
        out.append({"kind": "treinamento", "text": f"Treinamento “{tr['title']}” de {tr['name']} vence em {tr['valid_until']}", "page": "rh_staff"})
    return out


# ------------------------------------------------------------------ dados fictícios de demonstração (somente VOOK_DEMO=1)
DEMO_CVS = [
    ("Marcos Oliveira", "61900000001", "Brasília", "Asa Norte", "Padeiro", "imediata", True, "OBJETIVO: Padeiro\nExperiência\nPadeiro - Padaria Trigo Bom Ltda\n03/2019 - 08/2024\nFermentação natural, pão francês, massas e forno a lenha.\nCurso de Boas Práticas de Fabricação - SENAI"),
    ("Juliana Ferreira", "61900000002", "Brasília", "Asa Sul", "Confeiteiro", "15_dias", True, "Confeiteira - Doce Arte Confeitaria | 2020 a 2024\nBolos decorados, doces finos e tortas.\nCurso de manipulação de alimentos"),
    ("Carlos Mendes", "61900000003", "Taguatinga", "Centro", "Chapeiro", "imediata", True, "Chapeiro - Lanchonete Sabor da Chapa (2021 - atual)\nHambúrguer, lanches e atendimento no balcão.\nPossuo 3 anos de experiência como chapeiro."),
    ("Patrícia Lima", "61900000004", "Brasília", "Asa Norte", "Atendente", "imediata", True, "Atendente - Supermercado Bom Preço | 01/2020 a 12/2022\nOperador de caixa - Supermercado Bom Preço | 01/2023 a 06/2025\nAtendimento ao cliente, fechamento de caixa, PDV."),
    ("Rafael Costa", "61900000005", "Ceilândia", "Ceilândia Sul", "Salgadeiro", "30_dias", True, "Salgadeiro - Indústria de Alimentos Sabor S/A | 2018 - 2023\nProdução de coxinhas e empadas em linha de produção industrial.\nCurso de APPCC"),
    ("Fernanda Rocha", "61900000006", "Brasília", "Asa Norte", "Auxiliar de produção", "temporario", True, "Auxiliar de produção - Panificadora Central | 2022 - 2024\nEmbalagem, higienização e organização do estoque."),
    ("Eduardo Pires", "61900000007", "Taguatinga", "Taguatinga Norte", "Padeiro", "15_dias", True, "Padeiro - Pães & Cia Ltda | 06/2022 a atual\nPães, massas e fermentação. Boas práticas de fabricação."),
    ("Marcos de Oliveira", "61900000001", "Brasília", "Asa Norte", "Padeiro", "imediata", False, "Padeiro com 5 anos de experiência.\nPadaria Trigo Bom Ltda - 2019 a 2024"),
]


def seed_demo(db):
    if db.execute("SELECT 1 FROM rh_client").fetchone():
        return
    cl = db.execute("INSERT INTO rh_client(name,segment,city,notes,created) VALUES ('Padaria Modelo (cliente fictício)','Padaria','Brasília','Cliente de demonstração.',unixepoch())").lastrowid
    un = db.execute("INSERT INTO rh_unit(client_id,name,city,neighborhood,address) VALUES (?,'Loja 01 · Asa Norte','Brasília','Asa Norte','Endereço fictício')", (cl,)).lastrowid
    db.execute("INSERT INTO rh_manager(client_id,name,role,phone) VALUES (?,'Gestora Exemplo','Gerente de operações','61900000099')", (cl,))
    pj = db.execute("INSERT INTO rh_project(client_id,unit_id,title,kind,start_date,notes,created) VALUES (?,?,'Abertura da Loja 01 (exemplo)','abertura',?,'Quantidades de exemplo, não são necessidades reais.',unixepoch())",
                    (cl, un, (date.today() + timedelta(days=30)).isoformat())).lastrowid
    for role, qty, yrs, req, temp, pub in (("Padeiro", 4, 2, "fermentação, pães, forno", 0, 1), ("Confeiteiro", 3, 1, "bolos, confeitaria", 0, 1), ("Salgadeiro", 2, 1, "salgados, produção industrial", 0, 0),
                                           ("Chapeiro", 2, 1, "chapa, lanches", 0, 0), ("Atendente", 8, 0, "atendimento ao cliente", 0, 1), ("Operador de caixa", 4, 0, "caixa, PDV", 0, 1),
                                           ("Auxiliar de produção", 3, 0, "embalagem, higiene", 1, 0)):
        db.execute("INSERT INTO rh_opening(project_id,role,quantity,min_years,requirements,temporary,public,created) VALUES (?,?,?,?,?,?,?,unixepoch())", (pj, role, qty, yrs, req, temp, pub))
    for name, phone, city, nb, role, avail, bank, text in DEMO_CVS:
        cid = db.execute("""INSERT INTO rh_candidate(name,phone,phone_norm,city,neighborhood,primary_role,availability,temp_ok,consent_at,consent_version,bank_consent,bank_consent_at,source,
            parse_status,created,updated) VALUES (?,?,?,?,?,?,?,?,unixepoch(),?,?,CASE WHEN ? THEN unixepoch() END,'demonstração','pendente',unixepoch(),unixepoch())""",
                         (name, phone, norm_phone(phone), city, nb, role, avail, int(avail == "temporario"), CONSENT_VERSION, int(bank), int(bank))).lastrowid
        db.execute("UPDATE rh_candidate SET protocol=? WHERE id=?", (f"CNR-DEMO{cid:02d}", cid))
        add_role(db, cid, role, "principal", "declarado")
        fid = db.execute("INSERT INTO rh_file(candidate_id,name,mime,size,sha256,payload,created) VALUES (?,?,?,?,?,?,unixepoch())",
                         (cid, "curriculo-demo.pdf", "application/pdf", 30, resume.sha(text.encode()), b"%PDF-1.4\nfake\n%%EOF\n")).lastrowid
        apply_parse(db, cid, fid, text, "pdf-texto")
    if enabled(db, "auto_dedupe"):
        for (cid,) in db.execute("SELECT id FROM rh_candidate").fetchall():
            find_duplicates(db, cid)
    first = db.execute("SELECT id FROM rh_opening WHERE role='Padeiro'").fetchone()[0]
    mk = db.execute("SELECT id FROM rh_candidate WHERE name='Marcos Oliveira'").fetchone()[0]
    aid = db.execute("INSERT INTO rh_application(candidate_id,opening_id,stage,source,created,updated) VALUES (?,?,'pre_selecionado','demonstração',unixepoch(),unixepoch())", (mk, first)).lastrowid
    db.execute("INSERT INTO rh_stage_log(application_id,from_stage,to_stage,note,created) VALUES (?,NULL,'pre_selecionado','Exemplo',unixepoch())", (aid,))
    db.execute("INSERT OR IGNORE INTO rh_client_access SELECT id,? FROM users WHERE email='company@vook.test'", (cl,))
    db.execute("UPDATE rh_candidate SET user_id=(SELECT id FROM users WHERE email='worker@vook.test') WHERE name='Patrícia Lima'")
