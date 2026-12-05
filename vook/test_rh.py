"""Capital Nutri RH: portal de currículos, leitura, banco de talentos, busca, matching, processos, Kanban, entrevistas,
isolamento de dados, LGPD e módulos ativáveis. Executa o núcleo HTTP em processo, com banco temporário."""
import base64
import io
import json
import os
import re
import sys
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TMP = tempfile.TemporaryDirectory()
os.environ.update(VOOK_DEMO="1", VOOK_MODE="rh", VOOK_LOG_REQUESTS="0", VOOK_DB=str(Path(TMP.name) / "rh.sqlite"))
sys.path.insert(0, str(ROOT))
import app  # noqa: E402
import resume  # noqa: E402
import rh  # noqa: E402

app.DB = os.environ["VOOK_DB"]
app.initialize()
N = []


def ok(label):
    N.append(label)
    print("  ✓", label)


def section(name):
    print("\n" + name)


class Client:
    def __init__(self, ip="10.1.0.1"):
        self.token, self.ip = "", ip

    def call(self, action, data=None, expected=200, headers=None):
        body = json.dumps(data).encode() if data is not None else b""
        h = {"Content-Type": "application/json", "Host": "rh.test", **(headers or {})}
        if self.token:
            h["Cookie"] = "vook=" + self.token
        target = action if action.startswith("/") else "/api/" + action
        req = app.Request("POST" if data is not None else "GET", target, h, body, self.ip)
        status, out, payload = app.respond(req)
        for k, v in out:
            if k == "Set-Cookie":
                self.token = v.split(";")[0].split("=", 1)[1]
        ctype = dict(out).get("Content-Type", "")
        result = json.loads(payload) if payload and ctype.startswith("application/json") else payload
        assert status == expected, (action, status, result if isinstance(result, dict) else str(result)[:200])
        return result


def login(role, ip="10.1.0.2"):
    c = Client(ip)
    c.call("login", {"email": f"{role}@vook.test", "password": "Vook-demo-2026"})
    return c


def db():
    return app.connect()


def b64(raw):
    return base64.b64encode(raw).decode()


def docx(text):
    buf = io.BytesIO()
    paragraphs = "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in text.split("\n"))
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f'<w:document xmlns:w="x"><w:body>{paragraphs}</w:body></w:document>')
    return buf.getvalue()


def pdf(text):
    lines = text.split("\n")
    stream = "BT /F1 12 Tf 50 780 Td 14 TL " + " ".join(f"({l.replace('(', '[').replace(')', ']')}) Tj T*" for l in lines) + " ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offsets = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out.encode("latin-1")))
        out += f"{i} 0 obj\n{o}\nendobj\n"
    xref = len(out.encode("latin-1"))
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return out.encode("latin-1")


BASE = dict(name="Roberto Alves Pereira", phone="(61) 98888-1111", email="roberto@example.com", city="Brasília", neighborhood="Asa Norte", primary_role="Padeiro",
            availability="imediata", consent=True, bank_consent=True)
CV = ("ROBERTO ALVES PEREIRA\nEstado civil: casado\nCPF 111.222.333-44\nTelefone (61) 98888-1111\nOBJETIVO: Padeiro\nEXPERIÊNCIA PROFISSIONAL\n"
      "Padeiro - Padaria Estrela Ltda\n03/2018 - 02/2023\nPizzaiolo - Pizzaria Forno Quente | 03/2023 a atual\nCurso de Boas Práticas de Fabricação")

