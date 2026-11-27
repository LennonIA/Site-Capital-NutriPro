"""Demand rules and read models shared by the HTTP API and Vook Match."""
import base64
import binascii
import time
import unicodedata

import commerce

HOOK = None  # definido pelo app: entrega por e-mail conforme preferências
INCIDENTS = ("Ocorrência", "Denúncia", "Contestação", "Não comparecimento", "Contestação de cobrança")
LEVELS = {"apresentado": "Documento apresentado", "analisado": "Documento analisado", "confirmado": "Experiência confirmada", "autenticado": "Autenticidade documental verificada"}
RISKY_PDF = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/RichMedia", b"/XFA")

MODES = {"freelance":"Vook Freelance","service":"Vook Serviços"}
KINDS = {"freelance":("Demanda pontual · análise necessária", "Trabalho temporário via agência"),
         "service":("Autônomo", "MEI", "Pessoa jurídica")}
UNITS = {"hour":"Hora","day":"Diária","project":"Serviço"}
EVIDENCE = ("Identidade (dados excedentes ocultos)", "Registro de experiência (CTPS)", "Contrato de prestação de serviços", "Referência ou portfólio")
STAGES = {"interested":"Manifestou interesse", "conditions":"Condições enviadas", "scheduled":"Agendado"}
SLOTS = """SELECT 1 FROM processes p JOIN demand d ON d.job_id=p.job_id
    WHERE p.worker_id=? AND p.stage='scheduled' AND d.starts<? AND d.ends>? AND p.id<>?"""
def items(value):
    return {unicodedata.normalize("NFKD",x.strip().casefold()).encode("ascii","ignore").decode()
            for x in value.split(",") if x.strip()}

def details(db, job_id):
    return db.execute("SELECT * FROM demand WHERE job_id=?",(job_id,)).fetchone()

def historical(db, company, worker):
    return db.execute("""SELECT 1 FROM processes p JOIN jobs j ON p.job_id=j.id
        WHERE j.company_id=? AND p.worker_id=? AND p.stage='completed'""",(company,worker)).fetchone()

def eligible(db, user_id, job, demand, ignore=0, strict=True):
    row = db.execute("""SELECT g.*,p.city,p.roles,p.skills FROM gig_profile g
        JOIN profiles p ON p.user_id=g.user_id WHERE g.user_id=? AND p.visible=1
        AND p.availability NOT IN ('Temporariamente indisponível','Não estou procurando emprego')""",(user_id,)).fetchone()
    if not row or not row[demand["mode"]] or demand["starts"]<=time.time():
        return None
    if strict and (not items(job["city"]) & items(row["city"]) or not items(job["title"]) & items(row["roles"])):
        return None
    if db.execute(SLOTS,(user_id,demand["ends"],demand["starts"],ignore)).fetchone():
        return None
    in_calendar = db.execute("""SELECT 1 FROM calendar WHERE user_id=? AND starts<=? AND ends>=?""",
                             (user_id,demand["starts"],demand["ends"])).fetchone()
    if not in_calendar and not (row["immediate"] and demand["starts"]<=time.time()+86400):
        return None
    return row

def score(job, demand, worker, normalize):
    needed=normalize(job["skills"])
    preferred=worker[dict(hour="hourly",day="daily",project="project")[demand["price_unit"]]]
    factors=[
        ("Função",35,bool(normalize(job["title"]) & normalize(worker["roles"]))),
        ("Competências",25,len(needed & normalize(worker["skills"]))/len(needed) if needed else 1),
        ("Cidade",15,bool(normalize(job["city"]) & normalize(worker["city"]))),
        ("Região de interesse",5,bool(normalize(demand["region"]) & normalize(worker["region"]))),
        ("Valor por "+UNITS[demand["price_unit"]].lower(),10,preferred==0 or job["salary"]>=preferred),
        ("Agenda disponível",10,1),
    ]
    return {"score":round(sum(weight*fit for _,weight,fit in factors)),
            "criteria":[{"name":name,"weight":weight,"points":round(weight*fit)} for name,weight,fit in factors]}

