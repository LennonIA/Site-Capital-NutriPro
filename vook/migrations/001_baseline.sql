PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('worker','company','admin')), name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS profiles(user_id INTEGER PRIMARY KEY REFERENCES users, city TEXT NOT NULL, roles TEXT NOT NULL, skills TEXT NOT NULL, experience TEXT NOT NULL, salary INTEGER NOT NULL, availability TEXT NOT NULL, visible INTEGER NOT NULL, contract TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS companies(user_id INTEGER PRIMARY KEY REFERENCES users, city TEXT NOT NULL, segment TEXT NOT NULL, cnpj TEXT NOT NULL, description TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies, title TEXT NOT NULL, city TEXT NOT NULL, skills TEXT NOT NULL, salary INTEGER NOT NULL, schedule TEXT NOT NULL, contract TEXT NOT NULL, description TEXT NOT NULL, benefits TEXT NOT NULL, urgent INTEGER NOT NULL, open INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS processes(id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs, worker_id INTEGER NOT NULL REFERENCES profiles, stage TEXT NOT NULL, interview TEXT, review_deadline INTEGER, UNIQUE(job_id, worker_id));
CREATE TABLE IF NOT EXISTS reviews(id INTEGER PRIMARY KEY, process_id INTEGER NOT NULL REFERENCES processes, author INTEGER NOT NULL REFERENCES users, recipient INTEGER NOT NULL REFERENCES users, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), praise TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', UNIQUE(process_id,author));
CREATE TABLE IF NOT EXISTS disputes(review_id INTEGER PRIMARY KEY REFERENCES reviews, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, process_id INTEGER NOT NULL REFERENCES processes, author INTEGER NOT NULL REFERENCES users, body TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS catalog(kind TEXT NOT NULL, label TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY(kind,label));
CREATE TABLE IF NOT EXISTS plans(id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, terms TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS favorites(company INTEGER NOT NULL REFERENCES companies, worker INTEGER NOT NULL REFERENCES profiles, PRIMARY KEY(company,worker));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor INTEGER NOT NULL REFERENCES users, action TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS passports(token TEXT PRIMARY KEY, user_id INTEGER UNIQUE NOT NULL REFERENCES profiles);
CREATE TABLE IF NOT EXISTS demand (
    job_id INTEGER PRIMARY KEY REFERENCES jobs, mode TEXT NOT NULL CHECK(mode IN ('freelance','service')),
    starts INTEGER NOT NULL, ends INTEGER NOT NULL, region TEXT NOT NULL, conditions TEXT NOT NULL,
    price_unit TEXT NOT NULL, created INTEGER NOT NULL, source INTEGER REFERENCES processes
);
CREATE TABLE IF NOT EXISTS gig_profile (
    user_id INTEGER PRIMARY KEY REFERENCES profiles, freelance INTEGER NOT NULL, service INTEGER NOT NULL,
    immediate INTEGER NOT NULL, radar INTEGER NOT NULL, region TEXT NOT NULL, distance INTEGER NOT NULL,
    hourly INTEGER NOT NULL, daily INTEGER NOT NULL, project INTEGER NOT NULL,
    portfolio TEXT NOT NULL, references_note TEXT NOT NULL, interests TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calendar (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES profiles, starts INTEGER NOT NULL, ends INTEGER NOT NULL,
    UNIQUE(user_id,starts,ends)
);
CREATE TABLE IF NOT EXISTS gig_process (
    process_id INTEGER PRIMARY KEY REFERENCES processes, created INTEGER NOT NULL, scheduled INTEGER,
    company_done INTEGER NOT NULL DEFAULT 0, worker_done INTEGER NOT NULL DEFAULT 0, cancellation TEXT
);
CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users, text TEXT NOT NULL,
    created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0, job_id INTEGER REFERENCES jobs
);
CREATE TABLE IF NOT EXISTS following (
    worker INTEGER NOT NULL REFERENCES profiles, company INTEGER NOT NULL REFERENCES companies, PRIMARY KEY(worker,company)
);
CREATE TABLE IF NOT EXISTS team (
    id INTEGER PRIMARY KEY, company INTEGER NOT NULL REFERENCES companies, name TEXT NOT NULL, UNIQUE(company,name)
);
CREATE TABLE IF NOT EXISTS team_member (
    team INTEGER NOT NULL REFERENCES team, worker INTEGER NOT NULL REFERENCES profiles, PRIMARY KEY(team,worker)
);
CREATE TABLE IF NOT EXISTS incident (
    id INTEGER PRIMARY KEY, process_id INTEGER NOT NULL REFERENCES processes, author INTEGER NOT NULL REFERENCES users,
    category TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', response TEXT,
    created INTEGER NOT NULL, UNIQUE(process_id,author,category)
);
CREATE TABLE IF NOT EXISTS evidence (
    id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES profiles, category TEXT NOT NULL,
    title TEXT NOT NULL, mime TEXT NOT NULL, payload BLOB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', reason TEXT, created INTEGER NOT NULL, reviewed INTEGER
);
CREATE TABLE IF NOT EXISTS badge_rule (
    key TEXT PRIMARY KEY, label TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
    minimum INTEGER NOT NULL, days INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alert_owner ON alerts(user_id,id);
CREATE INDEX IF NOT EXISTS idx_gig_slots ON calendar(user_id,starts,ends);
CREATE INDEX IF NOT EXISTS idx_demand_start ON demand(starts);
INSERT OR IGNORE INTO badge_rule VALUES
('verified','Vook Verificado',1,1,365),('experience','Experiência comprovada',1,1,365),
('super','Vook Super',1,5,180),('demanded','Muito requisitado',1,4,180),
('punctual','Pontualidade reconhecida',1,3,180),('quality','Qualidade técnica reconhecida',1,3,180);
