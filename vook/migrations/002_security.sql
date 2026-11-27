-- Fase 1: autenticação, sessões, auditoria, notificações e proteção de contas.
ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN terms_version TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN terms_at INTEGER;
UPDATE users SET created=unixepoch() WHERE created=0;
CREATE TRIGGER IF NOT EXISTS user_created AFTER INSERT ON users WHEN NEW.created=0
BEGIN UPDATE users SET created=unixepoch() WHERE id=NEW.id; END;

-- Sessões passam a guardar somente o hash do token. Sessões antigas são encerradas.
DELETE FROM sessions;
ALTER TABLE sessions ADD COLUMN mfa INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN ip TEXT NOT NULL DEFAULT '';

ALTER TABLE audit ADD COLUMN detail TEXT NOT NULL DEFAULT '';
ALTER TABLE audit ADD COLUMN ip TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS auth_token(
    hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('verify','reset')), expires INTEGER NOT NULL, used INTEGER
);
CREATE TABLE IF NOT EXISTS attempt(id INTEGER PRIMARY KEY, scope TEXT NOT NULL, key TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_attempt ON attempt(scope,key,created);
CREATE TABLE IF NOT EXISTS outbox(
    id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
    kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','failed','skipped')),
    error TEXT, tries INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, sent INTEGER
);
CREATE TABLE IF NOT EXISTS notify_pref(
    user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    email INTEGER NOT NULL DEFAULT 1, whatsapp INTEGER NOT NULL DEFAULT 0, push INTEGER NOT NULL DEFAULT 0,
    muted TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS block(
    blocker INTEGER NOT NULL REFERENCES users, blocked INTEGER NOT NULL REFERENCES users,
    created INTEGER NOT NULL, PRIMARY KEY(blocker,blocked)
);
ALTER TABLE alerts ADD COLUMN kind TEXT NOT NULL DEFAULT 'geral';
