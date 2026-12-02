"""Vook — Sua história abre portas.

Núcleo da aplicação: regras de negócio (Empregos, Freelance, Serviços), autenticação e roteamento HTTP.
O mesmo núcleo atende o servidor local de demonstração (`python app.py`) e o servidor de produção
WSGI (`gunicorn wsgi:application`, ver wsgi.py).
"""
import gigs
import professions
import commerce
import growth
import security
import backup
import messaging
import rh
import rh_api
import hmac
import hashlib
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import threading
import time
import traceback
from datetime import date, datetime
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

VERSION = "start-1.0.0"
ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
DB = os.environ.get("VOOK_DB", str(ROOT / "vook.sqlite"))
ENV = security.environment()
DEMO = os.environ.get("VOOK_DEMO") == "1"
PILOT = os.environ.get("VOOK_PILOT", "1") == "1"
MODE = os.environ.get("VOOK_MODE", "rh")  # rh = Capital Nutri RH (padrão) | marketplace = Vook original (preservado)
if MODE not in ("rh", "marketplace"):
    raise SystemExit("VOOK_MODE inválido. Use rh ou marketplace.")
RH_DEFAULTS = {"company_trade_name": "Capital Nutri", "company_legal_name": "Nutripro Gestao em Alimentos LTDA", "company_cnpj": "31.040.851/0001-91",
               "support_email": "contato@nutripro.com.br", "privacy_email": "contato@nutripro.com.br"}
MARKETPLACE_ACTIONS = {"job", "close_job", "invite", "apply", "transition", "start", "cancel_hire", "review", "message", "favorite", "passport", "dispute", "report", "block",
                       "resolve", "verify", "plan", "profile"}


def features(db):
    """Módulos ativáveis. O padrão depende do modo; a administração pode ligar/desligar em Configurações."""
    base = {"rh": MODE == "rh", "marketplace": MODE == "marketplace", "finance": MODE == "marketplace", "founders": MODE == "marketplace"}
    for key in base:
        value = commerce.setting(db, "feature_" + key)
        if value in ("0", "1"):
            base[key] = value == "1"
    return base


def public_info(db):
    info = messaging.public(db, security.public_url())
    feat = features(db)
    rh_only = feat["rh"] and not feat["marketplace"]
    info.update(mode="rh" if rh_only else "marketplace", features=feat,
                brand="Capital Nutri RH" if rh_only else "Vook", whatsapp_cv=info["whatsapp"])
    return info


def gate(action):
    if action.startswith("rh_"):
        return "rh"
    if action.startswith("c_"):
        return "finance"
    if action.startswith("l_"):
        return "founders"
    if action.startswith("g_") or action in MARKETPLACE_ACTIONS:
        return "marketplace"
    return None
PUBLIC = "r.id NOT IN (SELECT review_id FROM disputes WHERE status='pending') AND r.status='active' AND (p.review_deadline<=unixepoch() OR (SELECT count(*) FROM reviews rr WHERE rr.process_id=p.id)=2)"
PRAISE = {
    "worker": ("Pontual", "Educado", "Prestativo", "Organizado", "Comprometido", "Proativo", "Qualidade técnica", "Trabalha bem em equipe", "Cumpre o combinado", "Higiene e organização"),
    "company": ("Paga em dia", "Respeita os profissionais", "Cumpre o combinado", "Boa liderança", "Ambiente organizado", "Ambiente seguro", "Comunicação clara", "Respeita a jornada acordada"),
}
AVAILABILITY = ("Disponível imediatamente", "Empregado, mas aberto a propostas", "Disponível somente para trabalhos extras", "Disponível a partir de uma data específica", "Temporariamente indisponível", "Não estou procurando emprego")
CONTRACTS = ("CLT", "Temporário", "Extra", "Aprendiz", "Estágio")
STAGES = {"invited": "Convite recebido", "applied": "Candidatura enviada", "accepted": "Em seleção", "interview": "Entrevista", "offer": "Proposta", "agreed": "Proposta aceita", "hired": "Contratação confirmada", "completed": "Experiência concluída", "closed": "Encerrado"}
TERMS_VERSION = "2026-11-27"
PUBLIC_ACTIONS = ("login", "register", "logout", "forgot", "reset", "lead", "cv_submit")
MFA_FREE = ("mfa_setup", "mfa_enable", "logout", "password")
EMAIL_KINDS = ("convite", "candidatura", "entrevista", "proposta", "contratacao", "garantia", "cobranca", "scan", "conta")


def connect():
    db = sqlite3.connect(DB, timeout=15)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA busy_timeout=15000")
    return db


def digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def encode(password):
    salt = secrets.token_hex(16)
    return f"{salt}:{digest(password,salt)}"


def verify(password, stored):
    salt, expected = stored.split(":")
    return hmac.compare_digest(expected, digest(password, salt))


DUMMY_HASH = encode(secrets.token_hex(8))


def migrate(db):
    """Migrações versionadas (pasta migrations/). Cada arquivo roda uma única vez, de forma atômica."""
    db.execute("CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY, applied INTEGER NOT NULL)")
    done = {r[0] for r in db.execute("SELECT version FROM schema_migrations")}
    applied = []
    for path in sorted((ROOT / "migrations").glob("*.sql")):
        version = path.stem
        if version in done:
            continue
        script = path.read_text(encoding="utf-8")
        db.executescript("BEGIN;\n" + script + f"\nINSERT INTO schema_migrations VALUES ('{version}', unixepoch());\nCOMMIT;")
        applied.append(version)
    return applied


def initialize():
    with connect() as db:
        db.execute("PRAGMA journal_mode=WAL")
    db = connect()
    try:
        applied = migrate(db)
    finally:
        db.close()
    if applied:
        security.log("migrations_applied", versions=applied)
    if ENV == "production" and not os.environ.get("VOOK_PUBLIC_URL"):
        security.log("warning", message="Defina VOOK_PUBLIC_URL (links de e-mail, WhatsApp e compartilhamento usam este endereço).")
    with connect() as db:
        db.executemany("INSERT OR IGNORE INTO catalog VALUES (?,?)", [
            ("segment", x) for x in ("Padaria", "Restaurante", "Supermercado", "Indústria de alimentos", "Hotel", "Lanchonete",
                                     "Bar", "Confeitaria", "Buffet e eventos", "Comércio varejista", "Construção civil", "Saúde",
                                     "Educação", "Logística", "Serviços gerais", "Tecnologia", "Beleza e estética", "Outros")
        ] + [("role", x) for x in ("Padeiro", "Confeiteiro", "Salgadeiro", "Atendente", "Auxiliar de cozinha", "Operador de caixa")])
        professions.init(db)
        db.executemany("INSERT OR IGNORE INTO plans VALUES (?,?,?,?)", [
            (1, "Gratuito", 0, "Cadastro empresarial e acesso básico"), (2, "Vaga avulsa", 99, "Uma publicação e gestão de candidaturas"),
            (3, "Empresarial", 249, "Até cinco vagas mensais e banco de talentos"), (4, "Redes", 699, "Gestão centralizada de unidades")])
        if MODE == "rh":
            for key, value in RH_DEFAULTS.items():
                db.execute("INSERT OR IGNORE INTO setting(key,value,updated) VALUES (?,?,unixepoch())", (key, value))
        commerce.seed(db)
        messaging.seed(db)
        rh.seed(db)
        if DEMO and not db.execute("SELECT 1 FROM users").fetchone():
            seed_demo(db)
        if ENV == "production":
            # Contas fictícias nunca ficam ativas em produção.
            db.execute("UPDATE users SET active=0 WHERE email LIKE '%@vook.test'")
            db.execute("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE active=0)")
        admin_email, admin_password = os.getenv("VOOK_ADMIN_EMAIL"), os.getenv("VOOK_ADMIN_PASSWORD")
        if admin_email and admin_password and not DEMO:
            if len(admin_password) < 12:
                raise ValueError("A senha inicial do administrador precisa ter 12 caracteres.")
            db.execute("INSERT OR IGNORE INTO users(email,password,role,name,email_verified) VALUES (?,?, 'admin','Administração',1)",
                       (admin_email.lower(), encode(admin_password)))


