"""Pré-cadastro público, Programa Empresas Fundadoras (CRM simples) e Painel Estratégico do Fundador."""
import time
from datetime import datetime

import commerce

LEAD_STATUS = ("novo", "contatado", "reuniao", "proposta", "fundadora", "convertida", "perdida")
LEAD_EVENTS = ("contato", "reuniao", "proposta", "feedback", "beneficio", "nota")
MODALITIES = {"employment": "Vook Empregos", "freelance": "Vook Freelance", "service": "Vook Serviços"}
HIRED = "('hired','completed')"


def digits(value):
    return "".join(ch for ch in value if ch.isdigit())


def capture(db, data, field, number, require, source):
    """Pré-cadastro da landing page. Captura somente o necessário para o contato comercial."""
    kind = field(data, "kind")
    require(kind in ("company", "worker"), "Escolha empresa ou profissional.", 400)
    require(data.get("consent") is True, "É preciso concordar com a Política de Privacidade.", 400)
    email = field(data, "email", 254, False).lower()
    phone = digits(field(data, "phone", 30, False))
    require(email or phone, "Informe e-mail ou WhatsApp.", 400)
    require(not email or (email.count("@") == 1 and all(email.split("@")) and "." in email.split("@")[1]), "E-mail inválido.", 400)
    require(not phone or 10 <= len(phone) <= 13, "WhatsApp inválido. Use DDD + número.", 400)
    modalities = data.get("modalities") or []
    require(isinstance(modalities, list) and all(m in MODALITIES for m in modalities), "Modalidade inválida.", 400)
    values = dict(
        kind=kind, name=field(data, "name", 120), company=field(data, "company", 160, kind == "company"),
        email=email, phone=phone, city=field(data, "city", 120), segment=field(data, "segment", 120, False),
        roles=field(data, "roles", 300, False), modalities=",".join(modalities),
        hires_90d=number(data, "hires_90d", 0, 10000) if data.get("hires_90d") not in (None, "") else 0,
        needs=field(data, "needs", 1000, False), source=(source or "")[:200],
    )
    existing = db.execute("SELECT id FROM lead WHERE kind=? AND ((email<>'' AND email=?) OR (phone<>'' AND phone=?))",
                          (kind, email, phone)).fetchone()
    if existing:
        sets = ",".join(f"{k}=?" for k in values if k != "kind")
        db.execute(f"UPDATE lead SET {sets},updated=unixepoch() WHERE id=?", (*[v for k, v in values.items() if k != "kind"], existing["id"]))
        return existing["id"]
    cols = ",".join(values)
    return db.execute(f"INSERT INTO lead({cols},consent_at,created,updated) VALUES ({','.join('?'*len(values))},unixepoch(),unixepoch(),unixepoch())",
                      tuple(values.values())).lastrowid


def link_user(db, user_id, email):
    db.execute("UPDATE lead SET user_id=?,status=CASE WHEN status IN ('novo','contatado','reuniao','proposta') THEN 'convertida' ELSE status END,updated=unixepoch() WHERE email=? AND user_id IS NULL",
               (user_id, email))