def notify(db,uid,text,job=None,kind="geral"):
    db.execute("INSERT INTO alerts(user_id,text,created,job_id,kind) VALUES (?,?,unixepoch(),?,?)",(uid,text,job,kind))
    if HOOK:
        HOOK(db,uid,text,kind)

def publish_alerts(db,job_id):
    job=db.execute("SELECT * FROM jobs WHERE id=?",(job_id,)).fetchone()
    demand=details(db,job_id)
    for candidate in db.execute("SELECT user_id FROM gig_profile WHERE radar=1").fetchall():
        uid=candidate["user_id"]
        if eligible(db,uid,job,demand):
            following=db.execute("SELECT 1 FROM following WHERE worker=? AND company=?",(uid,job["company_id"])).fetchone()
            label="Radar · Empresa acompanhada publicou" if following else "Radar · Nova demanda compatível"
            notify(db,uid,f"{label}: {job['title']}",job_id)

def badge_names(db, uid, public_review):
    names=[]
    for rule in db.execute("SELECT * FROM badge_rule WHERE enabled=1 ORDER BY rowid"):
        key,minimum,days=rule["key"],rule["minimum"],rule["days"]
        cutoff=int(time.time())-days*86400
        if key in ("verified","experience"):
            categories=(EVIDENCE[0],EVIDENCE[0]) if key=="verified" else EVIDENCE[1:3]
            total=db.execute("""SELECT count(DISTINCT category) FROM evidence WHERE owner=?
                AND status='approved' AND category IN (?,?) AND reviewed>=?""",(uid,*categories,cutoff)).fetchone()[0]
        elif key=="demanded":
            total=db.execute("""SELECT count(DISTINCT j.company_id) FROM processes p
                JOIN demand d ON d.job_id=p.job_id JOIN jobs j ON j.id=p.job_id
                JOIN gig_process g ON g.process_id=p.id WHERE p.worker_id=? AND p.stage='completed' AND d.ends>=?""",(uid,cutoff)).fetchone()[0]
        else:
            count=db.execute(f"""SELECT r.author,r.stars,r.praise FROM reviews r
                JOIN processes p ON p.id=r.process_id JOIN demand d ON d.job_id=p.job_id
                WHERE r.recipient=? AND d.ends>=? AND {public_review} AND r.author IN (SELECT user_id FROM companies)""",(uid,cutoff)).fetchall()
            if key=="super":
                total=len({r["author"] for r in count}) if count and sum(r["stars"] for r in count)/len(count)>=4.7 else 0
            else:
                tag="Pontual" if key=="punctual" else "Qualidade técnica"
                total=len({r["author"] for r in count if tag in r["praise"].split(",") and r["stars"]>=4})
        if total>=minimum:
            names.append(rule["label"])
    return names

def decode_evidence(data, field, require):
    mime=field(data,"mime")
    raw=field(data,"file",1_450_000)
    magics={"application/pdf":(b"%PDF-",),"image/png":(b"\x89PNG\r\n\x1a\n",),"image/jpeg":(b"\xff\xd8\xff",)}
    try:
        content=base64.b64decode(raw,validate=True)
    except (binascii.Error,ValueError):
        require(False,"Arquivo inválido.",400)
    require(mime in magics and content.startswith(magics[mime]) and len(content)<=1024*1024,
            "Use um PDF, PNG ou JPG de até 1 MB.",400)
    if mime=="application/pdf":
        require(not any(marker in content for marker in RISKY_PDF),"PDF com conteúdo ativo (scripts ou anexos) não é aceito. Gere o PDF novamente ou envie uma imagem.",400)
        require(b"%%EOF" in content[-2048:],"PDF incompleto ou corrompido.",400)
    if mime=="image/png":
        require(content.rstrip().endswith(b"IEND\xaeB`\x82"),"Imagem PNG incompleta ou corrompida.",400)
    if mime=="image/jpeg":
        require(content.rstrip(b"\x00").endswith(b"\xff\xd9"),"Imagem JPG incompleta ou corrompida.",400)
    return mime,content

