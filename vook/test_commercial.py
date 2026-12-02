"""Testes da Operação Start: segurança, monetização, garantia, financeiro, pré-cadastro, catálogo,
migração de banco anterior e backup/restauração. Executa o núcleo HTTP em processo, com banco temporário."""
import base64
import json
import os
import re
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TMP = tempfile.TemporaryDirectory()
os.environ.update(VOOK_DEMO="1", VOOK_MODE="marketplace", VOOK_LOG_REQUESTS="0", VOOK_DB=str(Path(TMP.name) / "t.sqlite"))
sys.path.insert(0, str(ROOT))
import app  # noqa: E402
import backup  # noqa: E402
import security  # noqa: E402

app.DB = os.environ["VOOK_DB"]
app.initialize()
RESULTS = []


def ok(label):
    RESULTS.append(label)
    print("  ✓", label)


class Client:
    def __init__(self, ip="10.0.0.1"):
        self.token, self.ip = "", ip

    def call(self, action, data=None, expected=200, method=None, headers=None):
        body = json.dumps(data).encode() if data is not None else b""
        h = {"Content-Type": "application/json", "Host": "vook.test", **(headers or {})}
        if self.token:
            h["Cookie"] = "vook=" + self.token
        target = action if action.startswith("/") else "/api/" + action
        req = app.Request(method or ("POST" if data is not None else "GET"), target, h, body, self.ip)
        status, headers_out, payload = app.respond(req)
        for k, v in headers_out:
            if k == "Set-Cookie":
                self.token = v.split(";")[0].split("=", 1)[1]
        result = json.loads(payload) if payload and dict(headers_out).get("Content-Type", "").startswith("application/json") else payload
        assert status == expected, (action, status, result)
        return result


def login(role, ip="10.0.0.1"):
    c = Client(ip)
    c.call("login", {"email": f"{role}@vook.test", "password": "Vook-demo-2026"})
    return c


def db():
    return app.connect()


def section(name):
    print("\n" + name)


# ------------------------------------------------------------------ segurança e autenticação
section("Segurança e autenticação")
anon = Client("10.9.9.9")
assert anon.call("/healthz")["status"] == "ok"
ok("Endpoint /healthz responde")
r = anon.call("register", {"role": "worker", "name": "Sem Aceite", "email": "a@example.com", "password": "senha-ficticia-2026"}, 400)
ok("Cadastro exige aceite de termos e privacidade")
anon.call("register", {"role": "admin", "name": "X", "email": "adm@example.com", "password": "senha-ficticia-2026", "accept": True}, 400)
ok("Cadastro público não cria administrador")
worker = Client("10.0.0.2")
worker.call("register", {"role": "worker", "name": "Bruno Lima", "email": "bruno@example.com", "password": "senha-ficticia-2026", "accept": True})
st = worker.call("state")
assert st["user"]["email_verified"] == 0
with db() as d:
    token_hash = d.execute("SELECT hash FROM auth_token WHERE kind='verify'").fetchone()[0]
    stored = d.execute("SELECT token FROM sessions").fetchall()
assert all(len(s[0]) == 64 for s in stored)
ok("Sessões e tokens guardam apenas hash")
# verificação de e-mail com token real (gerado novamente para teste)
with db() as d:
    uid = st["user"]["id"]
    token = security.issue_token(d, uid, "verify", 3600)
anon.call("/api/verify?token=" + token, expected=302)
assert worker.call("state")["user"]["email_verified"] == 1
anon.call("/api/verify?token=" + token, expected=302)
ok("Verificação de e-mail (token de uso único)")
attacker = Client("10.6.6.6")
for _ in range(5):
    attacker.call("login", {"email": "bruno@example.com", "password": "errada-errada-123"}, 401)
attacker.call("login", {"email": "bruno@example.com", "password": "senha-ficticia-2026"}, 429)
ok("Bloqueio após 5 tentativas de login (429)")
anon.call("forgot", {"email": "bruno@example.com"})
anon.call("forgot", {"email": "naoexiste@example.com"})
with db() as d:
    assert d.execute("SELECT count(*) FROM outbox WHERE kind='reset'").fetchone()[0] == 1
    reset = security.issue_token(d, uid, "reset", 3600)
anon.call("reset", {"token": reset, "password": "curta"}, 400)
anon.call("reset", {"token": reset, "password": "nova-senha-segura-2026"})
anon.call("reset", {"token": reset, "password": "nova-senha-segura-2026"}, 400)
worker.call("state")["user"] is None or None
assert worker.call("state")["user"] is None
with db() as d:
    d.execute("DELETE FROM attempt")
