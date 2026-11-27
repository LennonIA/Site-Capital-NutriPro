import gigs
import professions
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from datetime import datetime
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DB = os.environ.get("VOOK_DB", str(ROOT / "vook.sqlite"))
DEMO = os.environ.get("VOOK_DEMO") == "1"
PUBLIC = "r.id NOT IN (SELECT review_id FROM disputes WHERE status='pending') AND r.status='active' AND (p.review_deadline<=unixepoch() OR (SELECT count(*) FROM reviews rr WHERE rr.process_id=p.id)=2)"
PRAISE = {
    "worker": ("Pontual", "Educado", "Prestativo", "Organizado", "Comprometido", "Proativo", "Qualidade técnica", "Trabalha bem em equipe", "Cumpre o combinado", "Higiene e organização"),
    "company": ("Paga em dia", "Respeita os profissionais", "Cumpre o combinado", "Boa liderança", "Ambiente organizado", "Ambiente seguro", "Comunicação clara", "Respeita a jornada acordada"),
}
AVAILABILITY = ("Disponível imediatamente", "Empregado, mas aberto a propostas", "Disponível somente para trabalhos extras", "Disponível a partir de uma data específica", "Temporariamente indisponível", "Não estou procurando emprego")
CONTRACTS = ("CLT", "Temporário", "Extra", "Aprendiz", "Estágio")
STAGES = {"invited": "Convite recebido", "applied": "Candidatura enviada", "accepted": "Em seleção", "interview": "Entrevista", "offer": "Proposta", "agreed": "Proposta aceita", "hired": "Contratação confirmada", "completed": "Experiência concluída", "closed": "Encerrado"}

def connect():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db

def digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()

def encode(password):
    salt = secrets.token_hex(16)
    return f"{salt}:{digest(password,salt)}"

def verify(password, stored):
    salt, expected = stored.split(":")
    return hmac.compare_digest(expected, digest(password,salt))