def extend(db, base, user, public_review, rows, normalize, reputation):
    uid,role=user["id"],user["role"]
    base.update(modes=MODES, kinds=KINDS, units=UNITS, evidence_types=EVIDENCE, incident_types=INCIDENTS)
    if role=="admin":
        base["evidence"]=rows(db,"""SELECT e.id,e.category,e.title,e.status,e.reason,e.level,e.extracted,e.extracted_by,e.worker_confirmed,u.name
            FROM evidence e JOIN users u ON u.id=e.owner ORDER BY e.id DESC""")
        base["evidence_levels"]=LEVELS
        base["incidents"]=rows(db,"SELECT * FROM incident ORDER BY id DESC")
        base["badge_rules"]=rows(db,"SELECT * FROM badge_rule")
        return
    base["alerts"]=rows(db,"SELECT * FROM alerts WHERE user_id=? ORDER BY id DESC LIMIT 50",(uid,))
    company=role=="company"
    for p in base["processes"]:
        d=details(db,p["job_id"])
        if d:
            p["gig"]=dict(d)
            p["gig"].update(dict(db.execute("SELECT * FROM gig_process WHERE process_id=?",(p["id"],)).fetchone()))
            j=db.execute("SELECT salary,contract,description FROM jobs WHERE id=?",(p["job_id"],)).fetchone()
            p["gig"].update(dict(j))
            p["following"]=not company and bool(db.execute("SELECT 1 FROM following WHERE worker=? AND company=?",(uid,p["company_id"])).fetchone())
            p["incident"]=rows(db,"SELECT category,status,response FROM incident WHERE author=? AND process_id=?",(uid,p["id"]))
    gig_jobs=[]
    for job in base["jobs"]:
        demand=details(db,job["id"])
        if not demand:
            continue
        job["gig"]=dict(demand)
        if not company:
            worker=eligible(db,uid,job,demand,strict=False)
            job["match"]=score(job,demand,worker,normalize) if worker else None
            job["following"]=bool(db.execute("SELECT 1 FROM following WHERE worker=? AND company=?",(uid,job["company_id"])).fetchone())
            job["eligible"]=bool(worker)
        gig_jobs.append(job)
    if company:
        base["teams"]=rows(db,"SELECT id,name FROM team WHERE company=? ORDER BY name",(uid,))
        for team in base["teams"]:
            team["members"]=[r["worker"] for r in rows(db,"SELECT worker FROM team_member WHERE team=?",(team["id"],))]
        for candidate in base["talent"]:
            person=candidate["user_id"]
            candidate["worked"]=bool(historical(db,uid,person))
            candidate["badges"]=badge_names(db,person,public_review)
            candidate["freelance_reputation"]=reputation(db,person,mode="freelance")
            candidate["service_reputation"]=reputation(db,person,mode="service")
            candidate["gig_matches"]={}
            for job in gig_jobs:
                worker=eligible(db,person,job,job["gig"]) if job["open"] else None
                if worker:
                    candidate["gig_matches"][job["id"]]=score(job,job["gig"],worker,normalize)
        gig_processes=[p for p in base["processes"] if p.get("gig")]
        times=[p["gig"]["scheduled"]-details(db,p["job_id"])["created"] for p in gig_processes if p["gig"]["scheduled"]]
        base["dashboard"]={
            "Demandas abertas":sum(j["open"] and j["gig"]["starts"]>time.time() for j in gig_jobs),
            "Profissionais compatíveis":sum(bool(x["gig_matches"]) for x in base["talent"]),
            "Convites enviados":db.execute("""SELECT count(*) FROM alerts a JOIN jobs j ON j.id=a.job_id
                JOIN demand d ON d.job_id=j.id WHERE j.company_id=? AND a.text LIKE 'Convite para:%'""",(uid,)).fetchone()[0],
            "Trabalhos agendados":sum(p["stage"]=="scheduled" for p in gig_processes),
            "Trabalhos realizados":sum(p["stage"]=="completed" for p in gig_processes),
            "Tempo médio até agendar":f"{sum(times)/len(times)/3600:.1f} h" if times else "—",
            "Demandas preenchidas":f"{100*len({p['job_id'] for p in gig_processes if p['stage'] in ('scheduled','completed')})/len(gig_jobs):.0f}%" if gig_jobs else "—",
            "Recontratações confirmadas":sum(p["gig"]["source"] is not None and p["stage"] in ("scheduled","completed") for p in gig_processes),
            "Avaliações recebidas":reputation(db,uid,gigs_only=True)["count"],
        }
    else:
        configs=rows(db,"SELECT * FROM gig_profile WHERE user_id=?",(uid,))
        base["gig_profile"]=configs[0] if configs else {}
        base["calendar"]=rows(db,"SELECT id,starts,ends FROM calendar WHERE user_id=? AND ends>unixepoch() ORDER BY starts",(uid,))
        base["evidence"]=rows(db,"SELECT id,category,title,status,reason,level,extracted,extracted_by,worker_confirmed FROM evidence WHERE owner=? ORDER BY id DESC",(uid,))
        base["evidence_levels"]=LEVELS
        base["badges"]=badge_names(db,uid,public_review)
        base["freelance_reputation"]=reputation(db,uid,mode="freelance")
        base["service_reputation"]=reputation(db,uid,mode="service")
        base["by_role"]=rows(db,"""SELECT j.title,count(*) AS total FROM processes p JOIN jobs j ON j.id=p.job_id
            WHERE p.worker_id=? AND p.stage='completed' GROUP BY j.title ORDER BY total DESC""",(uid,))