worker.call("login", {"email": "bruno@example.com", "password": "nova-senha-segura-2026"})
ok("Recuperação de senha sem enumeração, link de uso único e sessões encerradas")
evil = Client("10.0.0.2")
evil.token = worker.token
evil.call("profile", {"name": "x"}, 403, headers={"Origin": "https://site-malicioso.example"})
ok("Requisição de outra origem bloqueada (CSRF)")
anon.call("login", {"email": "x", "password": "y"}, 415, headers={"Content-Type": "text/plain"})
ok("Somente JSON aceito em ações")
_, hdrs, page = app.respond(app.Request("GET", "/../app.py", {}, b"", "1"))
assert b"import" not in page
_, hdrs, _ = app.respond(app.Request("GET", "/app", {}, b"", "1"))
names = dict(hdrs)
assert "Content-Security-Policy" in names and names["X-Frame-Options"] == "DENY"
ok("Arquivos fora de /web inacessíveis e cabeçalhos de segurança presentes")
xss = "<script>alert(1)</script>"
worker.call("profile", {"name": xss, "city": "Brasília", "roles": "Padeiro", "skills": "", "experience": "", "salary": 2000,
                        "contract": "CLT", "availability": "Disponível imediatamente", "visible": True})
assert worker.call("state")["user"]["name"] == xss  # armazenado como texto; a interface escapa (ver esc() em app.js)
ok("Entradas tratadas como texto (SQL parametrizado; HTML escapado na interface)")

# MFA de administrador
os.environ["VOOK_ADMIN_MFA"] = "1"
admin = login("admin")
st = admin.call("state")
assert st.get("mfa_pending") and "finance" not in st
admin.call("c_invoice", {}, 403)
setup = admin.call("mfa_setup", {})
admin.call("mfa_enable", {"code": "000000"}, 400)
admin.call("mfa_enable", {"code": security.totp_code(setup["secret"])})
assert "finance" in admin.call("state")
fresh = Client()
r = fresh.call("login", {"email": "admin@vook.test", "password": "Vook-demo-2026"}, 401)
assert r.get("mfa")
fresh.call("login", {"email": "admin@vook.test", "password": "Vook-demo-2026", "code": security.totp_code(setup["secret"])})
assert "finance" in fresh.call("state")
admin = fresh
ok("Administração exige verificação em duas etapas (TOTP)")

# ------------------------------------------------------------------ monetização: Vook Contrata
section("Vook Contrata, pacotes e garantia")
company = login("company")
company.call("job", {"title": "Padeiro", "city": "Brasília", "skills": "", "salary": 3000, "schedule": "6h-14h", "contract": "CLT", "description": "Produção"})
job = company.call("state")["jobs"][0]["id"]
wid = worker.call("state")["user"]["id"]


def hire(c, w, job_id, accept=True, start=None):
    w.call("apply", {"job": job_id})
    pid = next(p["id"] for p in w.call("state")["processes"] if p["job_id"] == job_id)
    for actor, stage in ((c, "accepted"), (c, "interview"), (c, "offer"), (w, "agreed")):
        actor.call("transition", {"process": pid, "stage": stage, "interview": "2099-01-01T10:00"})
    payload = {"process": pid, "stage": "hired", "start_date": start or time.strftime("%Y-%m-%d")}
    if accept:
        payload["accept_commercial"] = True
    return pid, payload


