-- Fase 2: monetização das empresas, garantia Vook e controle financeiro.
-- Todos os valores monetários são inteiros em centavos.

-- Datas de ciclo de vida usadas pelos indicadores (preenchidas por gatilhos, sem alterar as regras existentes).
ALTER TABLE jobs ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN replacement_of INTEGER;
UPDATE jobs SET created=COALESCE((SELECT d.created FROM demand d WHERE d.job_id=jobs.id),unixepoch()) WHERE created=0;
CREATE TRIGGER IF NOT EXISTS job_created AFTER INSERT ON jobs WHEN NEW.created=0
BEGIN UPDATE jobs SET created=unixepoch() WHERE id=NEW.id; END;

ALTER TABLE processes ADD COLUMN created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE processes ADD COLUMN updated INTEGER NOT NULL DEFAULT 0;
ALTER TABLE processes ADD COLUMN hired_at INTEGER;
ALTER TABLE processes ADD COLUMN start_date TEXT;
ALTER TABLE processes ADD COLUMN started_at INTEGER;
UPDATE processes SET created=unixepoch(), updated=unixepoch() WHERE created=0;
UPDATE processes SET hired_at=unixepoch() WHERE stage IN ('hired','completed','scheduled') AND hired_at IS NULL;
CREATE TRIGGER IF NOT EXISTS process_created AFTER INSERT ON processes
BEGIN UPDATE processes SET created=unixepoch(), updated=unixepoch() WHERE id=NEW.id; END;
CREATE TRIGGER IF NOT EXISTS process_stage AFTER UPDATE OF stage ON processes WHEN NEW.stage<>OLD.stage
BEGIN UPDATE processes SET updated=unixepoch(),
  hired_at=CASE WHEN NEW.stage IN ('hired','scheduled') AND OLD.hired_at IS NULL THEN unixepoch() ELSE OLD.hired_at END
  WHERE id=NEW.id; END;

ALTER TABLE companies ADD COLUMN commercial_version TEXT NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN commercial_at INTEGER;

