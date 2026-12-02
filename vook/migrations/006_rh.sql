-- Capital Nutri RH: banco de talentos, clientes, processos seletivos, funil, entrevistas e colaboradores.
-- Módulo independente do marketplace (tabelas rh_*); nada do esquema anterior foi alterado.

CREATE TABLE IF NOT EXISTS rh_client(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, cnpj TEXT NOT NULL DEFAULT '', segment TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_unit(
    id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES rh_client, name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '', neighborhood TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS rh_manager(
    id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES rh_client, name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT ''
);
-- Acesso futuro de empresas clientes: o usuário (perfil "company") só enxerga os clientes listados aqui.
CREATE TABLE IF NOT EXISTS rh_client_access(
    user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, client_id INTEGER NOT NULL REFERENCES rh_client,
    PRIMARY KEY(user_id, client_id)
);

CREATE TABLE IF NOT EXISTS rh_candidate(
    id INTEGER PRIMARY KEY, protocol TEXT UNIQUE, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', phone_norm TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', neighborhood TEXT NOT NULL DEFAULT '',
    primary_role TEXT NOT NULL DEFAULT '', experience_text TEXT NOT NULL DEFAULT '', availability TEXT NOT NULL DEFAULT 'imediata',
    salary INTEGER NOT NULL DEFAULT 0, years_exp REAL NOT NULL DEFAULT 0, temp_ok INTEGER NOT NULL DEFAULT 0, temp_notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN ('novo','em_analise','disponivel','em_processo','contratado','inativo')),
    parse_status TEXT NOT NULL DEFAULT 'sem_curriculo' CHECK(parse_status IN ('sem_curriculo','pendente','lido','revisar','falhou','revisado')),
    consent_at INTEGER NOT NULL, consent_version TEXT NOT NULL DEFAULT '', bank_consent INTEGER NOT NULL DEFAULT 0, bank_consent_at INTEGER,
    source TEXT NOT NULL DEFAULT '', opening_id INTEGER, user_id INTEGER REFERENCES users, merged_into INTEGER,
    admin_notes TEXT NOT NULL DEFAULT '', anonymized INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rh_cand_phone ON rh_candidate(phone_norm);
CREATE INDEX IF NOT EXISTS idx_rh_cand_status ON rh_candidate(status, anonymized);
CREATE TABLE IF NOT EXISTS rh_file(
    id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES rh_candidate, name TEXT NOT NULL, mime TEXT NOT NULL,
    size INTEGER NOT NULL, sha256 TEXT NOT NULL, payload BLOB NOT NULL, text TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rh_file_cand ON rh_file(candidate_id);
-- Toda informação tem origem: declarado (candidato), extraido (leitura do currículo), inferido (dedução do sistema), revisado (conferido por pessoa).
CREATE TABLE IF NOT EXISTS rh_role(
    candidate_id INTEGER NOT NULL REFERENCES rh_candidate, role TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('principal','secundaria','desejada','exercida')), years REAL,
    source TEXT NOT NULL CHECK(source IN ('declarado','extraido','inferido','revisado')), PRIMARY KEY(candidate_id, role, kind, source)
);
CREATE TABLE IF NOT EXISTS rh_skill(
    candidate_id INTEGER NOT NULL REFERENCES rh_candidate, skill TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY(candidate_id, skill, source)
);
CREATE TABLE IF NOT EXISTS rh_experience(
    id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES rh_candidate, role TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '',
    period TEXT NOT NULL DEFAULT '', start_ym INTEGER, end_ym INTEGER, months INTEGER, source TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rh_course(
    id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES rh_candidate, title TEXT NOT NULL, source TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_note(
    id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES rh_candidate, application_id INTEGER, author INTEGER, body TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_duplicate(
    id INTEGER PRIMARY KEY, a INTEGER NOT NULL, b INTEGER NOT NULL, reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','merged','dismissed')), created INTEGER NOT NULL, UNIQUE(a,b)
);

CREATE TABLE IF NOT EXISTS rh_project(
    id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES rh_client, unit_id INTEGER REFERENCES rh_unit, title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'reposicao' CHECK(kind IN ('abertura','producao','reposicao','atendimento','temporario')),
    status TEXT NOT NULL DEFAULT 'aberto' CHECK(status IN ('aberto','concluido','cancelado')), start_date TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_opening(
    id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES rh_project, role TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 1,
    min_years REAL NOT NULL DEFAULT 0, requirements TEXT NOT NULL DEFAULT '', temporary INTEGER NOT NULL DEFAULT 0,
    public INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_application(
    id INTEGER PRIMARY KEY, candidate_id INTEGER NOT NULL REFERENCES rh_candidate, opening_id INTEGER NOT NULL REFERENCES rh_opening,
    stage TEXT NOT NULL DEFAULT 'curriculo_recebido', result TEXT CHECK(result IN ('reprovado','desistiu')), source TEXT NOT NULL DEFAULT 'admin',
    created INTEGER NOT NULL, updated INTEGER NOT NULL, UNIQUE(candidate_id, opening_id)
);
CREATE TABLE IF NOT EXISTS rh_stage_log(
    id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES rh_application, from_stage TEXT, to_stage TEXT NOT NULL,
    author INTEGER, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_questionnaire(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'entrevista', criteria TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS rh_interview(
    id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES rh_application, starts INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT 'presencial' CHECK(mode IN ('presencial','online')), location TEXT NOT NULL DEFAULT '',
    interviewer TEXT NOT NULL DEFAULT '', questionnaire_id INTEGER REFERENCES rh_questionnaire,
    status TEXT NOT NULL DEFAULT 'agendada' CHECK(status IN ('agendada','realizada','cancelada','faltou')),
    scores TEXT NOT NULL DEFAULT '{}', notes TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rh_interview_start ON rh_interview(starts);

CREATE TABLE IF NOT EXISTS rh_employee(
    id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES rh_client, unit_id INTEGER REFERENCES rh_unit, candidate_id INTEGER,
    name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', admission TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ativo' CHECK(status IN ('ativo','afastado','desligado')),
    notes TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_training(
    id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES rh_employee, title TEXT NOT NULL, completed TEXT NOT NULL DEFAULT '', valid_until TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS rh_wa_log(
    id INTEGER PRIMARY KEY, candidate_id INTEGER, template TEXT NOT NULL, body TEXT NOT NULL, channel TEXT NOT NULL DEFAULT 'click_to_chat',
    author INTEGER, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rh_automation_log(
    id INTEGER PRIMARY KEY, key TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL
);