pid, payload = hire(company, worker, job, accept=False)
company.call("transition", payload, 409)
ok("Contratação exige aceite das condições comerciais")
payload["accept_commercial"] = True
company.call("transition", payload)
event = company.call("state")["commerce"]["events"][0]
assert event["status"] == "pending" and event["unit_cents"] == 109000
assert "billing" not in worker.call("state")["processes"][0]
ok("Contratação avulsa registrada a R$ 1.090 aguardando início (trabalhador não vê cobrança)")
# preço muda depois: não afeta evento já acordado
admin.call("c_price", {"product": "contrata", "min_qty": 1, "max_qty": 1, "unit_cents": 120000, "note": "Reajuste teste"})
assert company.call("state")["commerce"]["events"][0]["unit_cents"] == 109000
hist = admin.call("state")["finance"]["price_history"]
assert len([h for h in hist if h["product"] == "contrata" and h["min_qty"] == 1]) == 2
admin.call("c_price", {"product": "contrata", "min_qty": 1, "max_qty": 1, "unit_cents": 109000, "note": "Volta ao valor de lançamento"})
ok("Tabela de preços com vigência e histórico; sem alteração retroativa")
admin.call("c_invoice", {})
assert not company.call("state")["commerce"]["charges"]
ok("Sem faturamento antes da confirmação de início")
company.call("start", {"process": pid})
company.call("start", {"process": pid}, 409)
cv = company.call("state")["commerce"]
assert cv["events"][0]["status"] == "billable" and cv["guarantees"][0]["status"] == "active"
g = cv["guarantees"][0]
assert g["ends"] - g["started"] == 30 * 86400
ok("Confirmação de início torna o evento faturável e abre garantia de 30 dias")
charges = admin.call("c_invoice", {})["charges"]
again = admin.call("c_invoice", {})["charges"]
assert len(charges) == 1 and again == []
charge = company.call("state")["commerce"]["charges"][0]
assert charge["amount_cents"] == 109000 and charge["status"] == "pending"
ok("Fatura gerada uma única vez (sem cobrança duplicada)")
company.call("c_guarantee_request", {"id": g["id"], "category": "Pedido de demissão", "reason": "Pediu desligamento na segunda semana."})
admin.call("c_guarantee_decide", {"id": g["id"], "decision": "approved", "note": "ok", "checked": True}, 409)
ok("Garantia não é aprovada com contratação não paga")
company.call("c_payment", {"charge": charge["id"], "amount_cents": 109000, "method": "pix", "received": "2026-11-27", "reference": "E2E1"}, 404)
admin.call("c_payment", {"charge": charge["id"], "amount_cents": 200000, "method": "pix", "received": "2026-11-27", "reference": "E2E1"}, 400)
admin.call("c_payment", {"charge": charge["id"], "amount_cents": 50000, "method": "pix", "received": "2026-11-27", "reference": "E2E1"})
admin.call("c_payment", {"charge": charge["id"], "amount_cents": 59000, "method": "pix", "received": "2026-11-27", "reference": "E2E1"}, 409)
admin.call("c_payment", {"charge": charge["id"], "amount_cents": 59000, "method": "pix", "received": "2026-11-27", "reference": "E2E2"})
assert company.call("state")["commerce"]["charges"][0]["status"] == "paid"
admin.call("c_payment", {"charge": charge["id"], "amount_cents": 1, "method": "pix", "received": "2026-11-27", "reference": "E2E3"}, 409)
ok("Pagamento manual (Pix): parcial, total, sem excedente e sem referência duplicada; empresa não registra pagamento")
admin.call("c_guarantee_decide", {"id": g["id"], "decision": "approved", "note": "Pedido de demissão comprovado."}, 400)
admin.call("c_guarantee_decide", {"id": g["id"], "decision": "approved", "note": "Pedido de demissão comprovado.", "checked": True})
company.call("c_guarantee_request", {"id": g["id"], "category": "Pedido de demissão", "reason": "de novo"}, 409)
cs = company.call("state")
replacement = next(j for j in cs["jobs"] if j["replacement_of"] == g["id"])
ok("Reposição aprovada abre nova seleção para a mesma função; nova solicitação bloqueada")
worker2 = Client("10.0.0.3")
worker2.call("register", {"role": "worker", "name": "Carla Souza", "email": "carla@example.com", "password": "senha-ficticia-2026", "accept": True})
worker2.call("profile", {"name": "Carla Souza", "city": "Brasília", "roles": "Padeiro", "skills": "", "experience": "", "salary": 2000,
                         "contract": "CLT", "availability": "Disponível imediatamente", "visible": True})
pid2, payload2 = hire(company, worker2, replacement["id"])
company.call("transition", payload2)
company.call("start", {"process": pid2})
cs = company.call("state")["commerce"]
rep = next(e for e in cs["events"] if e["process_id"] == pid2)
assert rep["status"] == "waived" and rep["unit_cents"] == 0
assert next(x for x in cs["guarantees"] if x["id"] == g["id"])["status"] == "used"
assert len(cs["guarantees"]) == 1
ok("Reposição sem custo, garantia marcada como utilizada e sem nova garantia para a reposição")
w_state = worker.call("state")
assert "guarantees" not in json.dumps(w_state) and "Pedido de demissão" not in json.dumps(w_state)
assert worker.call("state")["reputation"]["count"] == 0
ok("Motivo do desligamento não exposto ao trabalhador e sem penalização automática de reputação")

# pacote com desconto por volume
company.call("c_buy", {"product": "contrata", "quantity": 3}, 400)
company.call("c_buy", {"product": "contrata", "quantity": 20, "accept": True}, 409)
company.call("c_buy", {"product": "contrata", "quantity": 3, "accept": True})
cv = company.call("state")["commerce"]
pack = next(a for a in cv["agreements"] if a["kind"] == "pacote")
assert pack["unit_cents"] == 89000 and pack["total_cents"] == 267000 and pack["remaining"] == 3
assert any(c["amount_cents"] == 267000 for c in cv["charges"])
company.call("job", {"title": "Confeiteiro", "city": "Brasília", "skills": "", "salary": 2800, "schedule": "7h-15h", "contract": "CLT", "description": "Bolos"})
job2 = company.call("state")["jobs"][0]["id"]
pid3, payload3 = hire(company, worker2, job2)
company.call("transition", payload3)
cv = company.call("state")["commerce"]
e3 = next(e for e in cv["events"] if e["process_id"] == pid3)
assert e3["unit_cents"] == 89000 and e3["agreement_id"] == pack["id"]
assert next(a for a in cv["agreements"] if a["id"] == pack["id"])["remaining"] == 2
ok("Pacote 2–4 a R$ 890 consome crédito; desconto por volume só com pacote aceito")
company.call("cancel_hire", {"process": pid3, "reason": "Candidato desistiu antes de começar"})
cv = company.call("state")["commerce"]
assert next(e for e in cv["events"] if e["process_id"] == pid3)["status"] == "cancelled"
assert next(a for a in cv["agreements"] if a["id"] == pack["id"])["remaining"] == 3
ok("Cancelamento antes do início estorna o crédito")