-- Configurações comerciais editáveis com histórico.
CREATE TABLE IF NOT EXISTS setting(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by INTEGER, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS setting_history(
    id INTEGER PRIMARY KEY, key TEXT NOT NULL, old TEXT, new TEXT NOT NULL, author INTEGER, created INTEGER NOT NULL
);

-- Tabela de preços com vigência. Alterações encerram a regra anterior e criam uma nova (histórico preservado).
CREATE TABLE IF NOT EXISTS price_rule(
    id INTEGER PRIMARY KEY, product TEXT NOT NULL, min_qty INTEGER NOT NULL DEFAULT 1, max_qty INTEGER,
    unit_cents INTEGER NOT NULL CHECK(unit_cents>=0), included INTEGER NOT NULL DEFAULT 0,
    negotiable INTEGER NOT NULL DEFAULT 0, valid_from INTEGER NOT NULL, valid_to INTEGER,
    note TEXT NOT NULL DEFAULT '', author INTEGER, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_price_rule ON price_rule(product,valid_from);

-- Compromissos comerciais: pacotes, assinaturas, condições negociadas e cortesias.
CREATE TABLE IF NOT EXISTS agreement(
    id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies, product TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('pacote','assinatura','negociado','cortesia')),
    quantity INTEGER NOT NULL DEFAULT 0, unit_cents INTEGER NOT NULL CHECK(unit_cents>=0),
    total_cents INTEGER NOT NULL CHECK(total_cents>=0), discount_cents INTEGER NOT NULL DEFAULT 0,
    extra_cents INTEGER, period_start INTEGER, period_end INTEGER,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','active','cancelled','expired','closed')),
    terms TEXT NOT NULL, coupon TEXT, accepted_by INTEGER, accepted_at INTEGER,
    author INTEGER NOT NULL, created INTEGER NOT NULL, renewal_of INTEGER REFERENCES agreement
);

-- Cobranças (faturas) e pagamentos registrados manualmente ou por provedor futuro.
CREATE TABLE IF NOT EXISTS charge(
    id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies,
    kind TEXT NOT NULL CHECK(kind IN ('agreement','events','manual')), description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK(amount_cents>=0), due INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','cancelled','refunded')),
    paid_cents INTEGER NOT NULL DEFAULT 0, provider TEXT NOT NULL DEFAULT 'manual', provider_ref TEXT,
    idempotency TEXT UNIQUE, note TEXT NOT NULL DEFAULT '', author INTEGER, created INTEGER NOT NULL, paid_at INTEGER
);
CREATE TABLE IF NOT EXISTS charge_line(
    id INTEGER PRIMARY KEY, charge_id INTEGER NOT NULL REFERENCES charge, product TEXT NOT NULL,
    description TEXT NOT NULL, amount_cents INTEGER NOT NULL,
    billable_id INTEGER UNIQUE, agreement_id INTEGER UNIQUE
);
CREATE TABLE IF NOT EXISTS payment(
    id INTEGER PRIMARY KEY, charge_id INTEGER NOT NULL REFERENCES charge, amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
    method TEXT NOT NULL CHECK(method IN ('pix','boleto','transferencia','cartao','dinheiro','outro')),
    received INTEGER NOT NULL, reference TEXT NOT NULL, author INTEGER NOT NULL, created INTEGER NOT NULL,
    UNIQUE(charge_id,reference)
);

-- Evento faturável: no máximo um por processo (impede cobrança duplicada).
CREATE TABLE IF NOT EXISTS billable(
    id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies, product TEXT NOT NULL,
    process_id INTEGER NOT NULL UNIQUE REFERENCES processes, agreement_id INTEGER REFERENCES agreement,
    quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>0), unit_cents INTEGER NOT NULL CHECK(unit_cents>=0),
    status TEXT NOT NULL CHECK(status IN ('pending','billable','covered','waived','cancelled','disputed')),
    reason TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, confirmed INTEGER, charge_id INTEGER REFERENCES charge
);
CREATE INDEX IF NOT EXISTS idx_billable_company ON billable(company_id,status);

-- Garantia Vook (reposição). Uma garantia por contratação.
CREATE TABLE IF NOT EXISTS guarantee(
    id INTEGER PRIMARY KEY, process_id INTEGER NOT NULL UNIQUE REFERENCES processes,
    billable_id INTEGER NOT NULL UNIQUE REFERENCES billable, company_id INTEGER NOT NULL REFERENCES companies,
    started INTEGER NOT NULL, ends INTEGER NOT NULL, replacements INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','requested','approved','rejected','used','expired','closed')),
    reason_category TEXT, reason TEXT, requested INTEGER, decided_by INTEGER, decision TEXT, decided INTEGER,
    replacement_job INTEGER REFERENCES jobs, replacement_process INTEGER REFERENCES processes, closed INTEGER
);

-- Cupons e créditos promocionais (Programa Empresas Fundadoras).
CREATE TABLE IF NOT EXISTS coupon(
    code TEXT PRIMARY KEY COLLATE NOCASE, description TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('credits','percent')), product TEXT NOT NULL, value INTEGER NOT NULL CHECK(value>0),
    max_uses INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, valid_until INTEGER,
    active INTEGER NOT NULL DEFAULT 1, author INTEGER NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS coupon_use(
    code TEXT NOT NULL, company_id INTEGER NOT NULL, used INTEGER NOT NULL, agreement_id INTEGER,
    PRIMARY KEY(code,company_id)
);

-- Custos operacionais lançados pelo administrador (para custo por contratação e margem).
CREATE TABLE IF NOT EXISTS cost_entry(
    id INTEGER PRIMARY KEY, month TEXT NOT NULL, modality TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),
    description TEXT NOT NULL, author INTEGER NOT NULL, created INTEGER NOT NULL
);