def seed_demo(db):
    for role, name in [("worker", "Ana Ribeiro"), ("company", "Padaria Horizonte"), ("admin", "Administração")]:
        db.execute("INSERT INTO users(email,password,role,name,email_verified,terms_version) VALUES (?,?,?,?,1,?)",
                   (f"{role}@vook.test", encode("Vook-demo-2026"), role, name, TERMS_VERSION))
    db.execute("INSERT INTO profiles VALUES (1,'Brasília','Padeiro, Confeiteiro','Fermentação, Pão francês','4 anos em produção de padaria',2600,?,1,'CLT')", (AVAILABILITY[0],))
    db.execute("INSERT INTO companies(user_id,city,segment,cnpj,description,verified) VALUES (2,'Brasília','Padaria','', 'Empresa fictícia de demonstração',0)")
    db.executemany("INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent) VALUES (2,?,?,?,?,?,?,?,?,?)", [
        ("Padeiro", "Brasília", "Fermentação, Pão francês", 3000, "05h às 13h20", "CLT", "Produção de pães artesanais e pão francês.", "Vale-transporte, alimentação", 0),
        ("Confeiteiro", "Brasília", "Bolos, Confeitaria", 2900, "07h às 15h20", "CLT", "Produção e finalização de bolos da vitrine.", "Vale-transporte", 0),
        ("Auxiliar de cozinha", "Brasília", "Organização, Higiene", 180, "14h às 20h", "Extra", "Apoio à produção por 6 horas.", "Alimentação", 1)])
    db.execute("INSERT INTO gig_profile VALUES (1,1,1,1,1,'Plano Piloto',20,35,170,250,'','', 'Manhã e tarde')")
    now = int(time.time())
    variants = [
        ("freelance", "Padeiro", 190, gigs.KINDS["freelance"][0], "Apoio pontual no setor de produção.", "day", 7200),
        ("service", "Confeiteiro", 450, "Autônomo", "Produzir bolos para um evento conforme o pedido.", "project", 18000)]
    for mode, title, price, contract, description, unit, offset in variants:
        jid = db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent)
         VALUES (2,?,'Brasília','',?,'Consulte a agenda',?,?,'',1)""", (title, price, contract, description)).lastrowid
        db.execute("INSERT INTO demand VALUES (?,?,?,?,?,?,?,?,NULL)",
                   (jid, mode, now + offset, now + offset + 7200, "Plano Piloto", "Condições fictícias. Combine os detalhes no chat.", unit, now))
    if MODE == "rh":
        rh.seed_demo(db)


class Invalid(Exception):
    def __init__(self, message, status=400, extra=None):
        super().__init__(message)
        self.status = status
        self.extra = extra or {}


def require(condition, message="Acesso indisponível.", status=403):
    if not condition:
        raise Invalid(message, status)


CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def field(data, key, limit=160, required=True):
    value = data.get(key, "")
    require(isinstance(value, str), "Campo inválido.", 400)
    value = CONTROL.sub("", value).strip()
    require(len(value) <= limit and (value or not required), f"Confira o campo {key}.", 400)
    return value


def number(data, key, low=0, high=1000000):
    try:
        value = int(data.get(key))
    except (TypeError, ValueError):
        raise Invalid(f"Confira o campo {key}.")
    require(low <= value <= high, f"Confira o campo {key}.", 400)
    return value


items = gigs.items


def match(job, worker):
    skills = items(job["skills"])
    tests = [
        ("Função", 35, int(bool(items(job["title"]) & items(worker["roles"])))),
        ("Competências", 25, len(skills & items(worker["skills"])) / len(skills) if skills else 1),
        ("Cidade", 15, int(bool(items(job["city"]) & items(worker["city"])))),
        ("Remuneração", 10, int(worker["salary"] > 0 and job["salary"] >= worker["salary"])),
        ("Tipo de contratação", 10, int(job["contract"] == worker["contract"])),
        ("Disponibilidade", 5, int(worker["availability"] in AVAILABILITY[:2] or (job["urgent"] and worker["availability"] == AVAILABILITY[2]))),
    ]
    return {"score": round(sum(weight * fit for _, weight, fit in tests)), "criteria": [{"name": name, "points": round(weight * fit), "weight": weight} for name, weight, fit in tests]}


def rows(db, sql, args=()):
    return [dict(row) for row in db.execute(sql, args)]


def reviews(db, user_id, private=False, gigs_only=False, mode=None):
    scope = "AND EXISTS (SELECT 1 FROM demand g WHERE g.job_id=p.job_id" if gigs_only or mode else ""
    params = (user_id,)
    if mode:
        scope += " AND g.mode=?"
        params += (mode,)
    if scope:
        scope += ")"
    published = rows(db, f"""SELECT r.id,r.stars,r.praise FROM reviews r JOIN processes p ON p.id=r.process_id
        WHERE r.recipient=? {scope} AND {PUBLIC} ORDER BY r.id DESC""", params)
    independent = db.execute(f"""SELECT count(DISTINCT r.author) FROM reviews r JOIN processes p ON p.id=r.process_id
        WHERE r.recipient=? {scope} AND {PUBLIC}""", params).fetchone()[0]
    result = {"count": len(published), "average": round(sum(r['stars'] for r in published) / len(published), 1) if independent >= 3 else None,
              "praise": sorted({tag for r in published for tag in r["praise"].split(",") if tag}) if private or independent >= 3 else []}
    if private:
        result["received"] = published
    return result


def process(db, user, data):
    record = db.execute("SELECT p.*, j.company_id FROM processes p JOIN jobs j ON j.id=p.job_id WHERE p.id=?", (number(data, "process", 1),)).fetchone()
    require(record and user["id"] in (record["worker_id"], record["company_id"]))
    return record


def blocked(db, a, b):
    return bool(db.execute("SELECT 1 FROM block WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)", (a, b, b, a)).fetchone())


def notify(db, uid, text, job=None, kind="geral"):
    gigs.notify(db, uid, text, job, kind)


def email_hook(db, uid, text, kind):
    """Radar por e-mail: somente eventos relevantes e conforme as preferências do usuário."""
    if kind not in EMAIL_KINDS:
        return
    user = db.execute("SELECT email,active FROM users WHERE id=?", (uid,)).fetchone()
    pref = db.execute("SELECT * FROM notify_pref WHERE user_id=?", (uid,)).fetchone()
    if not user or not user["active"] or user["email"].endswith("@vook.test") or (pref and (not pref["email"] or kind in pref["muted"].split(","))):
        return
    security.queue_mail(db, user["email"], "Vook Radar · " + text[:80],
                        f"{text}\n\nAcesse: {security.public_url()}/app\n\nPara ajustar seus avisos, abra Vook Radar > Preferências.\nVook — Sua história abre portas.", kind)


gigs.HOOK = email_hook


# ---------------------------------------------------------------- leitura do estado
def state(db, user):
    base = {"demo": DEMO, "env": ENV, "pilot": PILOT, "version": VERSION, "user": user,
            "mail": security.mail_provider(), "require_verified": require_verified()}
    base["public"] = public_info(db)
    feat = base["public"]["features"]
    if not user:
        return base
    uid, role = user["id"], user["role"]
    if role == "admin" and security.admin_mfa_required() and not user.get("mfa"):
        base["mfa_pending"] = True
        return base
    base.update(catalog=rows(db, "SELECT * FROM catalog ORDER BY label"), plans=rows(db, "SELECT * FROM plans ORDER BY id"), stages={**STAGES, **gigs.STAGES}, availability=AVAILABILITY, contracts=CONTRACTS)
    base["profession_aliases"] = rows(db, "SELECT * FROM profession_alias ORDER BY alias")
    base["profession_meta"] = rows(db, "SELECT * FROM profession_meta ORDER BY category,label")
    pref = db.execute("SELECT * FROM notify_pref WHERE user_id=?", (uid,)).fetchone()
    base["notify_pref"] = dict(pref) if pref else {"email": 1, "whatsapp": 0, "push": 0, "muted": ""}
    base["email_kinds"] = EMAIL_KINDS
    if role == "admin":
        base["profession_suggestions"] = rows(db, "SELECT * FROM profession_suggestion ORDER BY id DESC")
        base["profession_history"] = rows(db, "SELECT * FROM profession_history ORDER BY id DESC LIMIT 100")
        base["cbo_count"] = db.execute("SELECT count(*) FROM cbo_reference").fetchone()[0]
        base.update(metrics={label: db.execute(query).fetchone()[0] for label, query in {
            "Profissionais": "SELECT count(*) FROM profiles", "Empresas": "SELECT count(*) FROM companies",
            "Vagas abertas": "SELECT count(*) FROM jobs WHERE open=1", "Contratações": "SELECT count(*) FROM processes WHERE stage IN ('hired','completed')",
            "Avaliações": "SELECT count(*) FROM reviews", "Contestações pendentes": "SELECT count(*) FROM disputes WHERE status='pending'",
            "Pré-cadastros": "SELECT count(*) FROM lead", "Reposições em análise": "SELECT count(*) FROM guarantee WHERE status='requested'",
            "Cobranças pendentes": "SELECT count(*) FROM charge WHERE status='pending'"}.items()},
            companies=rows(db, """SELECT c.*,u.name,u.email,u.active,(SELECT count(*) FROM jobs j WHERE j.company_id=c.user_id) AS jobs
                FROM companies c JOIN users u ON u.id=c.user_id ORDER BY u.name"""),
            disputes=rows(db, "SELECT d.*,r.stars,r.praise FROM disputes d JOIN reviews r ON r.id=d.review_id ORDER BY r.id DESC"),
            accounts=rows(db, "SELECT id,name,email,role,active,email_verified,totp_enabled,created FROM users ORDER BY id DESC LIMIT 300"),
            outbox=rows(db, "SELECT id,recipient,subject,kind,status,error,created,sent FROM outbox ORDER BY id DESC LIMIT 100"),
            templates=messaging.templates(db), mfa_enabled=bool(db.execute("SELECT totp_enabled FROM users WHERE id=?", (uid,)).fetchone()[0]),
            settings_rh={k: commerce.setting(db, k) for k in ("rh_auto_parse", "rh_auto_dedupe", "rh_auto_suggest", "rh_retention_months", "rh_bank_retention_months", "company_legal_name", "company_trade_name", "company_address", "support_email", "privacy_email", "support_whatsapp", "company_cnpj")},
            rh_enums={"availability": rh.AVAIL, "status": rh.STATUS, "stages": rh.STAGES, "kinds": rh.KINDS})
        if feat["finance"]:
            base["finance"] = commerce.admin_view(db)
        if feat["founders"]:
            base["leads"] = growth.leads(db)
        if feat["marketplace"]:
            gigs.extend(db, base, user, PUBLIC, rows, items, reviews)
        return base
    if not feat["marketplace"]:  # modo RH: perfis não administrativos enxergam só o que lhes cabe (ver rh_api)
        base.update(profile=None, reputation={"count": 0, "average": None, "praise": [], "received": []}, jobs=[], processes=[], praise=[], blocked=[])
        return base
    company = role == "company"
    profile = db.execute("SELECT * FROM " + ("companies" if company else "profiles") + " WHERE user_id=?", (uid,)).fetchone()
    base["profile"] = dict(profile) if profile else None
    base["reputation"] = reviews(db, uid, True)
    blocks = {r[0] for r in db.execute("SELECT blocked FROM block WHERE blocker=? UNION SELECT blocker FROM block WHERE blocked=?", (uid, uid))}
    base["blocked"] = [r[0] for r in db.execute("SELECT blocked FROM block WHERE blocker=?", (uid,))]
    base["jobs"] = [j for j in rows(db, "SELECT j.*,u.name AS company,c.verified FROM jobs j JOIN companies c ON c.user_id=j.company_id JOIN users u ON u.id=c.user_id WHERE " + ("j.company_id=?" if company else "j.open=1 AND u.active=1") + " ORDER BY j.id DESC", (uid,) if company else ())
                    if company or j["company_id"] not in blocks]
    for job in base["jobs"]:
        if not company:
            job["match"] = match(job, profile) if profile else None
            job["reputation"] = reviews(db, job["company_id"])
    if company:
        talent = rows(db, """SELECT p.*,u.name,EXISTS(SELECT 1 FROM favorites f WHERE f.company=? AND f.worker=p.user_id) AS favorite
            FROM profiles p JOIN users u ON p.user_id=u.id WHERE u.active=1 AND p.visible=1 AND p.availability NOT IN (?,?)""", (uid, *AVAILABILITY[-2:])) if profile else []
        base["talent"] = [w for w in talent if w["user_id"] not in blocks]
        for worker in base["talent"]:
            worker["matches"] = {job["id"]: match(job, worker) for job in base["jobs"] if job["open"]}
            worker["reputation"] = reviews(db, worker["user_id"])
        base["commerce"] = commerce.company_view(db, uid)
    else:
        share = db.execute("SELECT token FROM passports WHERE user_id=?", (uid,)).fetchone()
        base["passport"] = share["token"] if share else None
    base["processes"] = rows(db, """SELECT p.*,j.title,j.company_id,j.replacement_of,c.name AS company,u.name AS worker,
        EXISTS(SELECT 1 FROM reviews WHERE process_id=p.id AND author=?) AS reviewed
        FROM processes p JOIN jobs j ON j.id=p.job_id JOIN users c ON c.id=j.company_id JOIN users u ON u.id=p.worker_id
        WHERE """ + ("j.company_id=?" if company else "p.worker_id=?") + " ORDER BY p.id DESC", (uid, uid))
    for item in base["processes"]:
        item["messages"] = rows(db, "SELECT author,body,created FROM messages WHERE process_id=? ORDER BY id", (item["id"],))
        if company:
            # Informações de cobrança e garantia ficam somente com a empresa (nunca com o trabalhador).
            billing = db.execute("SELECT status,unit_cents,quantity,reason,charge_id FROM billable WHERE process_id=?", (item["id"],)).fetchone()
            item["billing"] = dict(billing) if billing else None
        else:
            item.pop("replacement_of", None)
    base["praise"] = PRAISE["worker" if company else "company"]
    gigs.extend(db, base, user, PUBLIC, rows, items, reviews)
    return base


def require_verified():
    flag = os.environ.get("VOOK_REQUIRE_VERIFIED")
    return flag == "1" if flag in ("0", "1") else security.mail_configured()


# ---------------------------------------------------------------- ações
def employment_transition(db, user, data, entry):
    uid, role = user["id"], user["role"]
    pid, stage = entry["id"], entry["stage"]
    require(not gigs.details(db, entry["job_id"]), "Use o fluxo da demanda.")
    dest = field(data, "stage")
    permitted = {("invited", "worker"): ("accepted", "closed"), ("applied", "company"): ("accepted", "closed"),
                 ("accepted", "company"): ("interview", "closed"), ("interview", "company"): ("offer", "closed"),
                 ("offer", "worker"): ("agreed", "closed"), ("agreed", "company"): ("hired", "closed"), ("hired", "company"): ("completed",)}
    require(dest in permitted.get((stage, role), ()), "Etapa indisponível para este perfil.")
    interview = entry["interview"]
    job = db.execute("SELECT * FROM jobs WHERE id=?", (entry["job_id"],)).fetchone()
    if dest == "interview":
        interview = field(data, "interview", 32)
        try:
            appointment = datetime.fromisoformat(interview)
            require(appointment > datetime.now(), "Escolha um horário futuro.", 400)
        except (TypeError, ValueError):
            raise Invalid("Informe data e horário válidos.")
    if dest == "hired":
        if not commerce.terms_accepted(db, uid):
            require(data.get("accept_commercial") is True,
                    "Para confirmar a contratação, aceite as condições comerciais do Vook Contrata.", 409)
            commerce.accept_terms(db, uid)
        start = field(data, "start_date", 10, False) or date.today().isoformat()
        try:
            date.fromisoformat(start)
        except ValueError:
            raise Invalid("Data de início inválida.")
        db.execute("UPDATE processes SET start_date=? WHERE id=?", (start, pid))
        commerce.on_hire(db, pid, job, uid)
    deadline = int(time.time()) + 14 * 86400 if dest == "completed" else None
    db.execute("UPDATE processes SET stage=?,interview=?,review_deadline=? WHERE id=?", (dest, interview, deadline, pid))
    if dest == "completed" and not entry["started_at"]:
        db.execute("UPDATE processes SET started_at=unixepoch() WHERE id=?", (pid,))
        commerce.on_start(db, pid)
    labels = {"accepted": ("Seleção iniciada", "candidatura"), "interview": ("Entrevista agendada", "entrevista"),
              "offer": ("Proposta recebida", "proposta"), "agreed": ("Proposta aceita", "proposta"),
              "hired": ("Contratação confirmada", "contratacao"), "completed": ("Experiência concluída. Avalie", "contratacao"),
              "closed": ("Processo encerrado", "candidatura")}
    text, kind = labels[dest]
    notify(db, entry["worker_id"] if role == "company" else entry["company_id"], f"{text}: {job['title']}", job["id"], kind)


def mutate(db, user, action, data):
    uid, role = user["id"], user["role"]
    company = role == "company"
    if require_verified() and action in ("job", "g_job", "apply", "invite", "c_buy") and not user.get("email_verified"):
        raise Invalid("Confirme seu e-mail para continuar. Reenvie o link em Conta.", 403)
    if role == "admin" and security.admin_mfa_required() and not user.get("mfa") and action not in MFA_FREE:
        raise Invalid("Ative a verificação em duas etapas para usar a administração.", 403)
    need = gate(action)
    if need and not features(db)[need]:
        raise Invalid("Módulo reservado: não está ativo nesta instalação.", 404)
    professions.apply(db, data, action)
    result = None
    if action == "rh_client_user":
        require(role == "admin", "Acesso indisponível.", 403)
        target_client = number(data, "client", 1)
        require(db.execute("SELECT 1 FROM rh_client WHERE id=?", (target_client,)).fetchone(), "Cliente inexistente.", 404)
        email = field(data, "email", 254).lower()
        require(email.count("@") == 1 and "." in email.split("@")[1], "E-mail inválido.", 400)
        existing = db.execute("SELECT id,role FROM users WHERE email=?", (email,)).fetchone()
        require(not existing or existing["role"] == "company", "Este e-mail pertence a outro tipo de conta.", 409)
        new_id = existing["id"] if existing else db.execute("INSERT INTO users(email,password,role,name,email_verified,terms_version) VALUES (?,?,'company',?,1,?)",
                                                              (email, encode(secrets.token_urlsafe(24)), field(data, "name", 120), TERMS_VERSION)).lastrowid
        db.execute("INSERT OR IGNORE INTO rh_client_access(user_id,client_id) VALUES (?,?)", (new_id, target_client))
        result = {"link": f"{security.public_url()}/app?redefinir={security.issue_token(db, new_id, 'reset', 24 * 3600)}"}
    elif action.startswith("rh_"):
        outcome = rh_api.mutate(db, user, action, data, field, number, require)
        require(outcome, "Operação indisponível.", 404)
        result = outcome if isinstance(outcome, dict) else None
    elif action == "profession_admin":
        require(role == "admin")
        professions.admin(db, data, field, require, uid)
    elif action == "profession_suggest":
        require(role in ("worker", "company"))
        professions.normalize(db, field(data, "label", 80), "sugestão")
    elif action == "cbo_import":
        require(role == "admin")
        result = professions.import_cbo(db, field(data, "csv", 3_000_000), uid)
    elif action.startswith("g_"):
        require(gigs.mutate(db, user, action, data, field, number, require, process), "Operação indisponível.", 404)
    elif action.startswith("c_"):
        outcome = commerce.mutate(db, user, action, data, field, number, require, notify)
        require(outcome, "Operação indisponível.", 404)
        result = outcome if isinstance(outcome, dict) else None
    elif action.startswith("w_"):
        require(messaging.mutate(db, user, action, data, field, number, require), "Operação indisponível.", 404)
    elif action.startswith("l_"):
        outcome = growth.mutate(db, user, action, data, field, number, require)
        require(outcome, "Operação indisponível.", 404)
        result = outcome if isinstance(outcome, dict) else None
    elif action == "profile":
        require(role in ("company", "worker"))
        city = field(data, "city")
        name = field(data, "name")
        if company:
            segment = field(data, "segment")
            require(db.execute("SELECT 1 FROM catalog WHERE kind='segment' AND label=?", (segment,)).fetchone(), "Segmento inválido.", 400)
            cnpj = "".join(ch for ch in field(data, "cnpj", 24, False) if ch.isdigit())
            require(not cnpj or len(cnpj) == 14, "CNPJ deve ter 14 dígitos.", 400)
            db.execute("""INSERT INTO companies(user_id,city,segment,cnpj,description) VALUES (?,?,?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET city=excluded.city,segment=excluded.segment,
                description=excluded.description,verified=CASE WHEN cnpj=excluded.cnpj THEN verified ELSE 0 END,cnpj=excluded.cnpj""",
                       (uid, city, segment, cnpj, field(data, "description", 1500, False)))
        else:
            availability, contract = field(data, "availability"), field(data, "contract")
            require(availability in AVAILABILITY and contract in CONTRACTS, "Disponibilidade ou contrato inválido.", 400)
            db.execute("""INSERT INTO profiles VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
                city=excluded.city,roles=excluded.roles,skills=excluded.skills,experience=excluded.experience,
                salary=excluded.salary,availability=excluded.availability,visible=excluded.visible,contract=excluded.contract""",
                       (uid, city, field(data, "roles", 500), field(data, "skills", 500, False), field(data, "experience", 1500, False),
                        number(data, "salary"), availability, int(data.get("visible") is True and availability != AVAILABILITY[1]), contract))
        db.execute("UPDATE users SET name=? WHERE id=?", (name, uid))
        if data.get("phone") is not None:
            phone = "".join(ch for ch in field(data, "phone", 30, False) if ch.isdigit())
            require(not phone or 10 <= len(phone) <= 13, "WhatsApp inválido. Use DDD + número.", 400)
            db.execute("UPDATE users SET phone=? WHERE id=?", (phone, uid))
    elif action == "job":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?", (uid,)).fetchone(), "Complete o cadastro da empresa.")
        contract = field(data, "contract")
        require(contract in CONTRACTS, "Tipo de contratação inválido.", 400)
        db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent)
            VALUES (?,?,?,?,?,?,?,?,?,?)""", (uid, field(data, "title"), field(data, "city"), field(data, "skills", 500, False),
                                               number(data, "salary", 1), field(data, "schedule"), contract, field(data, "description", 2500), field(data, "benefits", 500, False), int(data.get("urgent") is True)))
    elif action == "close_job":
        jid = number(data, "job", 1)
        require(company and db.execute("UPDATE jobs SET open=0 WHERE id=? AND company_id=? AND open=1", (jid, uid)).rowcount)
        if gigs.details(db, jid):
            for item in rows(db, "SELECT id,worker_id FROM processes WHERE job_id=? AND stage IN ('invited','interested','conditions')", (jid,)):
                db.execute("UPDATE processes SET stage='closed' WHERE id=?", (item["id"],))
                db.execute("UPDATE gig_process SET cancellation='Demanda encerrada pela empresa' WHERE process_id=?", (item["id"],))
                gigs.notify(db, item["worker_id"], "A empresa encerrou a demanda.", jid)
    elif action in ("invite", "apply"):
        job_id = number(data, "job", 1)
        job = db.execute("SELECT * FROM jobs WHERE id=? AND open=1", (job_id,)).fetchone()
        require(job, "Vaga indisponível.", 404)
        require((action == "invite" and company and job["company_id"] == uid) or (action == "apply" and role == "worker"))
        worker = number(data, "worker", 1) if company else uid
        profile = db.execute("SELECT * FROM profiles WHERE user_id=?", (worker,)).fetchone()
        require(profile and (not company or (profile["visible"] and profile["availability"] not in AVAILABILITY[-2:])), "Perfil indisponível. Confira o cadastro e a visibilidade.")
        require(not blocked(db, worker, job["company_id"]), "Contato indisponível entre estas contas.", 403)
        demand = gigs.details(db, job_id)
        if demand:
            require(gigs.eligible(db, worker, job, demand, strict=company), "Confira disponibilidade, local ou modalidade.", 409)
            gigs.start_process(db, job_id, worker, "invited" if company else "interested")
            gigs.notify(db, worker if company else job["company_id"],
                        ("Convite para: " if company else "Interesse recebido: ") + job["title"], job_id, "convite" if company else "candidatura")
        else:
            db.execute("INSERT INTO processes(job_id,worker_id,stage) VALUES (?,?,?)", (job_id, worker, "invited" if company else "applied"))
            notify(db, worker if company else job["company_id"], ("Convite para: " if company else "Nova candidatura: ") + job["title"],
                   job_id, "convite" if company else "candidatura")
    elif action in ("transition", "review", "message", "start", "cancel_hire", "report", "block"):
        entry = process(db, user, data)
        pid, stage = entry["id"], entry["stage"]
        partner = entry["worker_id"] if company else entry["company_id"]
        if action == "transition":
            employment_transition(db, user, data, entry)
        elif action == "start":
            require(not gigs.details(db, entry["job_id"]) and stage in ("hired", "completed") and not entry["started_at"],
                    "Início já confirmado ou indisponível.", 409)
            require((entry["start_date"] or "") <= date.today().isoformat(), "A confirmação fica disponível a partir da data de início.", 409)
            db.execute("UPDATE processes SET started_at=unixepoch() WHERE id=?", (pid,))
            commerce.on_start(db, pid)
            notify(db, partner, "Início do trabalho confirmado.", entry["job_id"], "contratacao")
        elif action == "cancel_hire":
            require(company and stage == "hired" and not entry["started_at"], "Somente contratações ainda não iniciadas podem ser canceladas.", 409)
            db.execute("UPDATE processes SET stage='closed' WHERE id=?", (pid,))
            commerce.cancel_event(db, pid, "Contratação cancelada antes do início: " + field(data, "reason", 300))
            notify(db, partner, "A contratação foi cancelada pela empresa antes do início.", entry["job_id"], "contratacao")
        elif action == "review":
            require(stage == "completed" and entry["review_deadline"] > time.time(), "A avaliação está indisponível.")
            praise = data.get("praise", [])
            allowed = PRAISE["worker" if company else "company"]
            require(isinstance(praise, list) and all(isinstance(tag, str) and tag in allowed for tag in praise), "Elogios inválidos.", 400)
            db.execute("INSERT INTO reviews(process_id,author,recipient,stars,praise) VALUES (?,?,?,?,?)",
                       (pid, uid, partner, number(data, "stars", 1, 5), ",".join(dict.fromkeys(praise))))
            notify(db, partner, "Você recebeu uma avaliação. Ela aparece quando as duas partes avaliarem ou após o prazo.", entry["job_id"], "avaliacao")
        elif action == "report":
            db.execute("INSERT INTO incident(process_id,author,category,body,created) VALUES (?,?,?,?,unixepoch())",
                       (pid, uid, "Denúncia", field(data, "body", 1500)))
        elif action == "block":
            if not db.execute("DELETE FROM block WHERE blocker=? AND blocked=?", (uid, partner)).rowcount:
                db.execute("INSERT INTO block VALUES (?,?,unixepoch())", (uid, partner))
        else:
            require(stage != "closed", "Processo encerrado.")
            require(not blocked(db, entry["worker_id"], entry["company_id"]), "Conversa bloqueada.", 403)
            db.execute("INSERT INTO messages(process_id,author,body,created) VALUES (?,?,?,unixepoch())", (pid, uid, field(data, "body", 1500)))
            notify(db, partner, "Nova mensagem sobre: " + db.execute("SELECT title FROM jobs WHERE id=?", (entry["job_id"],)).fetchone()[0], entry["job_id"], "mensagem")
    elif action == "favorite":
        worker = number(data, "worker", 1)
        require(company and db.execute("SELECT 1 FROM profiles WHERE user_id=? AND visible=1", (worker,)).fetchone())
        if not db.execute("DELETE FROM favorites WHERE company=? AND worker=?", (uid, worker)).rowcount:
            db.execute("INSERT INTO favorites VALUES (?,?)", (uid, worker))
    elif action == "passport":
        require(role == "worker" and db.execute("SELECT 1 FROM profiles WHERE user_id=?", (uid,)).fetchone())
        if not db.execute("DELETE FROM passports WHERE user_id=?", (uid,)).rowcount:
            db.execute("INSERT INTO passports VALUES (?,?)", (secrets.token_urlsafe(24), uid))
    elif action == "dispute":
        review = number(data, "review", 1)
        require(db.execute(f"""SELECT 1 FROM reviews r JOIN processes p ON p.id=r.process_id
            WHERE r.id=? AND r.recipient=? AND {PUBLIC}""", (review, uid)).fetchone())
        db.execute("INSERT INTO disputes(review_id,reason) VALUES (?,?)", (review, field(data, "reason", 1500)))
    elif action == "notify_pref":
        muted = data.get("muted", [])
        require(isinstance(muted, list) and all(m in EMAIL_KINDS for m in muted), "Preferência inválida.", 400)
        db.execute("""INSERT INTO notify_pref(user_id,email,muted) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET
            email=excluded.email,muted=excluded.muted""", (uid, int(data.get("email") is True), ",".join(muted)))
    elif action == "password":
        row = db.execute("SELECT password FROM users WHERE id=?", (uid,)).fetchone()
        require(verify(field(data, "current", 128), row[0]), "Senha atual incorreta.", 400)
        new = field(data, "new", 128)
        require(len(new) >= 12, "A nova senha precisa ter pelo menos 12 caracteres.", 400)
        db.execute("UPDATE users SET password=? WHERE id=?", (encode(new), uid))
        db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
    elif action == "verify_resend":
        require(not user.get("email_verified"), "E-mail já confirmado.", 409)
        send_verification(db, uid, user["email"])
    elif action == "mfa_setup":
        require(role == "admin")
        require(not db.execute("SELECT totp_enabled FROM users WHERE id=?", (uid,)).fetchone()[0], "A verificação em duas etapas já está ativa.", 409)
        secret = security.totp_secret()
        db.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, uid))
        result = {"secret": secret, "uri": security.totp_uri(secret, user["email"])}
    elif action == "mfa_enable":
        require(role == "admin")
        secret = db.execute("SELECT totp_secret FROM users WHERE id=?", (uid,)).fetchone()[0]
        require(secret and security.totp_verify(secret, field(data, "code", 10)), "Código inválido.", 400)
        db.execute("UPDATE users SET totp_enabled=1 WHERE id=?", (uid,))
        db.execute("UPDATE sessions SET mfa=1 WHERE token=?", (security.sha(user.get("_token", "")),))
    elif role == "admin" and action == "admin_user":
        target = db.execute("SELECT * FROM users WHERE id=?", (number(data, "user", 1),)).fetchone()
        require(target and target["id"] != uid, "Conta indisponível.", 404)
        op = field(data, "op")
        require(op in ("deactivate", "activate", "reset_link", "verify_email"), "Operação inválida.", 400)
        if op in ("deactivate", "activate"):
            db.execute("UPDATE users SET active=? WHERE id=?", (int(op == "activate"), target["id"]))
            db.execute("DELETE FROM sessions WHERE user_id=?", (target["id"],))
        elif op == "verify_email":
            db.execute("UPDATE users SET email_verified=1 WHERE id=?", (target["id"],))
        else:
            require(target["role"] != "admin", "Administradores redefinem a senha pelo próprio e-mail.", 403)
            token = security.issue_token(db, target["id"], "reset", 24 * 3600)
            result = {"link": f"{security.public_url()}/app?redefinir={token}"}
        data = {**data, "_detail": f"{op}:{target['id']}"}
    elif role == "admin" and action == "mail_test":
        require(security.mail_configured(), "Configure BREVO_API_KEY e VOOK_MAIL_FROM no servidor para enviar e-mails.", 409)
        security.queue_mail(db, user["email"], "Teste de e-mail da Vook",
                            "Se você recebeu esta mensagem, o envio de e-mails da Vook está funcionando.\n\nVook — Sua história abre portas.", "conta")
    elif role == "admin" and action == "resolve":
        review = number(data, "review", 1)
        decision = field(data, "decision")
        require(decision in ("maintained", "removed"), "Decisão inválida.", 400)
        require(db.execute("UPDATE disputes SET status=? WHERE review_id=? AND status='pending'", (decision, review)).rowcount)
        if decision == "removed":
            db.execute("UPDATE reviews SET status='removed' WHERE id=?", (review,))
    elif role == "admin" and action == "verify":
        require(db.execute("UPDATE companies SET verified=1-verified WHERE user_id=?", (number(data, "company", 1),)).rowcount)
    elif role == "admin" and action == "catalog":
        kind = field(data, "kind")
        require(kind in ("role", "segment", "skill"), "Categoria inválida.", 400)
        db.execute("INSERT INTO catalog VALUES (?,?)", (kind, field(data, "label")))
    elif role == "admin" and action == "plan":
        require(db.execute("UPDATE plans SET name=?,price=?,terms=? WHERE id=?", (field(data, "name"), number(data, "price"), field(data, "terms", 500), number(data, "plan", 1))).rowcount)
    else:
        raise Invalid("Operação indisponível.", 404)
    audit(db, uid, action, data.get("_detail", ""), user.get("_ip", ""))
    return result