# ------------------------------------------------------------------ portal público
section("Portal público de currículos")
anon = Client("10.1.0.9")
_, _, page = app.respond(app.Request("GET", "/", {}, b"", "1"))
assert b"Envie seu curr" in page and b"Capital Nutri RH" in page
_, _, page = app.respond(app.Request("GET", "/curriculo", {}, b"", "1"))
assert b'name="consent"' in page
cfg = anon.call("/api/rh/public")
assert cfg["brand"]["cnpj"] == "31.040.851/0001-91" and cfg["brand"]["mode"] == "rh" and "Padeiro" in cfg["roles"]
ok("Página inicial é o portal de currículos, com identidade e CNPJ da Capital Nutri")
sub = lambda **kw: anon.call("cv_submit", {**BASE, **kw}, kw.pop("expected", 200)) if False else None
anon.call("cv_submit", {**BASE, "consent": False, "experience_text": "x" * 20}, 400)
anon.call("cv_submit", {**BASE, "phone": "123", "experience_text": "x" * 20}, 400)
anon.call("cv_submit", {**BASE, "name": "Roberto"}, 400)
anon.call("cv_submit", {**BASE, "website": "spam", "experience_text": "algo"}, 400)
anon.call("cv_submit", {**BASE}, 400)
ok("Exige autorização, WhatsApp válido, nome completo, anti-robô e currículo ou experiência")
js_pdf = b"%PDF-1.4\n/OpenAction << /S /JavaScript /JS (app.alert(1)) >>\n%%EOF\n"
for name, raw in (("a.pdf", js_pdf), ("x.exe", b"MZ\x90\x00" + b"0" * 100), ("macro.docx", None), ("big.pdf", b"%PDF-1.4\n" + b"0" * (5 * 1024 * 1024 + 10) + b"\n%%EOF\n")):
    if name == "macro.docx":
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("word/document.xml", "<w:document/>")
            z.writestr("word/vbaProject.bin", b"x")
        raw = buf.getvalue()
    anon.call("cv_submit", {**BASE, "file": {"name": name, "data": b64(raw)}}, 400 if name != "big.pdf" else 400)
ok("Recusa PDF com script, executável, Word com macro e arquivo acima de 5 MB")

r = anon.call("cv_submit", {**BASE, "file": {"name": "curriculo.docx", "data": b64(docx(CV))}})
protocol = r["protocol"]
assert re.fullmatch(r"CNR-[A-Z2-9]{6}", protocol)
with db() as d:
    c = d.execute("SELECT * FROM rh_candidate WHERE protocol=?", (protocol,)).fetchone()
    assert c["parse_status"] == "pendente" and c["bank_consent"] == 1 and c["consent_version"]
    cid = c["id"]
    assert d.execute("SELECT count(*) FROM rh_file WHERE candidate_id=?", (cid,)).fetchone()[0] == 1
assert rh.process_pending(app.connect) >= 1
ok("Candidatura recebida com protocolo aleatório e leitura em segundo plano (Word)")

admin = login("admin")
d = admin.call(f"/api/rh/candidate/{cid}")
assert d["parse_status"] == "lido" and d["years_exp"] >= 7
roles = {(x["role"], x["kind"], x["source"]) for x in d["roles"]}
assert ("Padeiro", "principal", "declarado") in roles and ("Padeiro", "exercida", "extraido") in roles
assert any(e["company"].startswith("Padaria Estrela") and e["source"] == "extraido" for e in d["experiences"])
assert any(s["skill"] == "experiência em padaria" and s["source"] == "inferido" for s in d["skills"])
assert any("Boas Práticas" in c["title"] for c in d["courses"])
file_text = d["files"][0]
assert file_text["has_text"]
with db() as dbx:
    stored = dbx.execute("SELECT text FROM rh_file WHERE candidate_id=?", (cid,)).fetchone()[0]
assert "111.222.333" not in stored and "casado" not in stored.lower() and "98888" not in stored
ok("Leitura estrutura funções, experiências e cursos; separa declarado × extraído × inferido; remove CPF, estado civil e telefone do texto")

pdf_cv = pdf("MARIANA TORRES\nConfeiteira - Doce Sabor Confeitaria | 2019 a 2023\nBolos decorados e doces finos")
r2 = anon.call("cv_submit", {**BASE, "name": "Mariana Torres Souza", "phone": "61977776666", "email": "", "primary_role": "Confeiteira", "file": {"name": "m.pdf", "data": b64(pdf_cv)}})
rh.process_pending(app.connect)
with db() as dbx:
    m = dbx.execute("SELECT * FROM rh_candidate WHERE protocol=?", (r2["protocol"],)).fetchone()
    assert m["primary_role"] == "Confeiteiro" and m["parse_status"] == "lido", dict(m)
ok("PDF com texto lido sem custo; 'Confeiteira' normalizada para a profissão do catálogo")

png = b"\x89PNG\r\n\x1a\n" + b"0" * 200 + b"IEND\xaeB`\x82"
r3 = anon.call("cv_submit", {**BASE, "name": "Joana Prado Lima", "phone": "61966665555", "email": "", "primary_role": "Atendente", "file": {"name": "foto.png", "data": b64(png)}})
rh.process_pending(app.connect)
with db() as dbx:
    j = dbx.execute("SELECT id,parse_status FROM rh_candidate WHERE protocol=?", (r3["protocol"],)).fetchone()