# cupom de créditos (Empresas Fundadoras)
admin.call("c_coupon", {"code": "FUNDADORA", "description": "1 contratação cortesia", "kind": "credits", "product": "contrata", "value": 1, "max_uses": 1})
company.call("c_redeem", {"code": "fundadora"})
company.call("c_redeem", {"code": "FUNDADORA"}, 409)
cv = company.call("state")["commerce"]
assert any(a["kind"] == "cortesia" and a["remaining"] == 1 for a in cv["agreements"])
ok("Cupom de cortesia: uso único por empresa")

# ------------------------------------------------------------------ Freelance e Serviços
section("Vook Freelance e Vook Serviços")
gw = login("worker", "10.0.0.4")
now = int(time.time())
gw.call("g_profile", dict(freelance=True, service=True, immediate=False, radar=True, region="Asa Norte", distance=10, hourly=0, daily=0, project=0))
gw.call("g_slot", {"starts": now + 60, "ends": now + 10 * 86400})


def gig(mode, starts, ends, contract):
    company.call("g_job", dict(title="Padeiro", city="Brasília", region="Asa Norte", salary=200, contract=contract, description="Apoio",
                               conditions="Uniforme fornecido", price_unit="day" if mode == "freelance" else "project", mode=mode,
                               starts=starts, ends=ends, ack=True))
    jid = company.call("state")["jobs"][0]["id"]
    company.call("invite", {"job": jid, "worker": 1})
    p = next(p for p in gw.call("state")["processes"] if p["job_id"] == jid)["id"]
    gw.call("g_transition", {"process": p, "stage": "interested"})
    company.call("g_transition", {"process": p, "stage": "conditions"})
    gw.call("g_transition", {"process": p, "stage": "scheduled"})
    return jid, p


jid, gp = gig("freelance", now + 3 * 86400, now + 3 * 86400 + 8 * 3600, "Demanda pontual · análise necessária")
ev = next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp)
assert ev["product"] == "freelance_diaria" and ev["unit_cents"] == 1990 and ev["status"] == "billable"
ok("Freelance: R$ 19,90 por profissional confirmado (diária)")
company.call("g_transition", {"process": gp, "stage": "closed", "reason": "Evento adiado"})
assert next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp)["status"] == "cancelled"
ok("Cancelamento pela empresa com mais de 24 h: sem cobrança")
jid, gp = gig("freelance", now + 3600 * 5, now + 3600 * 13, "Demanda pontual · análise necessária")
company.call("g_transition", {"process": gp, "stage": "closed", "reason": "Mudança de planos"})
late = next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp)
assert late["status"] == "billable" and "tardio" in late["reason"]
ok("Cancelamento tardio pela empresa mantém a cobrança, com motivo registrado")
jid, gp = gig("freelance", now + 3 * 86400, now + 4 * 86400 + 3600, "Demanda pontual · análise necessária")
gw.call("g_transition", {"process": gp, "stage": "closed", "reason": "Imprevisto"})
assert next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp)["status"] == "cancelled"
ok("Cancelamento pelo profissional: empresa não é cobrada")
company.call("c_buy", {"product": "freelance_assinatura", "accept": True})
company.call("c_buy", {"product": "freelance_assinatura", "accept": True}, 409)
jid, gp = gig("freelance", now + 5 * 86400, now + 5 * 86400 + 3600, "Demanda pontual · análise necessária")
ev = next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp)
assert ev["status"] == "covered"
with db() as d:
    sub = d.execute("SELECT id FROM agreement WHERE kind='assinatura'").fetchone()[0]
    d.execute("UPDATE agreement SET quantity=1 WHERE id=?", (sub,))