def initialize():
    with connect() as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript((ROOT / "schema.sql").read_text())
        db.executemany("INSERT OR IGNORE INTO catalog VALUES (?,?)", [
            ("segment", x) for x in ("Padaria", "Restaurante", "Supermercado", "Indústria de alimentos", "Hotel")
        ] + [("role", x) for x in ("Padeiro", "Confeiteiro", "Salgadeiro", "Atendente", "Auxiliar de cozinha", "Operador de caixa")])
        professions.init(db)
        db.executemany("INSERT OR IGNORE INTO plans VALUES (?,?,?,?)", [
            (1,"Gratuito",0,"Cadastro empresarial e acesso básico"), (2,"Vaga avulsa",99,"Uma publicação e gestão de candidaturas"),
            (3,"Empresarial",249,"Até cinco vagas mensais e banco de talentos"), (4,"Redes",699,"Gestão centralizada de unidades")])
        if DEMO and not db.execute("SELECT 1 FROM users").fetchone():
            for role, name in [("worker","Ana Ribeiro"),("company","Padaria Horizonte"),("admin","Administração")]:
                db.execute("INSERT INTO users(email,password,role,name) VALUES (?,?,?,?)", (f"{role}@vook.test",encode("Vook-demo-2026"),role,name))
            db.execute("INSERT INTO profiles VALUES (1,'Brasília','Padeiro, Confeiteiro','Fermentação, Pão francês','4 anos em produção de padaria',2600,?,1,'CLT')",(AVAILABILITY[0],))
            db.execute("INSERT INTO companies VALUES (2,'Brasília','Padaria','', 'Empresa fictícia de demonstração',0)")
            db.executemany("INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent) VALUES (2,?,?,?,?,?,?,?,?,?)", [
                ("Padeiro","Brasília","Fermentação, Pão francês",3000,"05h às 13h20","CLT","Produção de pães artesanais e pão francês.","Vale-transporte, alimentação",0),
                ("Confeiteiro","Brasília","Bolos, Confeitaria",2900,"07h às 15h20","CLT","Produção e finalização de bolos da vitrine.","Vale-transporte",0),
                ("Auxiliar de cozinha","Brasília","Organização, Higiene",180,"14h às 20h","Extra","Apoio à produção por 6 horas.","Alimentação",1)])
            db.execute("INSERT INTO gig_profile VALUES (1,1,1,1,1,'Plano Piloto',20,35,170,250,'','', 'Manhã e tarde')")
            now=int(time.time())
            variants=[
                ("freelance","Padeiro",190,gigs.KINDS["freelance"][0],"Apoio pontual no setor de produção.", "day",7200),
                ("service","Confeiteiro",450,"Autônomo","Produzir bolos para um evento conforme o pedido.", "project",18000)]
            for mode,title,price,contract,description,unit,offset in variants:
                jid=db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent)
                 VALUES (2,?,'Brasília','',?,'Consulte a agenda',?,?,'',1)""",(title,price,contract,description)).lastrowid
                db.execute("INSERT INTO demand VALUES (?,?,?,?,?,?,?,?,NULL)",
                           (jid,mode,now+offset,now+offset+7200,"Plano Piloto","Condições fictícias. Combine os detalhes no chat.",unit,now))
        admin_email, admin_password = os.getenv("VOOK_ADMIN_EMAIL"), os.getenv("VOOK_ADMIN_PASSWORD")
        if admin_email and admin_password and not DEMO:
            if len(admin_password) < 12:
                raise ValueError("A senha inicial do administrador precisa ter 12 caracteres.")
            db.execute("INSERT OR IGNORE INTO users(email,password,role,name) VALUES (?,?, 'admin','Administração')",(admin_email.lower(),encode(admin_password)))

class Invalid(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status

def require(condition, message="Acesso indisponível.", status=403):
    if not condition:
        raise Invalid(message,status)

def field(data,key,limit=160,required=True):
    value = data.get(key,"")
    require(isinstance(value,str),"Campo inválido.",400)
    value = value.strip()
    require(len(value)<=limit and (value or not required),f"Confira o campo {key}.",400)
    return value

def number(data,key,low=0,high=1000000):
    try:
        value = int(data.get(key))
    except (TypeError,ValueError):
        raise Invalid(f"Confira o campo {key}.")
    require(low<=value<=high,f"Confira o campo {key}.",400)
    return value

items = gigs.items

def match(job,worker):
    skills = items(job["skills"])
    tests = [
        ("Função",35,int(bool(items(job["title"]) & items(worker["roles"])))),
        ("Competências",25,len(skills & items(worker["skills"]))/len(skills) if skills else 1),
        ("Cidade",15,int(bool(items(job["city"]) & items(worker["city"])))),
        ("Remuneração",10,int(worker["salary"]>0 and job["salary"]>=worker["salary"])),
        ("Tipo de contratação",10,int(job["contract"]==worker["contract"])),
        ("Disponibilidade",5,int(worker["availability"] in AVAILABILITY[:2] or (job["urgent"] and worker["availability"]==AVAILABILITY[2]))),
    ]
    return {"score":round(sum(weight*fit for _,weight,fit in tests)), "criteria":[{"name":name,"points":round(weight*fit),"weight":weight} for name,weight,fit in tests]}

def rows(db,sql,args=()):
    return [dict(row) for row in db.execute(sql,args)]

def reviews(db, user_id, private=False, gigs_only=False, mode=None):
    scope = "AND EXISTS (SELECT 1 FROM demand g WHERE g.job_id=p.job_id" if gigs_only or mode else ""
    params = (user_id,)
    if mode:
        scope += " AND g.mode=?"
        params += (mode,)
    if scope:
        scope += ")"
    published = rows(db,f"""SELECT r.id,r.stars,r.praise FROM reviews r JOIN processes p ON p.id=r.process_id
        WHERE r.recipient=? {scope} AND {PUBLIC} ORDER BY r.id DESC""",params)
    independent = db.execute(f"""SELECT count(DISTINCT r.author) FROM reviews r JOIN processes p ON p.id=r.process_id
        WHERE r.recipient=? {scope} AND {PUBLIC}""",params).fetchone()[0]
    result = {"count":len(published),"average":round(sum(r['stars'] for r in published)/len(published),1) if independent>=3 else None,
              "praise":sorted({tag for r in published for tag in r["praise"].split(",") if tag}) if private or independent>=3 else []}
    if private:
        result["received"] = published
    return result

def process(db,user,data):
    record = db.execute("SELECT p.*, j.company_id FROM processes p JOIN jobs j ON j.id=p.job_id WHERE p.id=?",(number(data,"process",1),)).fetchone()
    require(record and user["id"] in (record["worker_id"],record["company_id"]))
    return record

def state(db,user):
    base = {"demo":DEMO,"user":user}
    if not user:
        return base
    uid,role = user["id"],user["role"]
    base.update(catalog=rows(db,"SELECT * FROM catalog ORDER BY label"), plans=rows(db,"SELECT * FROM plans ORDER BY id"), stages={**STAGES,**gigs.STAGES}, availability=AVAILABILITY, contracts=CONTRACTS)
    base["profession_aliases"]=rows(db,"SELECT * FROM profession_alias ORDER BY alias")
    base["profession_meta"]=rows(db,"SELECT * FROM profession_meta ORDER BY category,label")
    if role=="admin":
        base["profession_suggestions"]=rows(db,"SELECT * FROM profession_suggestion ORDER BY id DESC")
        base.update(metrics={label:db.execute(query).fetchone()[0] for label,query in {
            "Profissionais":"SELECT count(*) FROM profiles","Empresas":"SELECT count(*) FROM companies",
            "Vagas abertas":"SELECT count(*) FROM jobs WHERE open=1","Contratações":"SELECT count(*) FROM processes WHERE stage IN ('hired','completed')",
            "Avaliações":"SELECT count(*) FROM reviews","Contestações pendentes":"SELECT count(*) FROM disputes WHERE status='pending'"}.items()},
            companies=rows(db,"SELECT c.*,u.name FROM companies c JOIN users u ON u.id=c.user_id"),
            disputes=rows(db,"SELECT d.*,r.stars,r.praise FROM disputes d JOIN reviews r ON r.id=d.review_id ORDER BY r.id DESC"))
        gigs.extend(db,base,user,PUBLIC,rows,items,reviews)
        return base
    company = role=="company"
    profile = db.execute("SELECT * FROM "+("companies" if company else "profiles")+" WHERE user_id=?",(uid,)).fetchone()
    base["profile"] = dict(profile) if profile else None
    base["reputation"] = reviews(db,uid,True)
    base["jobs"] = rows(db,"SELECT j.*,u.name AS company,c.verified FROM jobs j JOIN companies c ON c.user_id=j.company_id JOIN users u ON u.id=c.user_id WHERE "+("j.company_id=?" if company else "j.open=1")+" ORDER BY j.id DESC",(uid,) if company else ())
    for job in base["jobs"]:
        if not company:
            job["match"] = match(job,profile) if profile else None
            job["reputation"] = reviews(db,job["company_id"])
    if company:
        base["talent"] = rows(db,"""SELECT p.*,u.name,EXISTS(SELECT 1 FROM favorites f WHERE f.company=? AND f.worker=p.user_id) AS favorite
            FROM profiles p JOIN users u ON p.user_id=u.id WHERE p.visible=1 AND p.availability NOT IN (?,?)""",(uid,*AVAILABILITY[-2:])) if profile else []
        for worker in base["talent"]:
            worker["matches"] = {job["id"]:match(job,worker) for job in base["jobs"] if job["open"]}
            worker["reputation"] = reviews(db,worker["user_id"])
    else:
        share = db.execute("SELECT token FROM passports WHERE user_id=?",(uid,)).fetchone()
        base["passport"] = share["token"] if share else None
    base["processes"] = rows(db,"""SELECT p.*,j.title,j.company_id,c.name AS company,u.name AS worker,
        EXISTS(SELECT 1 FROM reviews WHERE process_id=p.id AND author=?) AS reviewed
        FROM processes p JOIN jobs j ON j.id=p.job_id JOIN users c ON c.id=j.company_id JOIN users u ON u.id=p.worker_id
        WHERE """+("j.company_id=?" if company else "p.worker_id=?")+" ORDER BY p.id DESC",(uid,uid))
    for item in base["processes"]:
        item["messages"] = rows(db,"SELECT author,body,created FROM messages WHERE process_id=? ORDER BY id",(item["id"],))
    base["praise"] = PRAISE["worker" if company else "company"]
    gigs.extend(db,base,user,PUBLIC,rows,items,reviews)
    return base

def mutate(db,user,action,data):
    uid,role = user["id"],user["role"]
    company = role=="company"
    professions.apply(db,data,action)
    if action=="profession_admin":
        require(role=="admin")
        professions.admin(db,data,field,require)
    elif action=="profession_suggest":
        require(role in ("worker","company"))
        professions.normalize(db,field(data,"label",80),"sugestão")
    elif action.startswith("g_"):
        require(gigs.mutate(db,user,action,data,field,number,require,process),"Operação indisponível.",404)
    elif action=="profile":
        require(role in ("company","worker"))
        city = field(data,"city")
        name = field(data,"name")
        if company:
            segment = field(data,"segment")
            require(db.execute("SELECT 1 FROM catalog WHERE kind='segment' AND label=?",(segment,)).fetchone(),"Segmento inválido.",400)
            db.execute("""INSERT INTO companies(user_id,city,segment,cnpj,description) VALUES (?,?,?,?,?)
                ON CONFLICT(user_id) DO UPDATE SET city=excluded.city,segment=excluded.segment,
                description=excluded.description,verified=CASE WHEN cnpj=excluded.cnpj THEN verified ELSE 0 END,cnpj=excluded.cnpj""",
                (uid,city,segment,field(data,"cnpj",24,False),field(data,"description",1500,False)))
        else:
            availability,contract = field(data,"availability"),field(data,"contract")
            require(availability in AVAILABILITY and contract in CONTRACTS,"Disponibilidade ou contrato inválido.",400)
            db.execute("""INSERT INTO profiles VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
                city=excluded.city,roles=excluded.roles,skills=excluded.skills,experience=excluded.experience,
                salary=excluded.salary,availability=excluded.availability,visible=excluded.visible,contract=excluded.contract""",
                (uid,city,field(data,"roles"),field(data,"skills",500,False),field(data,"experience",1500,False),
                 number(data,"salary"),availability,int(data.get("visible") is True and availability!=AVAILABILITY[1]),contract))
        db.execute("UPDATE users SET name=? WHERE id=?",(name,uid))
    elif action=="job":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?",(uid,)).fetchone(),"Complete o cadastro da empresa.")
        contract=field(data,"contract")
        require(contract in CONTRACTS,"Tipo de contratação inválido.",400)
        db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent)
            VALUES (?,?,?,?,?,?,?,?,?,?)""",(uid,field(data,"title"),field(data,"city"),field(data,"skills",500,False),
            number(data,"salary",1),field(data,"schedule"),contract,field(data,"description",2500),field(data,"benefits",500,False),int(data.get("urgent") is True)))
    elif action=="close_job":
        jid=number(data,"job",1)
        require(company and db.execute("UPDATE jobs SET open=0 WHERE id=? AND company_id=? AND open=1",(jid,uid)).rowcount)
        if gigs.details(db,jid):
            for item in rows(db,"SELECT id,worker_id FROM processes WHERE job_id=? AND stage IN ('invited','interested','conditions')",(jid,)):
                db.execute("UPDATE processes SET stage='closed' WHERE id=?",(item["id"],))
                db.execute("UPDATE gig_process SET cancellation='Demanda encerrada pela empresa' WHERE process_id=?",(item["id"],))
                gigs.notify(db,item["worker_id"],"A empresa encerrou a demanda.",jid)
    elif action in ("invite","apply"):
        job_id = number(data,"job",1)
        job = db.execute("SELECT * FROM jobs WHERE id=? AND open=1",(job_id,)).fetchone()
        require(job,"Vaga indisponível.",404)
        require((action=="invite" and company and job["company_id"]==uid) or (action=="apply" and role=="worker"))
        worker = number(data,"worker",1) if company else uid
        profile = db.execute("SELECT * FROM profiles WHERE user_id=?",(worker,)).fetchone()
        require(profile and (not company or (profile["visible"] and profile["availability"] not in AVAILABILITY[-2:])),"Perfil indisponível. Confira o cadastro e a visibilidade.")
        demand=gigs.details(db,job_id)
        if demand:
            require(gigs.eligible(db,worker,job,demand,strict=company),"Confira disponibilidade, local ou modalidade.",409)
            gigs.start_process(db,job_id,worker,"invited" if company else "interested")
            gigs.notify(db,worker if company else job["company_id"],
                        ("Convite para: " if company else "Interesse recebido: ")+job["title"],job_id)
        else:
            db.execute("INSERT INTO processes(job_id,worker_id,stage) VALUES (?,?,?)",(job_id,worker,"invited" if company else "applied"))
    elif action in ("transition","review","message"):
        entry = process(db,user,data)
        pid,stage = entry["id"],entry["stage"]
        if action=="transition":
            require(not gigs.details(db,entry["job_id"]),"Use o fluxo da demanda.")
            dest = field(data,"stage")
            permitted={("invited","worker"):("accepted","closed"),("applied","company"):("accepted","closed"),
                       ("accepted","company"):("interview","closed"),("interview","company"):("offer","closed"),
                       ("offer","worker"):("agreed","closed"),("agreed","company"):("hired","closed"),("hired","company"):("completed",)}
            require(dest in permitted.get((stage,role),()),"Etapa indisponível para este perfil.")
            interview = entry["interview"]
            if dest=="interview":
                interview = field(data,"interview",32)
                try:
                    appointment=datetime.fromisoformat(interview)
                    require(appointment>datetime.now(),"Escolha um horário futuro.",400)
                except (TypeError,ValueError):
                    raise Invalid("Informe data e horário válidos.")
            deadline = int(time.time())+14*86400 if dest=="completed" else None
            db.execute("UPDATE processes SET stage=?,interview=?,review_deadline=? WHERE id=?",(dest,interview,deadline,pid))
        elif action=="review":
            require(stage=="completed" and entry["review_deadline"]>time.time(),"A avaliação está indisponível.")
            praise = data.get("praise",[])
            allowed = PRAISE["worker" if company else "company"]
            require(isinstance(praise,list) and all(isinstance(tag,str) and tag in allowed for tag in praise),"Elogios inválidos.",400)
            recipient = entry["worker_id"] if company else entry["company_id"]
            db.execute("INSERT INTO reviews(process_id,author,recipient,stars,praise) VALUES (?,?,?,?,?)",
                       (pid,uid,recipient,number(data,"stars",1,5),",".join(dict.fromkeys(praise))))
        else:
            require(stage!="closed","Processo encerrado.")
            db.execute("INSERT INTO messages(process_id,author,body,created) VALUES (?,?,?,unixepoch())",(pid,uid,field(data,"body",1500)))
    elif action=="favorite":
        worker=number(data,"worker",1)
        require(company and db.execute("SELECT 1 FROM profiles WHERE user_id=? AND visible=1",(worker,)).fetchone())
        if not db.execute("DELETE FROM favorites WHERE company=? AND worker=?",(uid,worker)).rowcount:
            db.execute("INSERT INTO favorites VALUES (?,?)",(uid,worker))
    elif action=="passport":
        require(role=="worker" and db.execute("SELECT 1 FROM profiles WHERE user_id=?",(uid,)).fetchone())
        if not db.execute("DELETE FROM passports WHERE user_id=?",(uid,)).rowcount:
            db.execute("INSERT INTO passports VALUES (?,?)",(secrets.token_urlsafe(24),uid))
    elif action=="dispute":
        review=number(data,"review",1)
        require(db.execute(f"""SELECT 1 FROM reviews r JOIN processes p ON p.id=r.process_id
            WHERE r.id=? AND r.recipient=? AND {PUBLIC}""",(review,uid)).fetchone())
        db.execute("INSERT INTO disputes(review_id,reason) VALUES (?,?)",(review,field(data,"reason",1500)))
    elif role=="admin" and action=="resolve":
        review=number(data,"review",1)
        decision=field(data,"decision")
        require(decision in ("maintained","removed"),"Decisão inválida.",400)
        require(db.execute("UPDATE disputes SET status=? WHERE review_id=? AND status='pending'",(decision,review)).rowcount)
        if decision=="removed":
            db.execute("UPDATE reviews SET status='removed' WHERE id=?",(review,))
    elif role=="admin" and action=="verify":
        require(db.execute("UPDATE companies SET verified=1-verified WHERE user_id=?",(number(data,"company",1),)).rowcount)
    elif role=="admin" and action=="catalog":
        kind=field(data,"kind")
        require(kind in ("role","segment","skill"),"Categoria inválida.",400)
        db.execute("INSERT INTO catalog VALUES (?,?)",(kind,field(data,"label")))
    elif role=="admin" and action=="plan":
        require(db.execute("UPDATE plans SET name=?,price=?,terms=? WHERE id=?",(field(data,"name"),number(data,"price"),field(data,"terms",500),number(data,"plan",1))).rowcount)
    else:
        raise Invalid("Operação indisponível.",404)
    db.execute("INSERT INTO audit(actor,action,created) VALUES (?,?,unixepoch())",(uid,action))

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=ROOT/"web",**kwargs)

    def end_headers(self):
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; form-action 'self'")
        super().end_headers()

    def log_message(self,format,*args):
        pass

    def json(self,value,status=200,session=None):
        body=json.dumps(value,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json; charset=utf-8")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(body)))
        if session is not None:
            secure="; Secure" if os.environ.get("VOOK_SECURE_COOKIE")=="1" else ""
            age=86400 if session else 0
            self.send_header("Set-Cookie",f"vook={session}; Path=/; HttpOnly; SameSite=Strict; Max-Age={age}{secure}")
        self.end_headers()
        self.wfile.write(body)

    def token(self):
        jar=cookies.SimpleCookie(self.headers.get("Cookie",""))
        return jar["vook"].value if "vook" in jar else ""

    def user(self,db):
        row=db.execute("""SELECT u.id,u.name,u.role,u.email FROM sessions s JOIN users u ON u.id=s.user_id
            WHERE s.token=? AND s.expires>unixepoch()""",(self.token(),)).fetchone()
        return dict(row) if row else None

    def list_directory(self,path):
        self.send_error(404)

    def do_GET(self):
        path=urlsplit(self.path).path
        if path=="/api/state":
            with connect() as db:
                self.json(state(db,self.user(db)))
        elif path.startswith("/api/evidence/"):
            with connect() as db:
                user=self.user(db)
                doc=db.execute("SELECT * FROM evidence WHERE id=?",(path.rsplit("/",1)[-1],)).fetchone()
                if not (doc and user and (user["role"]=="admin" or user["id"]==doc["owner"])):
                    self.json({"error":"Documento indisponível."},404)
                    return
                db.execute("INSERT INTO audit(actor,action,created) VALUES (?, ?, unixepoch())",(user["id"],f"abriu_evidencia:{doc['id']}"))
                db.commit()
                suffix={"application/pdf":"pdf","image/png":"png","image/jpeg":"jpg"}[doc["mime"]]
                self.send_response(200)
                self.send_header("Content-Type","application/octet-stream")
                self.send_header("Content-Disposition",f'attachment; filename="evidencia-{doc["id"]}.{suffix}"')
                self.send_header("Content-Length",str(len(doc["payload"])))
                self.send_header("Cache-Control","no-store")
                self.end_headers()
                self.wfile.write(doc["payload"])
        elif path.startswith("/api/passport/"):
            with connect() as db:
                row=db.execute("""SELECT u.id,u.name,p.city,p.roles,p.skills,p.experience FROM passports s JOIN profiles p
                    ON p.user_id=s.user_id JOIN users u ON u.id=s.user_id WHERE s.token=?""",(path.rsplit("/",1)[-1],)).fetchone()
                if not row:
                    self.json({"error":"Passaporte indisponível."},404)
                else:
                    data=dict(row)
                    uid=data.pop("id")
                    data["vook_id"]=f"VOOK-{uid:06d}"
                    data["reputation"]=reviews(db,uid)
                    data["badges"]=gigs.badge_names(db,uid,PUBLIC)
                    self.json(data)
        else:
            super().do_GET()

    def do_POST(self):
        try:
            require(urlsplit(self.path).path.startswith("/api/"),"Operação indisponível.",404)
            require(self.headers.get_content_type()=="application/json","Formato inválido.",415)
            length=int(self.headers.get("Content-Length","0"))
            limit=1_500_000 if self.path=="/api/g_scan" else 18000
            require(0<length<=limit,"Tamanho inválido.",413)
            data=json.loads(self.rfile.read(length))
            require(isinstance(data,dict),"Dados inválidos.",400)
            action=urlsplit(self.path).path.removeprefix("/api/")
            with connect() as db:
                db.execute("BEGIN IMMEDIATE")
                user=self.user(db)
                session=None
                if action in ("login","register"):
                    email=field(data,"email",254).lower()
                    password=field(data,"password",128)
                    if action=="register":
                        role=field(data,"role")
                        require(role in ("company","worker") and len(password)>=12 and email.count("@")==1 and all(email.split("@")),
                                "Informe e-mail válido e senha com pelo menos 12 caracteres.",400)
                        db.execute("INSERT INTO users(email,password,role,name) VALUES (?,?,?,?)",(email,encode(password),role,field(data,"name")))
                    row=db.execute("SELECT * FROM users WHERE email=?",(email,)).fetchone()
                    require(row and verify(password,row["password"]),"E-mail ou senha inválidos.",401)
                    db.execute("DELETE FROM sessions WHERE token=? OR expires<=unixepoch()",(self.token(),))
                    session=secrets.token_urlsafe(32)
                    db.execute("INSERT INTO sessions VALUES (?,?,unixepoch()+86400)",(session,row["id"]))
                elif action=="logout":
                    db.execute("DELETE FROM sessions WHERE token=?",(self.token(),))
                    session=""
                else:
                    require(user,"Entre para continuar.",401)
                    mutate(db,user,action,data)
            self.json({"ok":True},session=session)
        except Invalid as error:
            self.json({"error":str(error)},error.status)
        except sqlite3.IntegrityError:
            self.json({"error":"Já existe um registro para esta operação."},409)
        except (ValueError,UnicodeError,cookies.CookieError):
            self.json({"error":"Dados inválidos."},400)

if __name__=="__main__":
    initialize()
    host=os.environ.get("VOOK_HOST","127.0.0.1")
    port=int(os.environ.get("PORT","8000"))
    print(f"Vook em http://{host}:{port}",flush=True)
    ThreadingHTTPServer((host,port),Handler).serve_forever()