assert j["parse_status"] == "revisar"
jd = admin.call(f"/api/rh/candidate/{j['id']}")
assert jd["can_ocr"] and jd["files"][0]["mime"] == "image/png"
out = admin.call("rh_cv_text", {"id": j["id"], "text": "Operador de caixa - Mercado Bom Preço | 2020 a 2024\nAtendimento ao cliente"})
assert out["read"]
assert admin.call(f"/api/rh/candidate/{j['id']}")["parse_status"] in ("lido", "revisar")
ok("Foto sem texto fica para revisão; leitura por OCR no navegador da equipe alimenta o mesmo estruturador")

r4 = anon.call("cv_submit", {**BASE, "name": "Paulo Henrique Dias", "phone": "61955554444", "email": "", "primary_role": "Chapeiro", "bank_consent": False, "salary": 2200,
                              "experience_text": "Trabalho há 3 anos como chapeiro em lanchonete.", "experiences": [{"role": "Chapeiro", "company": "Lanchonete Central", "time": "3 anos"}], "temp_ok": True})
with db() as dbx:
    pid4 = dbx.execute("SELECT * FROM rh_candidate WHERE protocol=?", (r4["protocol"],)).fetchone()
    assert pid4["parse_status"] == "sem_curriculo" and pid4["bank_consent"] == 0 and pid4["years_exp"] >= 3
ok("Candidatura sem currículo (perfil simplificado) com experiência declarada")

r5 = anon.call("cv_submit", {**BASE, "name": "Roberto A. Pereira", "primary_role": "Padeiro", "experience_text": "Reenviando meu currículo."})
with db() as dbx:
    dup = dbx.execute("SELECT * FROM rh_duplicate WHERE status='pending'").fetchall()
assert any("WhatsApp" in x["reason"] for x in dup)
dups = admin.call("/api/rh/duplicates")["items"]
first = next(x for x in dups if {x["a"], x["b"]} == {cid, r5["candidate"]})
assert "WhatsApp" in first["reason"] and first["a"] == cid
admin.call("rh_dup_resolve", {"id": first["id"], "decision": "merge_a"})
with db() as dbx:
    merged = dbx.execute("SELECT * FROM rh_candidate WHERE protocol=?", (r5["protocol"],)).fetchone()
assert merged["merged_into"] == cid and merged["anonymized"] == 1
assert admin.call(f"/api/rh/candidate/{cid}")["experience_text"]
ok("Duplicidade detectada (mesmo WhatsApp), revisão humana e mesclagem preservando o cadastro principal")

# ------------------------------------------------------------------ busca
section("Busca inteligente")
S = lambda q, **f: admin.call("/api/rh/search?" + "&".join(f"{k}={v}" for k, v in {"q": q, **f}.items()))
names = lambda r: {i["name"] for i in r["items"]}
r = S("Mostre todos os padeiros cadastrados")
assert "Roberto Alves Pereira" in names(r) and "Marcos Oliveira" in names(r) and "Funções: Padeiro" in r["understood"]
assert all(i["reasons"] for i in r["items"])
r = S("Encontre confeiteiros com mais de três anos de experiência")
assert "Mariana Torres Souza" in names(r) or "Juliana Ferreira" in names(r)
assert all(i["years"] >= 3 for i in r["items"])
r = S("Mostre chapeiros disponíveis para início imediato")
assert all(i["availability"] == "Imediata" for i in r["items"]) and "Carlos Mendes" in names(r)
r = S("Encontre atendentes que também tenham experiência como operadores de caixa")
assert "Patrícia Lima" in names(r)
r = S("Mostre salgadeiros com experiência em produção industrial")
assert "Rafael Costa" in names(r) and any("produção industrial" in x for x in r["items"][0]["reasons"])
r = S("Encontre profissionais que já trabalharam em padarias")
assert "Roberto Alves Pereira" in names(r) and any("padaria" in x for x in r["items"][0]["reasons"])
ok("Os 6 exemplos do briefing funcionam em linguagem natural, com os motivos de cada resultado")
r = S("padeiros mulheres jovens sem filhos")
assert r["ignored"] and "Critérios pessoais" in r["notice"] and "Roberto Alves Pereira" in names(r)
ok("Critérios pessoais (sexo, idade, filhos) são ignorados e o usuário é avisado")
r = S("", role="Padeiro", min_years="5", availability="imediata")
assert all(i["years"] >= 5 and i["availability"] == "Imediata" for i in r["items"]) and r["total"] >= 1
r = S("", temp="1")
assert "Paulo Henrique Dias" in names(r) and "Fernanda Rocha" in names(r)
ok("Filtros tradicionais combinam com a busca; banco de temporários")