def audit(db, uid, action, detail="", ip=""):
    db.execute("INSERT INTO audit(actor,action,created,detail,ip) VALUES (?,?,unixepoch(),?,?)", (uid, action, detail[:300], ip[:64]))


def send_verification(db, uid, email):
    token = security.issue_token(db, uid, "verify", 3 * 86400)
    security.queue_mail(db, email, "Confirme seu e-mail na Vook",
                        f"Olá! Confirme seu e-mail para ativar sua conta Vook:\n\n{security.public_url()}/api/verify?token={token}\n\n"
                        "O link vale por 3 dias. Se você não criou esta conta, ignore esta mensagem.\n\nVook — Sua história abre portas.", "verify")


def public_action(db, action, data, req):
    """Ações sem sessão: entrar, criar conta, recuperar senha e pré-cadastro."""
    ip = req.ip
    if action == "login":
        email = field(data, "email", 254).lower()
        password = field(data, "password", 128)
        if security.throttled(db, "login", email) or security.throttled(db, "login_ip", ip):
            raise Invalid("Muitas tentativas. Aguarde 15 minutos ou redefina a senha.", 429)
        row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        ok = verify(password, row["password"] if row else DUMMY_HASH) and row and row["active"]
        if not ok:
            security.record_attempt(db, "login", email)
            security.record_attempt(db, "login_ip", ip)
            db.commit()
            raise Invalid("E-mail ou senha inválidos.", 401)
        mfa = False
        if row["role"] == "admin" and row["totp_enabled"]:
            code = data.get("code")
            if not code:
                raise Invalid("Informe o código do aplicativo autenticador.", 401, {"mfa": True})
            if security.throttled(db, "mfa", email) or not security.totp_verify(row["totp_secret"], code):
                security.record_attempt(db, "mfa", email)
                db.commit()
                raise Invalid("Código de verificação inválido.", 401, {"mfa": True})
            mfa = True
        security.clear_attempts(db, "login", email)
        security.end_session(db, req.token)
        audit(db, row["id"], "login", "", ip)
        return security.new_session(db, row, ip, mfa), None
    if action == "register":
        if security.throttled(db, "register", ip):
            raise Invalid("Muitos cadastros a partir desta rede. Tente mais tarde.", 429)
        security.record_attempt(db, "register", ip)
        email = field(data, "email", 254).lower()
        password = field(data, "password", 128)
        role = field(data, "role")
        require(role == "worker" or features(db)["marketplace"], "Cadastro de empresas é feito pela equipe Capital Nutri.", 403)
        require(role in ("company", "worker") and len(password) >= 12 and email.count("@") == 1 and all(email.split("@")) and "." in email.split("@")[1],
                "Informe e-mail válido e senha com pelo menos 12 caracteres.", 400)
        require(data.get("accept") is True,
                "Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.", 400)
        require(not email.endswith("@vook.test") or ENV != "production", "E-mail indisponível.", 400)
        uid = db.execute("INSERT INTO users(email,password,role,name,terms_version,terms_at) VALUES (?,?,?,?,?,unixepoch())",
                         (email, encode(password), role, field(data, "name", 120), TERMS_VERSION)).lastrowid
        row = db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        send_verification(db, uid, email)
        growth.link_user(db, uid, email)
        gigs.notify(db, uid, "Bem-vindo(a) à Vook! " + ("Complete o cadastro da sua empresa e publique a primeira vaga, sem custo." if role == "company"
                    else "Monte seu Vook ID para aparecer nas buscas das empresas e receber oportunidades compatíveis. É sempre gratuito."), None, "geral")
        audit(db, uid, "register", role, ip)
        return security.new_session(db, row, ip), None
    if action == "logout":
        security.end_session(db, req.token)
        return "", None
    if action == "forgot":
        email = field(data, "email", 254).lower()
        if security.throttled(db, "forgot", ip) or security.throttled(db, "forgot", email):
            raise Invalid("Muitas solicitações. Aguarde uma hora.", 429)
        security.record_attempt(db, "forgot", ip)
        security.record_attempt(db, "forgot", email)
        row = db.execute("SELECT id FROM users WHERE email=? AND active=1", (email,)).fetchone()
        if row:
            token = security.issue_token(db, row["id"], "reset", 3600)
            security.queue_mail(db, email, "Redefinição de senha da Vook",
                                f"Recebemos um pedido para redefinir sua senha.\n\n{security.public_url()}/app?redefinir={token}\n\n"
                                "O link vale por 1 hora. Se não foi você, ignore esta mensagem; sua senha continua a mesma.", "reset")
        return None, {"message": "Se o e-mail estiver cadastrado, enviaremos um link de redefinição."}
    if action == "reset":
        if security.throttled(db, "reset", ip):
            raise Invalid("Muitas tentativas. Aguarde.", 429)
        security.record_attempt(db, "reset", ip)
        password = field(data, "password", 128)
        require(len(password) >= 12, "A senha precisa ter pelo menos 12 caracteres.", 400)
        uid = security.consume_token(db, field(data, "token", 100), "reset")
        if not uid:
            db.commit()
            raise Invalid("Link inválido ou expirado. Solicite outro.", 400)
        db.execute("UPDATE users SET password=?,email_verified=1 WHERE id=?", (encode(password), uid))
        db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        security.clear_attempts(db, "login", db.execute("SELECT email FROM users WHERE id=?", (uid,)).fetchone()[0])
        audit(db, uid, "reset", "", ip)
        return None, {"message": "Senha redefinida. Entre com a nova senha."}
    if action == "cv_submit":
        require(features(db)["rh"], "Recebimento de currículos indisponível.", 404)
        if security.throttled(db, "cv", ip):
            raise Invalid("Muitos envios a partir desta rede. Tente novamente mais tarde.", 429)
        security.record_attempt(db, "cv", ip)
        return None, rh.submit(db, data, field, number, require, "portal")
    if action == "lead":
        require(features(db)["founders"], "Pré-cadastro indisponível.", 404)
        require(not data.get("website"), "Dados inválidos.", 400)  # campo isca contra robôs
        if security.throttled(db, "lead", ip):
            raise Invalid("Muitos envios. Tente novamente mais tarde.", 429)
        security.record_attempt(db, "lead", ip)
        lead = growth.capture(db, data, field, number, require, field(data, "source", 200, False))
        return None, {"lead": lead}
    raise Invalid("Operação indisponível.", 404)