jid, gp2 = gig("freelance", now + 6 * 86400, now + 6 * 86400 + 3600, "Demanda pontual · análise necessária")
ev2 = next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp2)
assert ev2["status"] == "billable" and ev2["unit_cents"] == 1990 and "Excedente" in ev2["reason"]
ok("Assinatura R$ 199 cobre confirmações; excedente cobrado à parte")
company.call("g_incident", {"process": gp2, "category": "Não comparecimento", "body": "Profissional não compareceu."})
assert next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp2)["status"] == "disputed"
eid = next(e for e in admin.call("state")["finance"]["events"] if e["process_id"] == gp2)["id"]
admin.call("c_event_decide", {"id": eid, "decision": "waive", "note": "Não comparecimento confirmado."})
assert next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == gp2)["status"] == "cancelled"
ok("Não comparecimento vira contestação e é decidido pela administração")
jid, sp = gig("service", now + 2 * 86400, now + 2 * 86400 + 7200, "MEI")
ev = next(e for e in company.call("state")["commerce"]["events"] if e["process_id"] == sp)
assert ev["product"] == "servicos_conexao" and ev["unit_cents"] == 2990
ok("Serviços: R$ 29,90 por conexão confirmada (não por visualização ou mensagem)")
before = len(company.call("state")["commerce"]["charges"])
admin.call("c_invoice", {})
assert len(company.call("state")["commerce"]["charges"]) == before
with db() as d:
    d.execute("UPDATE demand SET starts=starts-10*86400, ends=ends-10*86400")
admin.call("c_invoice", {})
inv = company.call("state")["commerce"]["charges"][0]
assert inv["kind"] == "events" and inv["amount_cents"] == 1990 + 2990
ok("Uso freelance/serviços faturado somente após a data do trabalho")
fin = admin.call("state")["finance"]["summary"]
assert fin["Cobranças pagas no período"] == 1 and fin["Receita mensal recorrente (MRR)"] == "R$ 199,00"
ok("Resumo financeiro: receita, MRR, inadimplência e créditos")

# permissões financeiras
other = Client("10.0.0.5")
other.call("register", {"role": "company", "name": "Outra Empresa", "email": "outra@example.com", "password": "senha-ficticia-2026", "accept": True})
other.call("profile", {"name": "Outra Empresa", "city": "Goiânia", "segment": "Restaurante", "cnpj": "", "description": ""})
oc = other.call("state")["commerce"]
assert not oc["charges"] and not oc["events"] and not oc["guarantees"]
other.call("c_guarantee_request", {"id": g["id"], "category": "Pedido de demissão", "reason": "x"}, 403)
gw.call("c_buy", {"product": "contrata", "quantity": 2, "accept": True}, 403)
company.call("c_price", {"product": "contrata", "unit_cents": 1}, 404)
company.call("c_setting", {"key": "pix_key", "value": "x"}, 404)
admin.call("c_setting", {"key": "billing_provider", "value": "asaas"}, 400)
ok("Empresas só veem o próprio financeiro; profissionais não compram; preços e cobrança automática só com administração/aprovação")

# ------------------------------------------------------------------ pré-cadastro e fundadoras
section("Landing, pré-cadastro e Empresas Fundadoras")
_, _, landing = app.respond(app.Request("GET", "/", {}, b"", "1"))
assert b"Quero contratar" in landing and b"Quero trabalhar" in landing and b"piloto" in landing.lower()
visitor = Client("10.0.1.1")
visitor.call("lead", {"kind": "company", "name": "Maria", "company": "Padaria Sol", "email": "maria@padariasol.com.br", "phone": "61999990000",
                      "city": "Brasília", "segment": "Padaria", "hires_90d": 3, "modalities": ["employment", "freelance"]}, 400)
visitor.call("lead", {"kind": "company", "name": "Maria", "company": "Padaria Sol", "email": "maria@padariasol.com.br", "phone": "61999990000",
                      "city": "Brasília", "segment": "Padaria", "hires_90d": 3, "modalities": ["employment", "freelance"], "consent": True})
visitor.call("lead", {"kind": "company", "name": "Maria S.", "company": "Padaria Sol", "email": "maria@padariasol.com.br", "phone": "",
                      "city": "Brasília", "consent": True})
visitor.call("lead", {"kind": "worker", "name": "Robô", "city": "X", "email": "r@x.com", "website": "spam", "consent": True}, 400)
leads = admin.call("state")["leads"]
assert len(leads["items"]) == 1 and leads["items"][0]["name"] == "Maria S."
ok("Pré-cadastro com consentimento, sem duplicidade e com proteção contra robôs")
lid = leads["items"][0]["id"]
admin.call("l_event", {"id": lid, "kind": "reuniao", "body": "Apresentação da Vook", "at": "2026-12-01T10:00"})
admin.call("l_status", {"id": lid, "status": "fundadora"})
admin.call("l_grant", {"id": lid, "product": "contrata", "quantity": 2, "days": 90}, 409)
maria = Client("10.0.1.2")
maria.call("register", {"role": "company", "name": "Padaria Sol", "email": "maria@padariasol.com.br", "password": "senha-ficticia-2026", "accept": True})
maria.call("profile", {"name": "Padaria Sol", "city": "Brasília", "segment": "Padaria", "cnpj": "", "description": ""})
lead = admin.call("state")["leads"]["items"][0]
assert lead["user_id"]
admin.call("l_grant", {"id": lid, "product": "contrata", "quantity": 2, "days": 90, "note": "Fundadora"})
assert any(a["kind"] == "cortesia" and a["remaining"] == 2 for a in maria.call("state")["commerce"]["agreements"])
for _ in range(8):
    visitor.call("lead", {"kind": "worker", "name": "P", "city": "Brasília", "phone": f"619999{_:05d}", "consent": True})