def mutate(db,user,action,data,field,number,require,process):
    uid,role=user["id"],user["role"]
    company=role=="company"
    if action=="g_profile":
        require(role=="worker" and db.execute("SELECT 1 FROM profiles WHERE user_id=?",(uid,)).fetchone(),"Salve primeiro o perfil principal.")
        args=(uid,*(int(data.get(key) is True) for key in ("freelance","service","immediate","radar")),
              field(data,"region",160,False),number(data,"distance",0,500),
              *(number(data,key) for key in ("hourly","daily","project")),
              field(data,"portfolio",800,False),field(data,"references_note",800,False),field(data,"interests",250,False))
        db.execute("""INSERT INTO gig_profile VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET freelance=excluded.freelance,service=excluded.service,immediate=excluded.immediate,
          radar=excluded.radar,region=excluded.region,distance=excluded.distance,hourly=excluded.hourly,daily=excluded.daily,
          project=excluded.project,portfolio=excluded.portfolio,references_note=excluded.references_note,interests=excluded.interests""",args)
    elif action in ("g_slot","g_slot_remove"):
        require(role=="worker" and db.execute("SELECT 1 FROM profiles WHERE user_id=?",(uid,)).fetchone())
        if action=="g_slot_remove":
            require(db.execute("DELETE FROM calendar WHERE id=? AND user_id=?",(number(data,"id",1),uid)).rowcount)
        else:
            start=number(data,"starts",int(time.time())+1,4102444800)
            end=number(data,"ends",start+1,4102444800)
            db.execute("INSERT INTO calendar(user_id,starts,ends) VALUES (?,?,?)",(uid,start,end))
    elif action in ("g_job","g_rehire"):
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?",(uid,)).fetchone())
        start=number(data,"starts",int(time.time())+1,4102444800)
        end=number(data,"ends",start+1,4102444800)
        require(end-start<=7*86400,"O período por demanda deve ser de até sete dias.",400)
        source=None
        if action=="g_rehire":
            previous=process(db,user,data)
            source=previous["id"]
            original=details(db,previous["job_id"])
            require(original and previous["stage"]=="completed","Use uma experiência pontual concluída.")
            job=db.execute("SELECT * FROM jobs WHERE id=?",(previous["job_id"],)).fetchone()
            mode,unit,region,conditions=tuple(original[k] for k in ("mode","price_unit","region","conditions"))
            values=tuple(job[k] for k in ("title","city","skills","salary","contract","description"))
            require(eligible(db,previous["worker_id"],job,dict(mode=mode,starts=start,ends=end)),
                    "Profissional indisponível para esse horário ou modalidade.",409)
        else:
            mode,unit=field(data,"mode"),field(data,"price_unit")
            contract=field(data,"contract")
            require(mode in KINDS and contract in KINDS[mode] and unit in UNITS,"Confira modalidade e unidade de remuneração.",400)
            require(data.get("ack") is True,"Confirme que a modalidade será avaliada antes da contratação.",400)
            region,conditions=field(data,"region"),field(data,"conditions",1800)
            values=(field(data,"title"),field(data,"city"),field(data,"skills",500,False),number(data,"salary",1),contract,field(data,"description",2000))
        job_id=db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,contract,description,schedule,benefits,urgent)
            VALUES (?,?,?,?,?,?,?,'Consulte a agenda','',?)""",(uid,*values,int(start<=time.time()+86400))).lastrowid
        db.execute("INSERT INTO demand VALUES (?,?,?,?,?,?,?,?,?)",(job_id,mode,start,end,region,conditions,unit,int(time.time()),source))
        if action=="g_rehire":
            start_process(db,job_id,previous["worker_id"],"invited")
            notify(db,previous["worker_id"],"Convite para: "+job["title"],job_id)
        else:
            publish_alerts(db,job_id)
    elif action=="g_transition":
        entry=process(db,user,data)
        pid,stage=entry["id"],entry["stage"]
        demand=details(db,entry["job_id"])
        require(demand)
        job=db.execute("SELECT * FROM jobs WHERE id=?",(entry["job_id"],)).fetchone()
        dest=field(data,"stage")
        now=int(time.time())
        if dest=="closed":
            require(stage in ("invited","interested","conditions","scheduled"),"Esta etapa não pode ser cancelada.")
            require(not (stage=="scheduled" and now>=demand["ends"]),"Registre uma ocorrência após o horário do trabalho.")
            db.execute("UPDATE gig_process SET cancellation=? WHERE process_id=?",(field(data,"reason",500),pid))
            if stage=="scheduled":
                commerce.on_gig_cancel(db,pid,demand,company)
            if stage=="scheduled" and demand["starts"]>now:
                db.execute("UPDATE jobs SET open=1 WHERE id=?",(job["id"],))
                publish_alerts(db,job["id"])
        elif dest=="interested":
            require(role=="worker" and stage=="invited" and job["open"] and eligible(db,uid,job,demand,pid),"Convite ou agenda indisponível.",409)
        elif dest=="conditions":
            require(company and stage=="interested" and job["open"] and demand["starts"]>now)
        elif dest=="scheduled":
            require(role=="worker" and stage=="conditions" and job["open"] and eligible(db,uid,job,demand,pid,strict=False),"Oportunidade ou agenda indisponível.",409)
            db.execute("UPDATE gig_process SET scheduled=unixepoch() WHERE process_id=?",(pid,))
            commerce.on_gig_scheduled(db,pid,job,demand)
            db.execute("UPDATE jobs SET open=0 WHERE id=?",(job["id"],))
            for other in db.execute("SELECT id,worker_id FROM processes WHERE job_id=? AND id<>? AND stage IN ('invited','interested','conditions')",(job["id"],pid)).fetchall():
                db.execute("UPDATE processes SET stage='closed' WHERE id=?",(other["id"],))
                db.execute("UPDATE gig_process SET cancellation='Demanda preenchida' WHERE process_id=?",(other["id"],))
                notify(db,other["worker_id"],"Demanda preenchida: "+job["title"],job["id"])
        elif dest=="completed":
            require(stage=="scheduled" and now>=demand["ends"],"As partes podem confirmar após o término.",409)
            col="company_done" if company else "worker_done"
            require(db.execute(f"UPDATE gig_process SET {col}=1 WHERE process_id=? AND {col}=0",(pid,)).rowcount,
                    "Você já confirmou a realização.",409)
            flags=db.execute("SELECT company_done,worker_done FROM gig_process WHERE process_id=?",(pid,)).fetchone()
            if not all(flags):
                partner=entry["worker_id"] if company else entry["company_id"]
                notify(db,partner,"A outra parte confirmou a realização de "+job["title"],job["id"])
                return True
        else:
            require(False,"Transição inválida.",400)
        deadline=now+14*86400 if dest=="completed" else None
        db.execute("UPDATE processes SET stage=?,review_deadline=? WHERE id=?",(dest,deadline,pid))
        partner=entry["worker_id"] if company else entry["company_id"]
        status={"interested":"Interesse recebido","conditions":"Condições prontas para confirmar","scheduled":"Trabalho agendado",
                "closed":"Processo encerrado","completed":"Realização confirmada por ambos. Avalie a experiência"}
        notify(db,partner,status[dest]+": "+job["title"],job["id"])
    elif action=="g_follow":
        target=number(data,"id",1)
        require(role=="worker" and historical(db,target,uid),"Acompanhe empresas após concluir uma experiência.")
        if not db.execute("DELETE FROM following WHERE worker=? AND company=?",(uid,target)).rowcount:
            db.execute("INSERT INTO following VALUES (?,?)",(uid,target))
    elif action=="g_team":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?",(uid,)).fetchone())
        db.execute("INSERT INTO team(company,name) VALUES (?,?)",(uid,field(data,"name",80)))
    elif action=="g_member":
        tid,worker=number(data,"team",1),number(data,"worker",1)
        require(company and db.execute("SELECT 1 FROM team WHERE id=? AND company=?",(tid,uid)).fetchone() and historical(db,uid,worker))
        if not db.execute("DELETE FROM team_member WHERE team=? AND worker=?",(tid,worker)).rowcount:
            db.execute("INSERT INTO team_member VALUES (?,?)",(tid,worker))
    elif action=="g_incident":
        p=process(db,user,data)
        require(details(db,p["job_id"]))
        category=field(data,"category")
        require(category in INCIDENTS,"Categoria inválida.",400)
        require(category not in INCIDENTS[3:] or (company and p["stage"] in ("scheduled","completed")),
                "Esse registro é feito pela empresa após a confirmação do trabalho.",400)
        db.execute("INSERT INTO incident(process_id,author,category,body,created) VALUES (?,?,?,?,unixepoch())",
                   (p["id"],uid,category,field(data,"body",1500)))
        if category in INCIDENTS[3:]:
            commerce.dispute(db,p["id"],category+" · em análise pela Vook")
    elif action=="g_case":
        require(role=="admin")
        item=db.execute("SELECT * FROM incident WHERE id=?",(number(data,"id",1),)).fetchone()
        require(item and item["status"]=="pending")
        db.execute("UPDATE incident SET status='resolved',response=? WHERE id=?",(field(data,"response",1500),item["id"]))
        notify(db,item["author"],"O atendimento Vook respondeu seu registro.")
    elif action=="g_scan":
        require(role=="worker" and db.execute("SELECT 1 FROM profiles WHERE user_id=?",(uid,)).fetchone())
        require(data.get("ack") is True,"Confirme que ocultou os dados excedentes.",400)
        require(db.execute("SELECT count(*) FROM evidence WHERE owner=?",(uid,)).fetchone()[0]<10,"Limite de dez documentos.",409)
        category=field(data,"category")
        require(category in EVIDENCE,"Categoria inválida.",400)
        mime,content=decode_evidence(data,field,require)
        info={k:field(data,k,120,False) for k in ("funcao","empresa","periodo")}
        info={k:v for k,v in info.items() if v}
        origin=("Lido no aparelho pelo app e conferido pelo trabalhador" if data.get("ocr") is True else "Informado pelo trabalhador") if info else ""
        db.execute("""INSERT INTO evidence(owner,category,title,mime,payload,created,extracted,extracted_by,worker_confirmed)
            VALUES (?,?,?,?,?,unixepoch(),?,?,?)""",
                   (uid,category,field(data,"title",80),mime,content,__import__("json").dumps(info,ensure_ascii=False) if info else "",origin,1 if info else 0))
    elif action=="g_scan_confirm":
        doc=db.execute("SELECT * FROM evidence WHERE id=? AND owner=? AND status='approved' AND extracted<>''",(number(data,"id",1),uid)).fetchone()
        require(role=="worker" and doc,"Nada para confirmar.",404)
        require(data.get("confirm") in (True,False),"Confirme ou recuse os dados.",400)
        db.execute("UPDATE evidence SET worker_confirmed=? WHERE id=?",(1 if data.get("confirm") is True else -1,doc["id"]))
    elif action=="g_scan_remove":
        require(role=="worker" and db.execute("DELETE FROM evidence WHERE id=? AND owner=?",(number(data,"id",1),uid)).rowcount)
    elif action=="g_scan_review":
        require(role=="admin")
        decision=field(data,"decision")
        require(decision in ("approved","rejected"),"Decisão inválida.",400)
        doc=db.execute("SELECT owner FROM evidence WHERE id=? AND status='pending'",(number(data,"id",1),)).fetchone()
        require(doc)
        level=field(data,"level",20,False) or ("analisado" if decision=="approved" else "apresentado")
        require(level in LEVELS,"Nível inválido.",400)
        require(level!="autenticado" or data.get("source_checked") is True,"Autenticidade só é marcada após conferência na fonte emissora.",400)
        extracted={k:field(data,k,120,False) for k in ("funcao","empresa","periodo")}
        db.execute("UPDATE evidence SET status=?,reason=?,reviewed=unixepoch(),level=?,extracted=?,extracted_by='revisão manual',worker_confirmed=0,purge_after=? WHERE id=?",
                   (decision,field(data,"reason",300),level if decision=="approved" else "apresentado",
                    __import__("json").dumps({k:v for k,v in extracted.items() if v},ensure_ascii=False),
                    int(time.time())+30*86400 if decision=="rejected" else None,number(data,"id",1)))
        notify(db,doc["owner"],"Vook Scan · Uma evidência foi revisada. Confira os dados extraídos.",None,"scan")
    elif action=="g_badge":
        require(role=="admin")
        key=field(data,"key")
        floor={"verified":1,"experience":1,"demanded":4,"super":5,"punctual":3,"quality":3}
        require(key in floor,"Regra inválida.",400)
        db.execute("UPDATE badge_rule SET enabled=?,minimum=?,days=? WHERE key=?",
                   (int(data.get("enabled") is True),number(data,"minimum",floor[key],50),number(data,"days",1,730),key))
    elif action=="g_read":
        db.execute("UPDATE alerts SET seen=1 WHERE user_id=?",(uid,))
    else:
        return False
    return True

def start_process(db,job,worker,stage):
    pid=db.execute("INSERT INTO processes(job_id,worker_id,stage) VALUES (?,?,?)",(job,worker,stage)).lastrowid
    db.execute("INSERT INTO gig_process(process_id,created) VALUES (?,unixepoch())",(pid,))
