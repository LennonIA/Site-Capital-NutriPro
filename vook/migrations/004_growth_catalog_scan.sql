-- Fase 4: pré-cadastro e Programa Empresas Fundadoras.
CREATE TABLE IF NOT EXISTS lead(
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('company','worker')),
    name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL, segment TEXT NOT NULL DEFAULT '', roles TEXT NOT NULL DEFAULT '', modalities TEXT NOT NULL DEFAULT '',
    hires_90d INTEGER NOT NULL DEFAULT 0, needs TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN ('novo','contatado','reuniao','proposta','fundadora','convertida','perdida')),
    founder INTEGER NOT NULL DEFAULT 0, user_id INTEGER REFERENCES users,
    consent_at INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lead_email ON lead(kind,email);
CREATE TABLE IF NOT EXISTS lead_event(
    id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES lead ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('contato','reuniao','proposta','feedback','beneficio','nota','status')),
    body TEXT NOT NULL, at INTEGER, author INTEGER NOT NULL, created INTEGER NOT NULL
);

-- Catálogo de profissões: histórico de alterações e referência oficial CBO importada.
CREATE TABLE IF NOT EXISTS profession_history(
    id INTEGER PRIMARY KEY, label TEXT NOT NULL, operation TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    author INTEGER, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cbo_reference(code TEXT PRIMARY KEY, title TEXT NOT NULL, normalized TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_cbo_normalized ON cbo_reference(normalized);

-- Vook Scan: níveis de comprovação, dados extraídos para confirmação e retenção.
ALTER TABLE evidence ADD COLUMN level TEXT NOT NULL DEFAULT 'apresentado';
ALTER TABLE evidence ADD COLUMN extracted TEXT NOT NULL DEFAULT '';
ALTER TABLE evidence ADD COLUMN extracted_by TEXT NOT NULL DEFAULT '';
ALTER TABLE evidence ADD COLUMN worker_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE evidence ADD COLUMN purge_after INTEGER;