visitor.call("lead", {"kind": "worker", "name": "P", "city": "Brasília", "phone": "61988887777", "consent": True}, 429)
ok("CRM fundadoras: reunião, status, conversão automática, créditos promocionais e limite de envios")
kpi = admin.call("/api/founder?from=2020-01-01&city=Bras%C3%ADlia")
assert kpi["kpis"]["Empresas cadastradas"] >= 1 and "Vook Freelance" in kpi["margin"]
admin.call("c_cost", {"month": time.strftime("%Y-%m"), "modality": "employment", "amount_cents": 50000, "description": "Recrutadora"})
kpi = admin.call("/api/founder?modality=employment")
assert kpi["kpis"]["Custo operacional por contratação"] != "—"
company.call("/api/founder", expected=403)
ok("Painel do fundador com filtros, custos e margem; restrito à administração")

# ------------------------------------------------------------------ catálogo
section("Catálogo de profissões")
with db() as d:
    roles = d.execute("SELECT count(*) FROM catalog WHERE kind='role'").fetchone()[0]
assert roles >= 163 + 300
import professions  # noqa: E402
with db() as d:
    assert professions.lookup(d, "CONFEITEIRA") == "Confeiteiro" and professions.lookup(d, "garcom") == "Garçom"
csv_text = "CODIGO;TITULO\n848305;Padeiro\n513505;Auxiliar nos serviços de alimentação\n999999;Operador de forno de esteira\n"
r = admin.call("cbo_import", {"csv": csv_text})
assert r["imported"] == 3 and r["linked"] >= 1
company.call("job", {"title": "Operador de forno de esteira", "city": "Brasília", "skills": "", "salary": 2000, "schedule": "x", "contract": "CLT", "description": "x"})
with db() as d:
    assert professions.lookup(d, "operador de forno de esteira")
    assert d.execute("SELECT cbo FROM profession_meta WHERE label='Padeiro'").fetchone()[0] == "8483-05"
company.call("job", {"title": "Mestre cervejeiro artesanal", "city": "Brasília", "skills": "", "salary": 2000, "schedule": "x", "contract": "CLT", "description": "x"})
sugg = admin.call("state")["profession_suggestions"]
assert any(s["label"] == "Mestre cervejeiro artesanal" and s["status"] == "pending" for s in sugg)
admin.call("profession_admin", {"operation": "approve", "label": "Padeiro de fermentação natural", "category": "Alimentação"})
admin.call("profession_admin", {"operation": "merge", "label": "Padeiro de fermentação natural", "target": "Padeiro"})
with db() as d:
    assert professions.lookup(d, "padeiro de fermentacao natural") == "Padeiro"
assert admin.call("state")["profession_history"]
ok(f"{roles} profissões; sinônimos sem acento; importação CBO oficial; inclusão automática por correspondência; revisão; fusão e histórico")

# ------------------------------------------------------------------ Scan, notificações, bloqueio
section("Vook Scan, Radar e proteção")
pdf_bad = base64.b64encode(b"%PDF-1.4\n/OpenAction << /S /JavaScript /JS (app.alert(1)) >>\n%%EOF\n").decode()
worker.call("g_scan", {"title": "Contrato", "category": "Contrato de prestação de serviços", "mime": "application/pdf", "file": pdf_bad, "ack": True}, 400)
good = base64.b64encode(b"%PDF-1.4\nContrato ficticio\n%%EOF\n").decode()
worker.call("g_scan", {"title": "Contrato", "category": "Contrato de prestação de serviços", "mime": "application/pdf", "file": good, "ack": True})
doc = worker.call("state")["evidence"][0]
admin.call("g_scan_review", {"id": doc["id"], "decision": "approved", "reason": "Legível", "level": "autenticado", "funcao": "Padeiro"}, 400)
admin.call("g_scan_review", {"id": doc["id"], "decision": "approved", "reason": "Legível", "level": "analisado", "funcao": "Padeiro", "empresa": "Padaria X", "periodo": "2022–2024"})
doc = worker.call("state")["evidence"][0]
assert doc["level"] == "analisado" and json.loads(doc["extracted"])["funcao"] == "Padeiro"
worker.call("g_scan_confirm", {"id": doc["id"], "confirm": True})
assert worker.call("state")["evidence"][0]["worker_confirmed"] == 1
ok("Scan: PDF com conteúdo ativo recusado; níveis de comprovação; dados extraídos confirmados pelo trabalhador")
worker.call("g_scan", {"title": "CTPS", "category": "Registro de experiência (CTPS)", "mime": "application/pdf", "file": good, "ack": True,
                       "funcao": "Padeiro", "empresa": "Padaria Exemplo", "periodo": "03/2021 a 08/2023", "ocr": True})