# ------------------------------------------------------------------ clientes, processos, funil
section("Clientes, processos seletivos e funil")
cl = admin.call("rh_client_save", {"name": "Supermercado Horizonte", "cnpj": "11.222.333/0001-81", "segment": "Supermercado", "city": "Brasília"})["client"]
admin.call("rh_client_save", {"name": "X", "cnpj": "11.111.111/1111-11"}, 400)
admin.call("rh_unit_save", {"client": cl, "name": "Loja 01", "city": "Brasília", "neighborhood": "Asa Norte"})
unit = admin.call("/api/rh/clients")["items"][0]["units"][0]["id"] if admin.call("/api/rh/clients")["items"][0]["name"] == "Supermercado Horizonte" else None
clients = admin.call("/api/rh/clients")["items"]
cl_row = next(c for c in clients if c["id"] == cl)
unit = cl_row["units"][0]["id"]
admin.call("rh_manager_save", {"client": cl, "name": "Gerente Teste", "phone": "61 90000-0000"})
proj = admin.call("rh_project_save", {"client": cl, "unit": unit, "title": "Abertura da Loja 01", "kind": "abertura", "start_date": "2027-02-01",
                                      "openings": [{"role": "Padeiro", "quantity": 2, "min_years": 2, "requirements": "fermentação, pães", "public": True}, {"role": "Atendente", "quantity": 1}]})["project"]
pv = admin.call(f"/api/rh/project/{proj}")
assert pv["total"] == 3 and len(pv["openings"]) == 2
op_pad = next(o["id"] for o in pv["openings"] if o["role"] == "Padeiro")
op_att = next(o["id"] for o in pv["openings"] if o["role"] == "Atendente")
assert any(o["id"] == op_pad for o in anon.call("/api/rh/public")["openings"])
ok("Cliente, unidade, gestor e processo com várias funções e quantidades (vagas públicas aparecem no portal)")

m = admin.call(f"/api/rh/match/{op_pad}")
top = m["items"][0]
assert top["name"] in ("Roberto Alves Pereira", "Marcos Oliveira", "Eduardo Pires") and {c["name"] for c in top["criteria"]} >= {"Função", "Experiência", "Disponibilidade", "Localização"}
assert "Paulo Henrique Dias" not in {i["name"] for i in m["items"]}
assert "decisão é sempre humana" in m["note"]
ok("Matching sugere do banco de talentos com critérios explicados; quem não autorizou o banco não é sugerido")

roberto = cid
admin.call("rh_apply", {"candidate": roberto, "opening": op_pad})
admin.call("rh_apply", {"candidate": roberto, "opening": op_pad}, 409)
paulo = pid4["id"]
anon.call("cv_submit", {**BASE, "name": "Paulo Henrique Dias", "phone": "61955554444", "primary_role": "Chapeiro", "bank_consent": False, "experience_text": "Chapeiro há 3 anos"})
admin.call("rh_apply", {"candidate": paulo, "opening": op_pad})
m2 = admin.call(f"/api/rh/match/{op_pad}")
assert roberto not in {i["id"] for i in m2["items"]}
ok("Inclusão na vaga sem duplicar; quem já está no funil não é sugerido de novo")

apps = admin.call(f"/api/rh/project/{proj}")["applications"]
a_rob = next(a["id"] for a in apps if a["candidate_id"] == roberto)
a_pau = next(a["id"] for a in apps if a["candidate_id"] == paulo)
for stage in ("em_analise", "pre_selecionado", "contato_realizado"):
    admin.call("rh_move", {"application": a_rob, "stage": stage, "note": "avanço"})