def mutate(db, user, action, data, field, number, require):
    if user["role"] != "admin" or not action.startswith("l_"):
        return False
    uid = user["id"]
    lead = db.execute("SELECT * FROM lead WHERE id=?", (number(data, "id", 1),)).fetchone() if action != "l_create" else None
    require(action == "l_create" or lead, "Contato inexistente.", 404)
    if action == "l_create":
        data = {**data, "consent": True}
        return {"lead": capture(db, data, field, number, require, "cadastro manual")}
    if action == "l_status":
        status = field(data, "status")
        require(status in LEAD_STATUS, "Status inválido.", 400)
        founder = int(data.get("founder") is True or status == "fundadora")
        db.execute("UPDATE lead SET status=?,founder=?,updated=unixepoch() WHERE id=?", (status, founder, lead["id"]))
        db.execute("INSERT INTO lead_event(lead_id,kind,body,author,created) VALUES (?,?,?,?,unixepoch())",
                   (lead["id"], "status", f"{lead['status']} → {status}", uid))
    elif action == "l_event":
        kind = field(data, "kind")
        require(kind in LEAD_EVENTS, "Tipo de registro inválido.", 400)
        when = field(data, "at", 16, False)
        at = int(datetime.fromisoformat(when).timestamp()) if when else None
        db.execute("INSERT INTO lead_event(lead_id,kind,body,at,author,created) VALUES (?,?,?,?,?,unixepoch())",
                   (lead["id"], kind, field(data, "body", 2000), at, uid))
        db.execute("UPDATE lead SET updated=unixepoch() WHERE id=?", (lead["id"],))
    elif action == "l_link":
        account = db.execute("SELECT id FROM users WHERE email=? AND role=?", (field(data, "email", 254).lower(), lead["kind"])).fetchone()
        require(account, "Nenhuma conta com esse e-mail e tipo.", 404)
        db.execute("UPDATE lead SET user_id=?,updated=unixepoch() WHERE id=?", (account["id"], lead["id"]))
    elif action == "l_grant":
        require(lead["kind"] == "company" and lead["user_id"], "Vincule o contato a uma conta de empresa antes de liberar benefícios.", 409)
        require(db.execute("SELECT 1 FROM companies WHERE user_id=?", (lead["user_id"],)).fetchone(), "A empresa precisa completar o cadastro.", 409)
        product = field(data, "product")
        require(product in commerce.PRODUCTS, "Produto inválido.", 400)
        quantity = number(data, "quantity", 1, 1000)
        days = number(data, "days", 1, 3650)
        aid = commerce.create_agreement(db, lead["user_id"], product, "cortesia", quantity, 0, uid,
                                        "Programa Empresas Fundadoras · " + field(data, "note", 300, False), days)
        commerce.activate(db, aid, uid)
        db.execute("INSERT INTO lead_event(lead_id,kind,body,author,created) VALUES (?,?,?,?,unixepoch())",
                   (lead["id"], "beneficio", f"{quantity} crédito(s) {commerce.PRODUCTS[product][0]} por {days} dias (compromisso #{aid})", uid))
        db.execute("UPDATE lead SET founder=1,status=CASE WHEN status IN ('convertida') THEN status ELSE 'fundadora' END,updated=unixepoch() WHERE id=?", (lead["id"],))
    else:
        return False
    return True


def leads(db):
    items = [dict(r) for r in db.execute("SELECT * FROM lead ORDER BY updated DESC LIMIT 500")]
    for item in items:
        item["events"] = [dict(r) for r in db.execute("SELECT kind,body,at,created FROM lead_event WHERE lead_id=? ORDER BY id DESC", (item["id"],))]
    total = len(items)
    converted = sum(1 for i in items if i["user_id"])
    funnel = {s: sum(1 for i in items if i["status"] == s) for s in LEAD_STATUS}
    return {"items": items, "funnel": funnel, "conversion": f"{100*converted/total:.0f}%" if total else "—", "statuses": LEAD_STATUS, "event_kinds": LEAD_EVENTS}


# ---------------------------------------------------------------- Painel do fundador
def parse_day(value, end=False):
    if not value:
        return None
    try:
        return int(datetime.fromisoformat(value).timestamp()) + (86399 if end else 0)
    except ValueError:
        return None


