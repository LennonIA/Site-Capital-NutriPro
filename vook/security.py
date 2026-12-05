"""Ambientes, sessões, tokens de e-mail, MFA (TOTP), limite de tentativas e envio de e-mail."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import smtplib
import struct
import threading
import time
import urllib.error
from email.message import EmailMessage

ENVIRONMENTS = ("development", "demo", "staging", "production")


def environment():
    env = os.environ.get("VOOK_ENV") or ("demo" if os.environ.get("VOOK_DEMO") == "1" else "development")
    if env not in ENVIRONMENTS:
        raise SystemExit(f"VOOK_ENV inválido: {env}. Use {', '.join(ENVIRONMENTS)}.")
    if env == "production" and os.environ.get("VOOK_DEMO") == "1":
        raise SystemExit("VOOK_DEMO=1 é proibido em produção: contas fictícias e senhas de demonstração ficam desativadas.")
    return env


def production():
    return environment() == "production"


def public_url():
    return os.environ.get("VOOK_PUBLIC_URL", "http://127.0.0.1:" + os.environ.get("PORT", "8000")).rstrip("/")


def secure_cookie():
    return production() or os.environ.get("VOOK_SECURE_COOKIE") == "1"


def admin_mfa_required():
    return production() or os.environ.get("VOOK_ADMIN_MFA") == "1"


def sha(value):
    return hashlib.sha256(value.encode()).hexdigest()


# ---------------------------------------------------------------- sessões
SESSION_TTL = {"worker": 7 * 86400, "company": 7 * 86400, "admin": 12 * 3600}


def new_session(db, user, ip, mfa=False):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=unixepoch()")
    db.execute("INSERT INTO sessions(token,user_id,expires,mfa,created,ip) VALUES (?,?,unixepoch()+?,?,unixepoch(),?)",
               (sha(token), user["id"], SESSION_TTL[user["role"]], int(mfa), ip[:64]))
    return token


def session_user(db, token):
    if not token:
        return None
    row = db.execute("""SELECT u.id,u.name,u.role,u.email,u.phone,u.email_verified,u.totp_enabled,s.mfa
        FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token=? AND s.expires>unixepoch() AND u.active=1""", (sha(token),)).fetchone()
    return dict(row) if row else None


def end_session(db, token):
    db.execute("DELETE FROM sessions WHERE token=?", (sha(token or ""),))


# ---------------------------------------------------------------- tokens de e-mail
def issue_token(db, user_id, kind, ttl):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM auth_token WHERE user_id=? AND kind=? AND used IS NULL", (user_id, kind))
    db.execute("INSERT INTO auth_token VALUES (?,?,?,unixepoch()+?,NULL)", (sha(token), user_id, kind, ttl))
    return token


def consume_token(db, token, kind):
    row = db.execute("SELECT * FROM auth_token WHERE hash=? AND kind=? AND used IS NULL AND expires>unixepoch()",
                     (sha(token or ""), kind)).fetchone()
    if not row:
        return None
    db.execute("UPDATE auth_token SET used=unixepoch() WHERE hash=?", (row["hash"],))
    return row["user_id"]


# ---------------------------------------------------------------- limite de tentativas
LIMITS = {  # escopo: (tentativas, janela em segundos)
    "login": (5, 900), "login_ip": (30, 900), "register": (10, 3600), "forgot": (5, 3600),
    "lead": (10, 3600), "reset": (10, 3600), "mfa": (6, 900), "cv": (40, 3600), "claim": (8, 3600),
}


def throttled(db, scope, key):
    limit, window = LIMITS[scope]
    count = db.execute("SELECT count(*) FROM attempt WHERE scope=? AND key=? AND created>unixepoch()-?",
                       (scope, key, window)).fetchone()[0]
    return count >= limit


def record_attempt(db, scope, key):
    db.execute("DELETE FROM attempt WHERE created<unixepoch()-86400")
    db.execute("INSERT INTO attempt(scope,key,created) VALUES (?,?,unixepoch())", (scope, key))


def clear_attempts(db, scope, key):
    db.execute("DELETE FROM attempt WHERE scope=? AND key=?", (scope, key))


# ---------------------------------------------------------------- TOTP (RFC 6238) para administradores
def totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_code(secret, at=None, step=30, digits=6):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
    counter = int((at if at is not None else time.time()) // step)
    mac = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = mac[-1] & 15
    value = (struct.unpack(">I", mac[offset:offset + 4])[0] & 0x7FFFFFFF) % 10 ** digits
    return str(value).zfill(digits)


def totp_verify(secret, code, at=None):
    code = "".join(ch for ch in str(code or "") if ch.isdigit())
    if not secret or len(code) != 6:
        return False
    now = at if at is not None else time.time()
    return any(hmac.compare_digest(totp_code(secret, now + drift * 30), code) for drift in (-1, 0, 1))


def totp_uri(secret, email):
    return f"otpauth://totp/Vook:{email}?secret={secret}&issuer=Vook&digits=6&period=30"


# ---------------------------------------------------------------- e-mail transacional
def mail_provider():
    """Brevo por API HTTPS (recomendado: funciona em hospedagens que bloqueiam SMTP) ou SMTP genérico."""
    if not os.environ.get("VOOK_MAIL_FROM"):
        return None
    if os.environ.get("BREVO_API_KEY"):
        return "brevo"
    if os.environ.get("VOOK_SMTP_HOST"):
        return "smtp"
    return None


def mail_configured():
    return mail_provider() is not None


def sender():
    """'Vook <contato@dominio.com.br>' -> ('Vook', 'contato@dominio.com.br')."""
    raw = os.environ.get("VOOK_MAIL_FROM", "").strip()
    if "<" in raw and raw.endswith(">"):
        name, address = raw[:-1].split("<", 1)
        return (name.strip().strip('"') or "Vook"), address.strip()
    return "Vook", raw


def _send_brevo(recipient, subject, body):
    import urllib.request
    name, address = sender()
    payload = json.dumps({"sender": {"name": name, "email": address}, "to": [{"email": recipient}],
                          "subject": subject, "textContent": body}).encode()
    request = urllib.request.Request(os.environ.get("BREVO_API_URL", "https://api.brevo.com/v3/smtp/email"), data=payload, method="POST",
                                     headers={"api-key": os.environ["BREVO_API_KEY"], "content-type": "application/json",
                                              "accept": "application/json", "user-agent": "vook"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            if response.status not in (200, 201, 202):
                raise RuntimeError(f"Brevo respondeu {response.status}")
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:200]
        raise RuntimeError(f"Brevo {error.code}: {detail}") from None


def _send_smtp(recipient, subject, body):
    message = EmailMessage()
    message["From"] = os.environ["VOOK_MAIL_FROM"]
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    port = int(os.environ.get("VOOK_SMTP_PORT", "587"))
    with smtplib.SMTP(os.environ["VOOK_SMTP_HOST"], port, timeout=15) as smtp:
        if port != 25:
            smtp.starttls()
        if os.environ.get("VOOK_SMTP_USER"):
            smtp.login(os.environ["VOOK_SMTP_USER"], os.environ.get("VOOK_SMTP_PASSWORD", ""))
        smtp.send_message(message)


def queue_mail(db, recipient, subject, body, kind):
    db.execute("INSERT INTO outbox(recipient,subject,body,kind,created) VALUES (?,?,?,?,unixepoch())",
               (recipient, subject, body, kind))
    if not mail_configured() and not production() and os.environ.get("VOOK_LOG_REQUESTS", "1") == "1":
        # Ambientes locais: o link aparece no log do servidor para permitir testes sem provedor.
        log("mail_preview", to=recipient, subject=subject, body=body)


_mail_lock = threading.Lock()
SENSITIVE = ("verify", "reset")


def flush_mail(connect):
    """Envia e-mails pendentes. Executa fora da requisição; falhas não afetam o aplicativo."""
    provider = mail_provider()
    if not provider or not _mail_lock.acquire(blocking=False):
        return
    try:
        with connect() as db:
            pending = db.execute("SELECT * FROM outbox WHERE status='queued' AND tries<5 ORDER BY id LIMIT 20").fetchall()
        for item in pending:
            error = None
            try:
                (_send_brevo if provider == "brevo" else _send_smtp)(item["recipient"], item["subject"], item["body"])
            except Exception as exc:  # noqa: BLE001 - registrar e seguir
                error = str(exc)[:300]
                log("mail_error", provider=provider, outbox=item["id"], error=error[:120])
            with connect() as db:
                if error:
                    db.execute("UPDATE outbox SET tries=tries+1,error=?,status=CASE WHEN tries>=4 THEN 'failed' ELSE 'queued' END WHERE id=?",
                               (error, item["id"]))
                else:
                    # Links de verificação e redefinição não ficam guardados após o envio.
                    body = "" if item["kind"] in SENSITIVE else item["body"]
                    db.execute("UPDATE outbox SET status='sent',sent=unixepoch(),body=?,error=NULL WHERE id=?", (body, item["id"]))
    finally:
        _mail_lock.release()


# ---------------------------------------------------------------- logs estruturados
def log(event, **fields):
    print(json.dumps({"ts": round(time.time(), 3), "event": event, **fields}, ensure_ascii=False, default=str), flush=True)