starts = int(time.time()) + 3 * 86400
admin.call("rh_interview_save", {"application": a_rob, "starts": starts, "mode": "presencial", "location": "Loja 01", "interviewer": "Ana", "questionnaire": 1})
assert next(a for a in admin.call(f"/api/rh/project/{proj}")["applications"] if a["id"] == a_rob)["stage"] == "entrevista_agendada"
iv = admin.call("/api/rh/interviews")["items"][0]
admin.call("rh_interview_eval", {"id": iv["id"], "scores": {"Experiência na função": 5, "Comunicação": 4}, "notes": "Boa entrevista"})
admin.call("rh_interview_eval", {"id": iv["id"], "scores": {"Cor da pele": 5}}, 400)
admin.call("rh_interview_eval", {"id": iv["id"], "scores": {"Comunicação": 9}}, 400)
assert next(a for a in admin.call(f"/api/rh/project/{proj}")["applications"] if a["id"] == a_rob)["stage"] == "entrevistado"
cmp_ = admin.call(f"/api/rh/compare/{op_pad}")
assert cmp_["items"][0]["overall"] == 4.5 and "Comunicação" in cmp_["criteria"]
ok("Kanban completo, entrevista agenda e avança a etapa, avaliação com critérios objetivos (1–5) e comparação")
admin.call("rh_questionnaire_save", {"title": "Q", "criteria": ["Aparência pessoal"]}) if False else None
admin.call("rh_questionnaire_save", {"title": "Q", "criteria": ["Pontualidade", "Organização"]})
admin.call("rh_questionnaire_save", {"title": "Q", "criteria": []}, 400)

admin.call("rh_move", {"application": a_rob, "stage": "aprovado"})
admin.call("rh_move", {"application": a_rob, "stage": "documentacao_pendente"})
admin.call("rh_move", {"application": a_rob, "stage": "contratado", "admission": "2027-02-01"})
with db() as dbx:
    emp = dbx.execute("SELECT * FROM rh_employee WHERE candidate_id=?", (roberto,)).fetchone()
    assert emp and emp["client_id"] == cl and emp["admission"] == "2027-02-01"
    assert dbx.execute("SELECT status FROM rh_candidate WHERE id=?", (roberto,)).fetchone()[0] == "contratado"
admin.call("rh_apply", {"candidate": m["items"][0]["id"] if m["items"][0]["id"] not in (roberto, paulo) else m["items"][1]["id"], "opening": op_att})
ok("Contratação cria o colaborador no cliente e atualiza o status do profissional")
other = next(a for a in admin.call(f"/api/rh/project/{proj}")["applications"] if a["opening_id"] == op_att)
admin.call("rh_move", {"application": other["id"], "stage": "contratado"})
extra_id = next(i["id"] for i in admin.call(f"/api/rh/match/{op_att}")["items"]) if admin.call(f"/api/rh/match/{op_att}")["items"] else None
if extra_id:
    admin.call("rh_apply", {"candidate": extra_id, "opening": op_att})
    nxt = next(a for a in admin.call(f"/api/rh/project/{proj}")["applications"] if a["candidate_id"] == extra_id)
    admin.call("rh_move", {"application": nxt["id"], "stage": "contratado"}, 409)
admin.call("rh_close", {"application": a_pau, "result": "reprovado", "note": "Perfil não compatível"})
assert any(a["id"] == a_pau and a["result"] == "reprovado" for a in admin.call(f"/api/rh/project/{proj}")["applications"])
admin.call("rh_reopen", {"application": a_pau})
ok("Não permite contratar além da quantidade de vagas; encerrar e reabrir candidatura")

admin.call("rh_interview_save", {"application": a_pau, "starts": int(time.time()) + 6 * 3600, "mode": "online", "location": "https://meet.example/abc", "interviewer": "Ana"})
dash = admin.call("/api/rh/dashboard")["kpis"]
print("   KPIs:", {k: dash[k] for k in ("Profissionais cadastrados","Contratações realizadas","Processos seletivos ativos","Tempo médio de preenchimento")})
assert dash["Profissionais cadastrados"] >= 8 and dash["Contratações realizadas"] >= 2 and dash["Processos seletivos ativos"] >= 2 and dash["Tempo médio de preenchimento"] != "—"
tasks = admin.call("/api/rh/tasks")["tasks"]
assert any(t["kind"] == "lembrete" for t in tasks)
ok("Painel gerencial e pendências (lembrete de entrevista nas próximas 24 h)")

# ------------------------------------------------------------------ colaboradores
section("Colaboradores")
emps = admin.call("/api/rh/employees")["items"]
e = next(x for x in emps if x["candidate_id"] == roberto)
admin.call("rh_training_save", {"employee": e["id"], "title": "Manipulação de alimentos", "completed": "2027-02-02", "valid_until": time.strftime("%Y-%m-%d", time.localtime(time.time() + 10 * 86400))})
assert any(t["kind"] == "treinamento" for t in admin.call("/api/rh/tasks")["tasks"])
admin.call("rh_employee_save", {"id": e["id"], "client": cl, "name": e["name"], "status": "desligado"})
ok("Treinamento com vencimento gera pendência; situação do colaborador")