def founder(db, query):
    start = parse_day(query.get("from")) or 0
    end = parse_day(query.get("to"), True) or 4102444800
    city = (query.get("city") or "").strip()
    segment = (query.get("segment") or "").strip()
    role = (query.get("role") or "").strip()
    modality = query.get("modality") or ""
    company_id = int(query.get("company") or 0) if str(query.get("company") or "0").isdigit() else 0

    # Filtros sobre vagas/processos (cidade, empresa, setor, profissão, modalidade)
    jf, ja = ["j.created BETWEEN ? AND ?"], [start, end]
    if city:
        jf.append("j.city=? COLLATE NOCASE"); ja.append(city)
    if company_id:
        jf.append("j.company_id=?"); ja.append(company_id)
    if segment:
        jf.append("c.segment=?"); ja.append(segment)
    if role:
        jf.append("j.title=? COLLATE NOCASE"); ja.append(role)
    if modality == "employment":
        jf.append("d.job_id IS NULL")
    elif modality in ("freelance", "service"):
        jf.append("d.mode=?"); ja.append(modality)
    jw = " AND ".join(jf)
    base = "FROM jobs j JOIN companies c ON c.user_id=j.company_id LEFT JOIN demand d ON d.job_id=j.id"
    one = lambda sql, args=(): db.execute(sql, args).fetchone()[0]

    cf, ca = ["u.created BETWEEN ? AND ?"], [start, end]
    if city:
        cf.append("c.city=? COLLATE NOCASE"); ca.append(city)
    if segment:
        cf.append("c.segment=?"); ca.append(segment)
    cw = " AND ".join(cf)

    published = one(f"SELECT count(*) {base} WHERE {jw}", ja)
    filled = one(f"""SELECT count(DISTINCT j.id) {base} JOIN processes p ON p.job_id=j.id WHERE {jw}
        AND p.stage IN ('hired','completed','scheduled')""", ja)
    hires = one(f"SELECT count(*) {base} JOIN processes p ON p.job_id=j.id WHERE {jw} AND d.job_id IS NULL AND p.stage IN {HIRED}", ja)
    services = one(f"SELECT count(*) {base} JOIN processes p ON p.job_id=j.id WHERE {jw} AND d.mode='service' AND p.stage IN ('scheduled','completed')", ja)
    dailies = one(f"""SELECT COALESCE(sum(b.quantity),0) {base} JOIN processes p ON p.job_id=j.id JOIN billable b ON b.process_id=p.id
        WHERE {jw} AND d.mode='freelance' AND b.status<>'cancelled'""", ja)
    times = [r[0] for r in db.execute(f"SELECT p.hired_at-j.created {base} JOIN processes p ON p.job_id=j.id WHERE {jw} AND p.hired_at IS NOT NULL", ja)]
    applications = one(f"SELECT count(*) {base} JOIN processes p ON p.job_id=j.id WHERE {jw}", ja)
    converted = one(f"SELECT count(*) {base} JOIN processes p ON p.job_id=j.id WHERE {jw} AND p.stage IN ('hired','completed','scheduled')", ja)

    active = one(f"""SELECT count(DISTINCT j.company_id) {base} WHERE {jw}""", ja)
    paying = one("SELECT count(DISTINCT company_id) FROM charge WHERE status='paid' AND paid_at BETWEEN ? AND ?" + (" AND company_id=?" if company_id else ""),
                 (start, end, company_id) if company_id else (start, end))
    repeat = one("""SELECT count(*) FROM (SELECT company_id FROM billable WHERE status IN ('billable','covered') AND created BETWEEN ? AND ?
        GROUP BY company_id HAVING count(DISTINCT strftime('%Y-%m',created,'unixepoch'))>=2 OR count(*)>=2)""", (start, end))
    buyers = one("SELECT count(DISTINCT company_id) FROM billable WHERE status IN ('billable','covered') AND created BETWEEN ? AND ?", (start, end))

    finance = commerce.finance_summary(db, start, end)
    revenue_cents = db.execute("SELECT COALESCE(sum(amount_cents),0),count(*) FROM charge WHERE status='paid' AND paid_at BETWEEN ? AND ?", (start, end)).fetchone()
    first = db.execute("SELECT min(paid_at) FROM charge WHERE status='paid' AND paid_at BETWEEN ? AND ?", (start, end)).fetchone()[0]
    months = max(1, round(((min(end, time.time()) - (first or start or time.time())) / (30 * 86400)) + 0.5)) if revenue_cents[1] else 1

    # Custos lançados no período (mês AAAA-MM) para custo por contratação e margem por modalidade.
    month_from = datetime.fromtimestamp(start).strftime("%Y-%m") if start else "0000-00"
    month_to = datetime.fromtimestamp(min(end, 4102444799)).strftime("%Y-%m")
    costs = {m: one("SELECT COALESCE(sum(amount_cents),0) FROM cost_entry WHERE modality=? AND month BETWEEN ? AND ?", (m, month_from, month_to))
             for m in ("employment", "freelance", "service", "geral")}
    revenue_by = {m: one("""SELECT COALESCE(sum(l.amount_cents),0) FROM charge_line l JOIN charge c ON c.id=l.charge_id
        WHERE c.status='paid' AND c.paid_at BETWEEN ? AND ? AND l.product IN (%s)""" % ",".join("'%s'" % p for p, v in commerce.PRODUCTS.items() if v[1] == m),
                      (start, end)) for m in MODALITIES}
    confirmed = hires + services + one(f"SELECT count(*) {base} JOIN processes p ON p.job_id=j.id WHERE {jw} AND d.mode='freelance' AND p.stage IN ('scheduled','completed')", ja)
    total_cost = sum(costs.values())

    profiles_where = ["u.created BETWEEN ? AND ?"]
    pa = [start, end]
    if city:
        profiles_where.append("p.city=? COLLATE NOCASE"); pa.append(city)
    if role:
        profiles_where.append("(','||replace(lower(p.roles),', ',',')||',') LIKE ?"); pa.append("%," + role.lower() + ",%")
    pw = " AND ".join(profiles_where)
    kpis = {
        "Empresas cadastradas": one(f"SELECT count(*) FROM companies c JOIN users u ON u.id=c.user_id WHERE {cw}", ca),
        "Empresas ativas (publicaram no período)": active,
        "Empresas pagantes": paying,
        "Profissionais cadastrados": one(f"SELECT count(*) FROM profiles p JOIN users u ON u.id=p.user_id WHERE {pw}", pa),
        "Profissionais disponíveis": one(f"""SELECT count(*) FROM profiles p JOIN users u ON u.id=p.user_id WHERE {pw} AND p.visible=1
            AND p.availability IN ('Disponível imediatamente','Disponível somente para trabalhos extras','Disponível a partir de uma data específica')""", pa),
        "Vagas e demandas publicadas": published,
        "Vagas e demandas preenchidas": filled,
        "Contratações efetivadas (Empregos)": hires,
        "Serviços confirmados": services,
        "Diárias freelancers": dailies,
        "Tempo médio até contratar": f"{sum(times)/len(times)/86400:.1f} dias" if times else "—",
        "Receita mensal média": commerce.brl(revenue_cents[0] // months),
        "Ticket médio": finance["Ticket médio"],
        "Taxa de conversão (seleção → contratação)": f"{100*converted/applications:.0f}%" if applications else "—",
        "Taxa de recompra": f"{100*repeat/buyers:.0f}%" if buyers else "—",
        "Solicitações de reposição": one("SELECT count(*) FROM guarantee WHERE requested BETWEEN ? AND ?", (start, end)),
        "Custo operacional por contratação": commerce.brl(total_cost // confirmed) if confirmed and total_cost else "—",
    }
    margin = {}
    for m, label in MODALITIES.items():
        rev, cost = revenue_by[m], costs[m]
        margin[label] = {"receita": commerce.brl(rev), "custos": commerce.brl(cost), "margem": commerce.brl(rev - cost),
                         "percentual": f"{100*(rev-cost)/rev:.0f}%" if rev else "—"}
    return {"kpis": kpis, "margin": margin, "unallocated_cost": commerce.brl(costs["geral"]),
            "filters": {"cities": [r[0] for r in db.execute("SELECT DISTINCT city FROM jobs UNION SELECT DISTINCT city FROM companies ORDER BY 1")],
                        "segments": [r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='segment' ORDER BY label")],
                        "companies": [[r[0], r[1]] for r in db.execute("SELECT c.user_id,u.name FROM companies c JOIN users u ON u.id=c.user_id ORDER BY u.name")],
                        "modalities": MODALITIES}}