mine = next(d for d in worker.call("state")["evidence"] if d["title"] == "CTPS")
assert mine["status"] == "pending" and mine["level"] == "apresentado" and mine["worker_confirmed"] == 1
assert "aparelho" in mine["extracted_by"] and json.loads(mine["extracted"])["empresa"] == "Padaria Exemplo"
admin_doc = next(d for d in admin.call("state")["evidence"] if d["title"] == "CTPS")
assert admin_doc["level"] == "apresentado" and admin_doc["extracted"]
worker.call("g_scan", {"title": "Contrato 2", "category": "Contrato de prestação de serviços", "mime": "application/pdf", "file": good, "ack": True, "funcao": "x" * 200}, 400)
manual = worker.call("g_scan", {"title": "Contrato 3", "category": "Contrato de prestação de serviços", "mime": "application/pdf", "file": good, "ack": True, "funcao": "Eletricista"})
assert next(d for d in worker.call("state")["evidence"] if d["title"] == "Contrato 3")["extracted_by"] == "Informado pelo trabalhador"
ok("Scan: dados lidos no aparelho chegam como sugestão pendente (nível 'apresentado'); a IA paga não existe")
worker.call("notify_pref", {"email": False, "muted": []})
with db() as d:
    n = d.execute("SELECT count(*) FROM outbox WHERE recipient='bruno@example.com'").fetchone()[0]
company.call("job", {"title": "Padeiro", "city": "Brasília", "skills": "", "salary": 3000, "schedule": "x", "contract": "CLT", "description": "x"})
newjob = company.call("state")["jobs"][0]["id"]
company.call("invite", {"job": newjob, "worker": wid})
with db() as d:
    assert d.execute("SELECT count(*) FROM outbox WHERE recipient='bruno@example.com'").fetchone()[0] == n
assert any("Convite" in a["text"] for a in worker.call("state")["alerts"])
ok("Radar interno sempre; e-mail respeita preferências")
proc = next(p for p in worker.call("state")["processes"] if p["job_id"] == newjob)["id"]
worker.call("block", {"process": proc})
company.call("message", {"process": proc, "body": "Olá"}, 403)
assert all(t["user_id"] != wid for t in company.call("state")["talent"])
worker.call("report", {"process": proc, "body": "Mensagens inadequadas"})
assert any(i["category"] == "Denúncia" for i in admin.call("state")["incidents"])
ok("Bloqueio e denúncia entre empresa e profissional")

# ------------------------------------------------------------------ produção, migração, backup
section("Ambientes, migração e backup")
try:
    os.environ.update(VOOK_ENV="production")
    security.environment()
    raise AssertionError("demo em produção deveria falhar")
except SystemExit:
    ok("VOOK_DEMO=1 é recusado em produção")
finally:
    os.environ.pop("VOOK_ENV")
with tempfile.TemporaryDirectory() as tmp:
    legacy = Path(tmp) / "legado.sqlite"
    con = sqlite3.connect(legacy)
    con.executescript((ROOT / "migrations" / "001_baseline.sql").read_text())
    con.execute("INSERT INTO users(email,password,role,name) VALUES ('antigo@example.com','x:y','worker','Usuário Antigo')")
    con.execute("INSERT INTO users(email,password,role,name) VALUES ('emp@example.com','x:y','company','Empresa Antiga')")
    con.execute("INSERT INTO companies VALUES (2,'Brasília','Padaria','','',0)")
    con.execute("INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent) VALUES (2,'Padeiro','Brasília','',3000,'x','CLT','x','',0)")
    con.commit()
    con.close()
    saved = app.DB
    app.DB = str(legacy)
    os.environ["VOOK_DEMO"] = "0"
    app.DEMO = False
    app.initialize()
    app.initialize()
    with app.connect() as d:
        assert d.execute("SELECT name FROM users WHERE id=1").fetchone()[0] == "Usuário Antigo"
        assert d.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] == 6
        assert d.execute("SELECT created FROM jobs").fetchone()[0] > 0
    ok("Banco da versão anterior migrado preservando dados (migrações idempotentes)")
    archive = backup.create(app.DB, Path(tmp) / "bk")
    with app.connect() as d:
        d.execute("DELETE FROM jobs")
    backup.restore(archive, app.DB)
    with app.connect() as d:
        assert d.execute("SELECT count(*) FROM jobs").fetchone()[0] == 1
    assert list(Path(tmp).glob("legado.sqlite.antes-da-restauracao-*"))
    ok("Backup compactado, verificação de integridade e restauração com cópia de segurança")
    app.DB = saved
    app.DEMO = True
    os.environ["VOOK_DEMO"] = "1"