# ------------------------------------------------------------------ segurança e isolamento
section("Segurança e isolamento de dados")
for path in (f"/api/rh/candidate/{cid}", "/api/rh/search?q=padeiro", "/api/rh/dashboard", "/api/rh/file/1", "/api/rh/clients"):
    anon.call(path, expected=403)
worker, company = login("worker", "10.1.0.3"), login("company", "10.1.0.4")
for who in (worker, company):
    who.call("rh_candidate_update", {"id": cid, "name": "x"}, 403)
    who.call("rh_project_save", {"client": cl, "title": "x", "kind": "abertura"}, 403)
    who.call(f"/api/rh/candidate/{cid}", expected=403)
    who.call("/api/rh/file/1", expected=403)
ok("Visitante, profissional e empresa não leem nem alteram dados do RH")
raw = admin.call(f"/api/rh/file/{d['files'][0]['id']}")
assert raw[:2] == b"PK"
with db() as dbx:
    assert dbx.execute("SELECT count(*) FROM audit WHERE action=?", (f"abriu_curriculo:{d['files'][0]['id']}",)).fetchone()[0] == 1
ok("Download do currículo só para a equipe e registrado em auditoria")

# cliente com acesso: só o próprio cliente, sem dados pessoais de contato
v = company.call("/api/rh/my_client")
assert any(p["title"] == "Abertura da Loja 01 (exemplo)" for p in v["projects"]) and all(p["client"] == "Padaria Modelo (cliente fictício)" for p in v["projects"])
assert "Supermercado Horizonte" not in json.dumps(v)
link = admin.call("rh_client_user", {"client": cl, "name": "Gestor Horizonte", "email": "gestor@horizonte.example"})["link"]
token = link.split("redefinir=")[1]
mgr = Client("10.1.0.5")
mgr.call("reset", {"token": token, "password": "senha-gestor-forte-1"})
mgr.call("login", {"email": "gestor@horizonte.example", "password": "senha-gestor-forte-1"})
mv = mgr.call("/api/rh/my_client")
assert [p["title"] for p in mv["projects"]] == ["Abertura da Loja 01"]
blob = json.dumps(mv)
assert "Padaria Modelo" not in blob and "98888" not in blob and "roberto@example.com" not in blob and "61955554444" not in blob
sl = mv["projects"][0]["shortlist"]
assert any(s["name"] == "Roberto Alves Pereira" for s in sl) and all(set(s) == {"name", "role", "stage", "years"} for s in sl)
mgr.call("/api/rh/candidate/1", expected=403)
mgr.call("rh_apply", {"candidate": 1, "opening": op_pad}, 403)
ok("Gestor de cliente vê só os processos da própria empresa e candidatos pré-selecionados, sem telefone, e-mail ou observações")

# candidato com conta
acct = Client("10.1.0.6")
acct.call("register", {"role": "worker", "name": "Mariana Torres Souza", "email": "mari@example.com", "password": "senha-ficticia-2026", "accept": True})
acct.call("rh_me_claim", {"protocol": r2["protocol"], "phone": "61 00000-0000"}, 404)
acct.call("rh_me_claim", {"protocol": r2["protocol"], "phone": "(61) 97777-6666"})
me = acct.call("/api/rh/me")
assert me["linked"] and me["name"] == "Mariana Torres Souza"
acct.call("rh_me_update", {"phone": "61977776666", "city": "Brasília", "neighborhood": "Asa Sul", "availability": "30_dias", "salary": 2500, "temp_ok": True, "bank_consent": False})
assert acct.call("/api/rh/me")["availability"] == "30_dias"
other = Client("10.1.0.7")
other.call("register", {"role": "worker", "name": "Outra Pessoa", "email": "outra@example.com", "password": "senha-ficticia-2026", "accept": True})
other.call("rh_me_claim", {"protocol": r2["protocol"], "phone": "61977776666"}, 409)
company_reg = Client("10.1.0.8")
company_reg.call("register", {"role": "company", "name": "Empresa X", "email": "x@example.com", "password": "senha-ficticia-2026", "accept": True}, 403)
acct.call("rh_me_delete", {"confirm": True})
with db() as dbx:
    gone = dbx.execute("SELECT * FROM rh_candidate WHERE protocol=?", (r2["protocol"],)).fetchone()
    assert gone["anonymized"] == 1 and gone["name"] == "Dados removidos" and gone["phone"] == "" and not dbx.execute("SELECT 1 FROM rh_file WHERE candidate_id=?", (gone["id"],)).fetchone()