# ---------------------------------------------------------------- páginas jurídicas (Markdown simples)
def markdown(text):
    out, listing = [], False
    esc = lambda s: (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))
    inline = lambda s: re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", esc(s))
    for line in text.splitlines():
        if line.startswith("- "):
            if not listing:
                out.append("<ul>")
                listing = True
            out.append(f"<li>{inline(line[2:])}</li>")
            continue
        if listing:
            out.append("</ul>")
            listing = False
        if line.startswith("### "):
            out.append(f"<h3>{inline(line[4:])}</h3>")
        elif line.startswith("## "):
            out.append(f"<h2>{inline(line[3:])}</h2>")
        elif line.startswith("# "):
            out.append(f"<h1>{inline(line[2:])}</h1>")
        elif line.startswith("> "):
            out.append(f'<p class="notice">{inline(line[2:])}</p>')
        elif line.strip():
            out.append(f"<p>{inline(line)}</p>")
    if listing:
        out.append("</ul>")
    return "\n".join(out)


def legal_page(slug):
    path = ROOT / "docs" / "legal" / f"{slug}.md"
    if not re.fullmatch(r"[a-z-]{3,40}", slug) or not path.exists():
        return None
    with connect() as db:
        info = public_info(db)
        address = commerce.setting(db, "company_address")
        privacy = commerce.setting(db, "privacy_email") or info["support_email"]
    values = {"razao_social": info["legal_name"], "cnpj": info["cnpj"], "endereco": address, "email_privacidade": privacy}
    text = path.read_text(encoding="utf-8")
    text = re.sub(r"\{\{(\w+)\}\}", lambda m: values.get(m.group(1)) or "[a preencher]", text)
    body = markdown(text)
    only_rh = features_cached_rh()
    links = "".join(f'<a href="/legal/{p.stem}">{p.stem.replace("rh-", "").replace("-", " ").capitalize()}</a>' for p in sorted((ROOT / "docs" / "legal").glob("*.md"))
                    if p.stem.startswith("rh-") == only_rh or p.stem == "politica-de-privacidade" and not only_rh)
    identity = f'{info["trade_name"]}' + (f' · {info["legal_name"]}' if info["legal_name"] else "") + (f' · CNPJ {info["cnpj"]}' if info["cnpj"] else "")
    return f"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vook · Documentos</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/landing.css"></head>