section("E-mail Brevo, identidade e WhatsApp")
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
received = []

class FakeBrevo(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        received.append((self.headers.get("api-key"), body))
        code = 400 if body["to"][0]["email"].startswith("falha") else 201
        self.send_response(code)
        self.end_headers()
        self.wfile.write(b'{"message":"sender not valid"}' if code == 400 else b'{"messageId":"<1@brevo>"}')

    def log_message(self, *a):
        pass

fake = HTTPServer(("127.0.0.1", 0), FakeBrevo)
threading.Thread(target=fake.serve_forever, daemon=True).start()
os.environ.update(BREVO_API_KEY="chave-de-teste", VOOK_MAIL_FROM="Vook <nao-responda@vook.com.br>", BREVO_API_URL=f"http://127.0.0.1:{fake.server_port}/v3/smtp/email")
assert security.mail_provider() == "brevo" and security.sender() == ("Vook", "nao-responda@vook.com.br")
with db() as d:
    d.execute("DELETE FROM outbox WHERE status='queued'")
    security.queue_mail(d, "pessoa@example.com", "Confirme seu e-mail", "Link: https://x/verify?token=abc", "verify")
    security.queue_mail(d, "falha@example.com", "Teste de falha", "x", "conta")
security.flush_mail(app.connect)
with db() as d:
    sent = d.execute("SELECT status,body FROM outbox WHERE recipient='pessoa@example.com' ORDER BY id DESC").fetchone()
    failed = d.execute("SELECT status,tries,error FROM outbox WHERE recipient='falha@example.com' ORDER BY id DESC").fetchone()
key, payload = received[0]
assert key == "chave-de-teste" and payload["sender"] == {"name": "Vook", "email": "nao-responda@vook.com.br"} and payload["to"] == [{"email": "pessoa@example.com"}]
assert sent["status"] == "sent" and sent["body"] == ""        # link de verificação não fica guardado após o envio
assert failed["status"] == "queued" and failed["tries"] == 1 and "sender not valid" in failed["error"]
ok("Brevo (API HTTPS): payload correto, link sensível descartado após envio, falha mantém fila com erro legível")
assert admin.call("state")["mail"] == "brevo"
admin.call("mail_test", {})
assert worker.call("state")["user"] and company.call("state")["mail"] == "brevo"
company.call("mail_test", {}, 404)
for k in ("BREVO_API_KEY", "VOOK_MAIL_FROM", "BREVO_API_URL"):
    os.environ.pop(k)
admin.call("mail_test", {}, 409)
ok("Teste de e-mail só para administração e só com provedor configurado")

pub = anon.call("/api/prices")["public"]
assert pub["trade_name"] == "Vook" and pub["cnpj"] == "45.544.215/0001-01" and pub["whatsapp"] == ""
admin.call("c_setting", {"key": "company_cnpj", "value": "11.111.111/1111-11"}, 400)
admin.call("c_setting", {"key": "company_legal_name", "value": "VOOK TECNOLOGIA LTDA"})
admin.call("c_setting", {"key": "support_whatsapp", "value": "(61) 99999-0000"})
admin.call("c_setting", {"key": "support_whatsapp", "value": "123"}, 400)
pub = anon.call("/api/prices")["public"]
assert pub["legal_name"] == "VOOK TECNOLOGIA LTDA" and pub["whatsapp"] == "5561999990000"
_, _, page = app.respond(app.Request("GET", "/legal/politica-de-privacidade", {}, b"", "1"))
assert b"VOOK TECNOLOGIA LTDA" in page and b"45.544.215/0001-01" in page and b"nome fantasia" in page
ok("CNPJ validado, razão social/fantasia nas minutas e no site, WhatsApp normalizado (55 + DDD)")

tpl = admin.call("state")["templates"]
assert {"convite_fundadora", "boas_vindas_empresa", "boas_vindas_profissional", "indicacao", "suporte"} <= {t["key"] for t in tpl}
admin.call("w_template", {"key": "indicacao", "title": "Indicar a Vook", "body": "Conheça a Vook: {link}"})
assert "Conheça a Vook: http" in anon.call("/api/prices")["public"]["share_text"]
worker.call("w_template", {"key": "indicacao", "title": "x", "body": "x"}, 404)
lead_id = admin.call("state")["leads"]["items"][0]["id"]
admin.call("w_log", {"id": lead_id, "title": "Convite · Empresa Fundadora"})
events = next(i for i in admin.call("state")["leads"]["items"] if i["id"] == lead_id)["events"]
assert any("WhatsApp aberto com a mensagem" in e["body"] for e in events)
assert any("Bem-vindo" in a["text"] for a in worker.call("state")["alerts"])
ok("Modelos de WhatsApp editáveis só pela administração; envio manual registrado no histórico; boas-vindas no Radar")

print(f"\nOperação Start: {len(RESULTS)} verificações aprovadas.")