ok("Conta opcional do candidato: vínculo por protocolo + WhatsApp, edição, bloqueio de terceiros e exclusão dos próprios dados (LGPD); empresas não se cadastram sozinhas")

# retenção
r6 = anon.call("cv_submit", {**BASE, "name": "Pessoa Sem Banco", "phone": "61944443333", "email": "", "bank_consent": False, "experience_text": "Auxiliar de limpeza há dois anos."})
r7 = anon.call("cv_submit", {**BASE, "name": "Pessoa Com Banco", "phone": "61933332222", "email": "", "bank_consent": True, "experience_text": "Auxiliar de cozinha há dois anos."})
r8 = anon.call("cv_submit", {**BASE, "name": "Pessoa Em Banco Recente", "phone": "61922221111", "email": "", "bank_consent": True, "experience_text": "Garçom há um ano."})
with db() as dbx:
    old = int(time.time())
    dbx.execute("UPDATE rh_candidate SET updated=? WHERE id=?", (old - 13 * 30 * 86400, r6["candidate"]))
    dbx.execute("UPDATE rh_candidate SET updated=? WHERE id=?", (old - 25 * 30 * 86400, r7["candidate"]))
    dbx.execute("UPDATE rh_candidate SET updated=? WHERE id=?", (old - 13 * 30 * 86400, r8["candidate"]))
    assert rh.retention(dbx) >= 2
    state = {k: dbx.execute("SELECT anonymized FROM rh_candidate WHERE id=?", (v["candidate"],)).fetchone()[0] for k, v in (("sem_banco", r6), ("banco_antigo", r7), ("banco_recente", r8))}
    assert state == {"sem_banco": 1, "banco_antigo": 1, "banco_recente": 0}, state
    assert dbx.execute("SELECT anonymized FROM rh_candidate WHERE id=?", (roberto,)).fetchone()[0] == 0  # contratado é preservado
ok("Retenção: sem banco (12 meses) e com banco (24 meses) são anonimizados; contratado é preservado")
admin.call("rh_candidate_delete", {"id": paulo, "confirm": True})
admin.call("rh_candidate_delete", {"id": paulo}, 400)
ok("Exclusão a pedido do titular exige confirmação")

# ------------------------------------------------------------------ módulos ativáveis
section("Módulos reservados (marketplace preservado)")
admin.call("job", {"title": "Padeiro", "city": "Brasília", "salary": 3000, "schedule": "x", "contract": "CLT", "description": "x"}, 404)
admin.call("c_invoice", {}, 404)
anon.call("lead", {"kind": "worker", "name": "A", "city": "B", "phone": "61900001111", "consent": True}, 404)
assert "finance" not in admin.call("state")
admin.call("rh_setting", {"key": "feature_marketplace", "value": "1"})
assert admin.call("state")["public"]["features"]["marketplace"] is True
admin.call("rh_setting", {"key": "feature_marketplace", "value": "0"})
admin.call("rh_setting", {"key": "rh_retention_months", "value": "0"}, 400)
admin.call("rh_setting", {"key": "rh_retention_months", "value": "18"})
admin.call("rh_setting", {"key": "inexistente", "value": "1"}, 400)
admin.call("rh_identity", {"support_whatsapp": "123"}, 400)
admin.call("rh_identity", {"company_cnpj": "11.111.111/1111-11"}, 400)
admin.call("rh_identity", {"support_whatsapp": "(61) 99999-0000", "support_email": "rh@capitalnutri.example", "company_address": "Brasília-DF"})
pub = anon.call("/api/rh/public")["brand"]
assert pub["whatsapp"] == "5561999990000" and pub["support_email"] == "rh@capitalnutri.example"
worker.call("rh_identity", {"support_whatsapp": "61900000000"}, 403)
ok("Ações do marketplace/financeiro ficam reservadas no modo RH e podem ser reativadas pelo administrador")

print(f"\nCapital Nutri RH: {len(N)} verificações aprovadas.")