<body class="legal"><header class="lp-top"><a class="lp-brand" href="/"><img src="/vook-logo.png" alt="Vook"></a><a class="lp-link" href="/app">Entrar</a></header>
<main class="legal-body">{body}<nav class="legal-nav">{links}</nav><p class="small">{markdown_escape(identity)}</p></main></body></html>""".encode()


def features_cached_rh():
    with connect() as db:
        feat = features(db)
    return feat["rh"] and not feat["marketplace"]


def markdown_escape(value):
    return value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


# ---------------------------------------------------------------- HTTP (independente de servidor)
class Request:
    def __init__(self, method, target, headers, body=b"", ip=""):
        parts = urlsplit(target)
        self.method = method
        self.path = parts.path
        self.query = {k: v[0] for k, v in parse_qs(parts.query).items()}
        self.headers = {k.lower(): v for k, v in headers.items()}
        self.body = body
        self.ip = ip
        jar = cookies.SimpleCookie()
        try:
            jar.load(self.headers.get("cookie", ""))
        except cookies.CookieError:
            pass
        self.token = jar["vook"].value if "vook" in jar else ""


def security_headers():
    headers = [("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"), ("X-Frame-Options", "DENY"),
               ("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()"),
               ("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; media-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'")]
    if security.production():
        headers.append(("Strict-Transport-Security", "max-age=31536000; includeSubDomains"))
    return headers


def json_response(value, status=200, session=None):
    body = json.dumps(value, ensure_ascii=False).encode()
    headers = [("Content-Type", "application/json; charset=utf-8"), ("Cache-Control", "no-store")]
    if session is not None:
        secure = "; Secure" if security.secure_cookie() else ""
        age = 7 * 86400 if session else 0
        headers.append(("Set-Cookie", f"vook={session}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{secure}"))
    return status, headers, body


def redirect(location):
    return 302, [("Location", location), ("Cache-Control", "no-store")], b""


STATIC_ALIASES = {"/": "landing.html", "/app": "app.html", "/app/": "app.html", "/marketplace": "landing.html", "/curriculo": "curriculo.html", "/curriculo/": "curriculo.html"}


def static(path, home="landing.html"):
    name = home if path == "/" else STATIC_ALIASES.get(path, path.lstrip("/"))
    target = (WEB / name).resolve()
    if WEB.resolve() not in target.parents or not target.is_file() or any(part.startswith(".") for part in target.relative_to(WEB.resolve()).parts):
        page = (WEB / "404.html").read_bytes() if (WEB / "404.html").exists() else b"Not found"
        return 404, [("Content-Type", "text/html; charset=utf-8")], page
    kind = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
    if target.suffix == ".webmanifest":
        kind = "application/manifest+json"
    cache = "no-cache" if target.suffix in (".html", ".js", ".css", ".webmanifest") else "public, max-age=86400"
    if kind.startswith("text/") or kind in ("application/javascript", "image/svg+xml", "application/manifest+json"):
        kind += "; charset=utf-8"
    return 200, [("Content-Type", kind), ("Cache-Control", cache)], target.read_bytes()


def same_origin(req):
    origin = req.headers.get("origin")
    if not origin:
        return True
    allowed = {req.headers.get("host", "")}
    allowed.add(urlsplit(security.public_url()).netloc)
    return urlsplit(origin).netloc in allowed


def handle(req):
    path = req.path
    if req.method in ("GET", "HEAD"):
        if path == "/healthz":
            with connect() as db:
                db.execute("SELECT 1").fetchone()
            return json_response({"status": "ok", "version": VERSION, "env": ENV})
        if path == "/api/state":
            with connect() as db:
                user = current_user(db, req)
                return json_response(state(db, user))
        if path == "/api/prices":
            with connect() as db:
                return json_response({"prices": commerce.public_prices(db), "pilot": PILOT, "public": public_info(db),
                                      "guarantee_days": commerce.setting(db, "guarantee_days"),
                                      "segments": [r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='segment' ORDER BY label")]})
        if path.startswith("/api/rh/"):
            with connect() as db:
                user = current_user(db, req)
                if not features(db)["rh"]:
                    return json_response({"error": "Módulo indisponível."}, 404)
                if user and user["role"] == "admin" and security.admin_mfa_required() and not user.get("mfa"):
                    return json_response({"error": "Acesso indisponível."}, 403)
                result = rh_api.read(db, user, path[len("/api/rh/"):].split("/"), req.query, public_info(db))
                if isinstance(result, tuple) and result and result[0] == "file":
                    f = result[1]
                    audit(db, user["id"], f"abriu_curriculo:{f['id']}", "", req.ip)
                    safe = re.sub(r"[^\w.\- ]", "", f["name"]) or "curriculo"
                    return 200, [("Content-Type", "application/octet-stream"), ("Cache-Control", "no-store"),
                                 ("Content-Disposition", f'attachment; filename="{safe}"')], f["payload"]
                if isinstance(result, tuple):
                    return json_response(result[0], result[1])
                return json_response(result)
        if path == "/api/founder":
            with connect() as db:
                user = current_user(db, req)
                if not user or user["role"] != "admin" or (security.admin_mfa_required() and not user.get("mfa")):
                    return json_response({"error": "Acesso indisponível."}, 403)
                return json_response(growth.founder(db, req.query))
        if path == "/api/verify":
            with connect() as db:
                uid = security.consume_token(db, req.query.get("token", ""), "verify")
                if uid:
                    db.execute("UPDATE users SET email_verified=1 WHERE id=?", (uid,))
            return redirect("/app?verificado=" + ("1" if uid else "0"))
        if path.startswith("/api/evidence/"):
            with connect() as db:
                user = current_user(db, req)
                doc = db.execute("SELECT * FROM evidence WHERE id=?", (path.rsplit("/", 1)[-1],)).fetchone()
                if not (doc and user and (user["role"] == "admin" or user["id"] == doc["owner"]) and len(doc["payload"])):
                    return json_response({"error": "Documento indisponível."}, 404)
                if user["role"] == "admin" and security.admin_mfa_required() and not user.get("mfa"):
                    return json_response({"error": "Documento indisponível."}, 404)
                audit(db, user["id"], f"abriu_evidencia:{doc['id']}", "", req.ip)
                suffix = {"application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg"}[doc["mime"]]
                return 200, [("Content-Type", "application/octet-stream"), ("Cache-Control", "no-store"),
                             ("Content-Disposition", f'attachment; filename="evidencia-{doc["id"]}.{suffix}"')], doc["payload"]
        if path.startswith("/api/passport/"):
            with connect() as db:
                row = db.execute("""SELECT u.id,u.name,p.city,p.roles,p.skills,p.experience FROM passports s JOIN profiles p
                    ON p.user_id=s.user_id JOIN users u ON u.id=s.user_id WHERE s.token=? AND u.active=1""", (path.rsplit("/", 1)[-1],)).fetchone()
                if not row:
                    return json_response({"error": "Passaporte indisponível."}, 404)
                data = dict(row)
                uid = data.pop("id")
                data["vook_id"] = f"VOOK-{uid:06d}"
                data["reputation"] = reviews(db, uid)
                data["badges"] = gigs.badge_names(db, uid, PUBLIC)
                return json_response(data)
        if path.startswith("/api/"):
            return json_response({"error": "Operação indisponível."}, 404)
        if path == "/" and "passaporte" in req.query:
            return redirect("/app?passaporte=" + req.query["passaporte"])
        if path.startswith("/legal/"):
            page = legal_page(path[len("/legal/"):])
            if page:
                return 200, [("Content-Type", "text/html; charset=utf-8"), ("Cache-Control", "no-cache")], page
        with connect() as db:
            feat = features(db)
        if path == "/curriculo" and not feat["rh"]:
            return static("/404")
        return static(path, "curriculo.html" if feat["rh"] and not feat["marketplace"] else "landing.html")
    if req.method != "POST":
        return 405, [("Allow", "GET, POST")], b""
    try:
        require(path.startswith("/api/"), "Operação indisponível.", 404)
        require(same_origin(req), "Origem não autorizada.", 403)
        require(req.headers.get("content-type", "").split(";")[0].strip() == "application/json", "Formato inválido.", 415)
        action = path.removeprefix("/api/")
        limit = {"g_scan": 1_500_000, "cbo_import": 3_200_000, "cv_submit": 7_600_000, "rh_cv_text": 60_000}.get(action, 18000)
        require(0 < len(req.body) <= limit, "Tamanho inválido.", 413)
        data = json.loads(req.body)
        require(isinstance(data, dict), "Dados inválidos.", 400)
        data.pop("_detail", None)
        with connect() as db:
            db.execute("BEGIN IMMEDIATE")
            session, extra = None, None
            if action in PUBLIC_ACTIONS:
                session, extra = public_action(db, action, data, req)
            else:
                user = current_user(db, req)
                require(user, "Entre para continuar.", 401)
                user["_token"], user["_ip"] = req.token, req.ip
                extra = mutate(db, user, action, data)
        if security.mail_configured():
            threading.Thread(target=security.flush_mail, args=(connect,), daemon=True).start()
        if action == "cv_submit":
            threading.Thread(target=rh.process_pending, args=(connect,), daemon=True).start()
        return json_response({"ok": True, **(extra or {})}, session=session)
    except Invalid as error:
        return json_response({"error": str(error), **error.extra}, error.status)
    except sqlite3.IntegrityError:
        return json_response({"error": "Já existe um registro para esta operação."}, 409)
    except (ValueError, UnicodeError):
        return json_response({"error": "Dados inválidos."}, 400)


def current_user(db, req):
    return security.session_user(db, req.token)


def respond(req):
    """Ponto único de entrada HTTP, com cabeçalhos de segurança, log estruturado e tratamento de erros."""
    started = time.time()
    try:
        status, headers, body = handle(req)
    except Exception as exc:  # noqa: BLE001
        security.log("error", path=req.path, error=repr(exc), trace=traceback.format_exc()[-2000:])
        capture_exception(exc)
        status, headers, body = json_response({"error": "Erro interno. A equipe Vook foi notificada."}, 500)
    headers = headers + security_headers()
    if req.path != "/healthz" and os.environ.get("VOOK_LOG_REQUESTS", "1") == "1":
        security.log("request", method=req.method, path=req.path, status=status, ms=round((time.time() - started) * 1000),
                     ip=hashlib.sha256(req.ip.encode()).hexdigest()[:12])
    return status, headers, b"" if req.method == "HEAD" else body


def capture_exception(exc):
    try:
        import sentry_sdk  # opcional: ativo apenas com SENTRY_DSN configurado
        sentry_sdk.capture_exception(exc)
    except Exception:  # noqa: BLE001
        pass


def init_monitoring():
    dsn = os.environ.get("SENTRY_DSN")
    if dsn:
        try:
            import sentry_sdk
            sentry_sdk.init(dsn=dsn, environment=ENV, release=VERSION, send_default_pii=False, traces_sample_rate=0.0)
        except ImportError:
            security.log("warning", message="SENTRY_DSN definido, mas sentry-sdk não está instalado.")


# ---------------------------------------------------------------- manutenção periódica
def maintenance():
    with connect() as db:
        commerce.expire(db)
        db.execute("DELETE FROM sessions WHERE expires<=unixepoch()")
        db.execute("DELETE FROM auth_token WHERE expires<=unixepoch()-86400")
        db.execute("DELETE FROM attempt WHERE created<unixepoch()-86400")
        # Retenção: documentos recusados têm o arquivo apagado após o prazo; o registro da decisão permanece.
        db.execute("UPDATE evidence SET payload=X'',purge_after=NULL WHERE purge_after IS NOT NULL AND purge_after<unixepoch()")
        db.execute("UPDATE outbox SET body='' WHERE kind IN ('verify','reset') AND created<unixepoch()-7*86400")
        rh.retention(db)
    rh.process_pending(connect)
    folder = os.environ.get("VOOK_BACKUP_DIR")
    if folder:
        backup.rotate(DB, folder, keep=int(os.environ.get("VOOK_BACKUP_KEEP", "14")), min_interval=int(os.environ.get("VOOK_BACKUP_HOURS", "24")) * 3600)


_background = threading.Event()


def start_background():
    if _background.is_set():
        return
    _background.set()

    def loop():
        while True:
            try:
                maintenance()
                security.flush_mail(connect)
            except Exception as exc:  # noqa: BLE001
                security.log("maintenance_error", error=repr(exc))
            time.sleep(int(os.environ.get("VOOK_MAINTENANCE_SECONDS", "600")))
    threading.Thread(target=loop, daemon=True, name="vook-maintenance").start()


# ---------------------------------------------------------------- servidor local (demonstração e desenvolvimento)
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        pass

    def _serve(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > 8_000_000:
            self.send_error(413)
            return
        body = self.rfile.read(length) if length else b""
        req = Request(self.command, self.path, dict(self.headers.items()), body, self.client_address[0])
        status, headers, payload = respond(req)
        self.send_response(status)
        for key, value in headers:
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(payload)

    do_GET = do_POST = do_HEAD = _serve


if __name__ == "__main__":
    if ENV == "production":
        print("Em produção use: gunicorn -c gunicorn.conf.py wsgi:application", flush=True)
    initialize()
    init_monitoring()
    start_background()
    host = os.environ.get("VOOK_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    print(f"Vook em http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), Handler).serve_forever()
