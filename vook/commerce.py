"""Vook Contrata, Freelance e Serviços: preços configuráveis, compromissos, eventos faturáveis,
cobranças manuais, pagamentos e Garantia Vook. Valores sempre em centavos inteiros.

Regras centrais
- Trabalhadores nunca pagam. Somente empresas.
- Preço é registrado no evento no momento da contratação (sem alteração retroativa).
- Um processo gera no máximo um evento faturável (UNIQUE) e cada evento entra em no máximo uma cobrança.
- Nenhum provedor de cobrança é acionado: pagamentos são registrados manualmente (Pix, boleto etc.).
"""
import json
import time
from datetime import date, datetime

DAY = 86400
PRODUCTS = {
    "contrata": ("Vook Contrata · contratação efetivada", "employment"),
    "freelance_diaria": ("Vook Freelance · diária confirmada", "freelance"),
    "freelance_assinatura": ("Vook Freelance · assinatura mensal", "freelance"),
    "freelance_extra": ("Vook Freelance · confirmação excedente", "freelance"),
    "servicos_conexao": ("Vook Serviços · conexão confirmada", "service"),
}
EVENT_PRODUCT = {"employment": "contrata", "freelance": "freelance_diaria", "service": "servicos_conexao"}
PREPAID = ("pacote", "assinatura", "cortesia")
CONSUMING = ("pending", "billable", "covered", "disputed")
GUARANTEE_REASONS = ("Pedido de demissão", "Não adaptação à função", "Abandono ou faltas recorrentes",
                     "Desligamento por desempenho", "Outro motivo compatível com as condições")
METHODS = ("pix", "boleto", "transferencia", "cartao", "dinheiro", "outro")

DEFAULT_SETTINGS = {
    "commercial_terms_version": "2026-11-27",
    "guarantee_days": "30",
    "guarantee_replacements": "1",
    "guarantee_on_courtesy": "0",
    "gig_free_cancel_hours": "24",
    "invoice_due_days": "5",
    "subscription_days": "30",
    "pix_key": "",
    "pix_holder": "",
    "payment_instructions": "Pagamento por Pix ou transferência. Envie o comprovante para a equipe Vook informando o número da cobrança.",
    "billing_provider": "manual",
    "company_trade_name": "Vook",
    "company_legal_name": "",
    "company_cnpj": "45.544.215/0001-01",
    "company_address": "",
    "privacy_email": "",
    "support_email": "",
    "support_whatsapp": "",
}

# Hipóteses comerciais de lançamento (editáveis pela administração; aqui apenas como carga inicial).
SEED_PRICES = [
    ("contrata", 1, 1, 109000, 0, 0, "Contratação avulsa"),
    ("contrata", 2, 4, 89000, 0, 0, "Pacote 2 a 4 contratações"),
    ("contrata", 5, 9, 79000, 0, 0, "Pacote 5 a 9 contratações"),
    ("contrata", 10, 19, 69000, 0, 0, "Pacote 10 a 19 contratações"),
    ("contrata", 20, None, 59000, 0, 1, "20 ou mais: condições negociáveis, a partir de"),
    ("freelance_diaria", 1, None, 1990, 0, 0, "Por profissional confirmado por diária"),
    ("freelance_assinatura", 1, 1, 19900, 15, 0, "Assinatura mensal com 15 confirmações elegíveis"),
    ("freelance_extra", 1, None, 1990, 0, 0, "Confirmação além da franquia da assinatura"),
    ("servicos_conexao", 1, None, 2990, 0, 0, "Por conexão comercial confirmada"),
]


def now():
    return int(time.time())


def brl(cents):
    return "R$ " + f"{cents/100:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


# ---------------------------------------------------------------- configuração e preços
def seed(db):
    for key, value in DEFAULT_SETTINGS.items():
        db.execute("INSERT OR IGNORE INTO setting(key,value,updated) VALUES (?,?,unixepoch())", (key, value))
    if not db.execute("SELECT 1 FROM price_rule").fetchone():
        db.executemany("""INSERT INTO price_rule(product,min_qty,max_qty,unit_cents,included,negotiable,valid_from,note,created)
            VALUES (?,?,?,?,?,?,0,?,unixepoch())""", SEED_PRICES)


def setting(db, key):
    row = db.execute("SELECT value FROM setting WHERE key=?", (key,)).fetchone()
    return row[0] if row else DEFAULT_SETTINGS.get(key, "")


def setting_int(db, key):
    try:
        return int(setting(db, key))
    except ValueError:
        return int(DEFAULT_SETTINGS[key])


def set_setting(db, key, value, author):
    old = setting(db, key)
    if old == value:
        return
    db.execute("INSERT INTO setting(key,value,updated_by,updated) VALUES (?,?,?,unixepoch()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated=excluded.updated",
               (key, value, author))
    db.execute("INSERT INTO setting_history(key,old,new,author,created) VALUES (?,?,?,?,unixepoch())", (key, old, value, author))


def rules(db, at=None):
    at = at or now()
    return [dict(r) for r in db.execute("""SELECT * FROM price_rule WHERE valid_from<=? AND (valid_to IS NULL OR valid_to>?)
        ORDER BY product,min_qty""", (at, at))]


def rule(db, product, quantity=1, at=None):
    at = at or now()
    return db.execute("""SELECT * FROM price_rule WHERE product=? AND min_qty<=? AND (max_qty IS NULL OR max_qty>=?)
        AND valid_from<=? AND (valid_to IS NULL OR valid_to>?) ORDER BY valid_from DESC LIMIT 1""",
                      (product, quantity, quantity, at, at)).fetchone()


def change_rule(db, data, author, field, number, require):
    """Nova vigência de preço. A regra anterior é encerrada e permanece no histórico."""
    product = field(data, "product")
    require(product in PRODUCTS, "Produto inválido.", 400)
    unit = number(data, "unit_cents", 0, 100_000_000)
    included = number(data, "included", 0, 10000) if data.get("included") not in (None, "") else 0
    min_qty = number(data, "min_qty", 1, 100000) if data.get("min_qty") not in (None, "") else 1
    max_qty = number(data, "max_qty", min_qty, 100000) if data.get("max_qty") not in (None, "") else None
    start = number(data, "valid_from", 0, 4102444800) if data.get("valid_from") not in (None, "") else now()
    current = db.execute("""SELECT id FROM price_rule WHERE product=? AND min_qty=? AND max_qty IS ? AND valid_to IS NULL""",
                         (product, min_qty, max_qty)).fetchone()
    if current:
        db.execute("UPDATE price_rule SET valid_to=? WHERE id=?", (start, current["id"]))
    db.execute("""INSERT INTO price_rule(product,min_qty,max_qty,unit_cents,included,negotiable,valid_from,note,author,created)
        VALUES (?,?,?,?,?,?,?,?,?,unixepoch())""",
               (product, min_qty, max_qty, unit, included, int(data.get("negotiable") is True), start,
                field(data, "note", 200, False), author))


# ---------------------------------------------------------------- aceite das condições comerciais
def terms_accepted(db, company_id):
    row = db.execute("SELECT commercial_version FROM companies WHERE user_id=?", (company_id,)).fetchone()
    return bool(row) and row[0] == setting(db, "commercial_terms_version")


def accept_terms(db, company_id):
    db.execute("UPDATE companies SET commercial_version=?,commercial_at=unixepoch() WHERE user_id=?",
               (setting(db, "commercial_terms_version"), company_id))


# ---------------------------------------------------------------- compromissos (pacotes, assinaturas, negociados, cortesias)
def expire(db):
    t = now()
    db.execute("UPDATE agreement SET status='expired' WHERE status='active' AND period_end IS NOT NULL AND period_end<?", (t,))
    db.execute("UPDATE guarantee SET status='expired',closed=? WHERE status IN ('active','rejected') AND ends<?", (t, t))


def consumed(db, agreement_id):
    return db.execute(f"SELECT COALESCE(sum(quantity),0) FROM billable WHERE agreement_id=? AND status IN {CONSUMING}",
                      (agreement_id,)).fetchone()[0]


def coverage(db, company, product, quantity, at=None):
    """Escolhe como o evento será precificado: (agreement_id, unit_cents, prepaid, motivo)."""
    at = at or now()
    accepted = ("freelance_diaria", "freelance_assinatura") if product == "freelance_diaria" else (product,)
    order = {"cortesia": 0, "pacote": 1, "assinatura": 1, "negociado": 2}
    found = db.execute(f"""SELECT * FROM agreement WHERE company_id=? AND status='active' AND product IN ({','.join('?'*len(accepted))})
        AND (period_start IS NULL OR period_start<=?) AND (period_end IS NULL OR period_end>=?) ORDER BY id""",
                       (company, *accepted, at, at)).fetchall()
    subscription_full = False
    for item in sorted(found, key=lambda a: order[a["kind"]]):
        unlimited = item["kind"] == "negociado" and item["quantity"] == 0
        if unlimited or consumed(db, item["id"]) + quantity <= item["quantity"]:
            return item["id"], item["unit_cents"], item["kind"] in PREPAID, f"{item['kind'].capitalize()} #{item['id']}"
        if item["kind"] == "assinatura":
            subscription_full = item
    if subscription_full:
        extra = subscription_full["extra_cents"]
        if extra is None:
            extra = rule(db, "freelance_extra", 1, at)["unit_cents"]
        return None, extra, False, f"Excedente da assinatura #{subscription_full['id']}"
    current = rule(db, product, 1, at)
    return None, current["unit_cents"] if current else 0, False, "Tabela vigente (avulso)"


def activate(db, agreement_id, actor):
    a = db.execute("SELECT * FROM agreement WHERE id=?", (agreement_id,)).fetchone()
    db.execute("UPDATE agreement SET status='active',accepted_by=?,accepted_at=unixepoch() WHERE id=?", (actor, agreement_id))
    payable = a["total_cents"] - a["discount_cents"]
    if payable > 0:
        charge_id = new_charge(db, a["company_id"], "agreement",
                               f"{PRODUCTS[a['product']][0]} · {a['kind']} #{a['id']}", payable, f"agreement:{a['id']}", actor)
        db.execute("INSERT INTO charge_line(charge_id,product,description,amount_cents,agreement_id) VALUES (?,?,?,?,?)",
                   (charge_id, a["product"], f"{a['kind'].capitalize()} · {a['quantity'] or 'sem limite'} × {brl(a['unit_cents'])}"
                    + (f" (desconto {brl(a['discount_cents'])})" if a["discount_cents"] else ""), payable, a["id"]))


def create_agreement(db, company, product, kind, quantity, unit, author, terms, days=None, coupon=None, discount=0, renewal=None):
    start = now()
    end = start + days * DAY if days else None
    total = unit * quantity if kind == "pacote" else unit if kind == "assinatura" else 0
    extra = rule(db, "freelance_extra")["unit_cents"] if kind == "assinatura" else None
    return db.execute("""INSERT INTO agreement(company_id,product,kind,quantity,unit_cents,total_cents,discount_cents,extra_cents,
        period_start,period_end,terms,coupon,author,created,renewal_of) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,unixepoch(),?)""",
                      (company, product, kind, quantity, unit, total, min(discount, total), extra, start, end, terms, coupon,
                       author, renewal)).lastrowid


# ---------------------------------------------------------------- eventos faturáveis
def on_hire(db, process_id, job, actor):
    """Empregos: contratação confirmada. O valor fica registrado; a cobrança depende da confirmação de início."""
    if job["replacement_of"]:
        db.execute("""INSERT INTO billable(company_id,product,process_id,unit_cents,status,reason,created)
            VALUES (?,?,?,0,'waived',?,unixepoch())""", (job["company_id"], "contrata", process_id, f"Reposição · garantia #{job['replacement_of']}"))
        db.execute("UPDATE guarantee SET replacement_process=? WHERE id=?", (process_id, job["replacement_of"]))
        return
    agreement, unit, _, reason = coverage(db, job["company_id"], "contrata", 1)
    db.execute("""INSERT INTO billable(company_id,product,process_id,agreement_id,unit_cents,status,reason,created)
        VALUES (?,?,?,?,?,'pending',?,unixepoch())""", (job["company_id"], "contrata", process_id, agreement, unit, reason))


def on_start(db, process_id):
    """Início efetivo confirmado: evento passa a faturável/coberto e a garantia começa a contar."""
    event = db.execute("SELECT * FROM billable WHERE process_id=?", (process_id,)).fetchone()
    if not event:
        return
    t = now()
    if event["status"] == "pending":
        prepaid = event["agreement_id"] and db.execute("SELECT kind FROM agreement WHERE id=?", (event["agreement_id"],)).fetchone()[0] in PREPAID
        db.execute("UPDATE billable SET status=?,confirmed=? WHERE id=?", ("covered" if prepaid else "billable", t, event["id"]))
        courtesy = event["unit_cents"] == 0
        if not courtesy or setting(db, "guarantee_on_courtesy") == "1":
            db.execute("""INSERT OR IGNORE INTO guarantee(process_id,billable_id,company_id,started,ends,replacements)
                VALUES (?,?,?,?,?,?)""", (process_id, event["id"], event["company_id"], t,
                                          t + setting_int(db, "guarantee_days") * DAY, setting_int(db, "guarantee_replacements")))
    elif event["status"] == "waived":
        db.execute("UPDATE billable SET confirmed=? WHERE id=? AND confirmed IS NULL", (t, event["id"]))
        db.execute("UPDATE guarantee SET status='used',closed=? WHERE replacement_process=? AND status='approved'", (t, process_id))


def cancel_event(db, process_id, reason):
    db.execute("UPDATE billable SET status='cancelled',reason=? WHERE process_id=? AND status IN ('pending','billable','covered','disputed') AND charge_id IS NULL",
               (reason, process_id))


def gig_days(demand):
    if demand["mode"] != "freelance":
        return 1
    return max(1, -(-(demand["ends"] - demand["starts"]) // DAY))


def on_gig_scheduled(db, process_id, job, demand):
    product = EVENT_PRODUCT[demand["mode"]]
    quantity = gig_days(demand)
    agreement, unit, prepaid, reason = coverage(db, job["company_id"], product, quantity)
    db.execute("""INSERT INTO billable(company_id,product,process_id,agreement_id,quantity,unit_cents,status,reason,created,confirmed)
        VALUES (?,?,?,?,?,?,?,?,unixepoch(),unixepoch())
        ON CONFLICT(process_id) DO UPDATE SET agreement_id=excluded.agreement_id,quantity=excluded.quantity,unit_cents=excluded.unit_cents,
        status=excluded.status,reason=excluded.reason,confirmed=excluded.confirmed WHERE billable.charge_id IS NULL""",
               (job["company_id"], product, process_id, agreement, quantity, unit, "covered" if prepaid else "billable", reason))


def on_gig_cancel(db, process_id, demand, by_company):
    """Cancelamento após confirmação. Profissional cancelou: sem cobrança. Empresa cancelou com antecedência mínima: sem cobrança.
    Empresa cancelou tarde: a cobrança é mantida (regra informada antes da confirmação)."""
    hours = setting_int(db, "gig_free_cancel_hours")
    if not by_company:
        cancel_event(db, process_id, "Cancelado pelo profissional")
    elif demand["starts"] - now() >= hours * 3600:
        cancel_event(db, process_id, f"Cancelado pela empresa com mais de {hours} h de antecedência")
    else:
        db.execute("UPDATE billable SET reason=? WHERE process_id=? AND charge_id IS NULL",
                   (f"Cancelamento tardio pela empresa (menos de {hours} h)", process_id))


def dispute(db, process_id, reason):
    db.execute("UPDATE billable SET status='disputed',reason=? WHERE process_id=? AND status IN ('billable','covered','pending') AND charge_id IS NULL",
               (reason, process_id))


# ---------------------------------------------------------------- cobranças e pagamentos
def new_charge(db, company, kind, description, amount, idempotency, author):
    due = now() + setting_int(db, "invoice_due_days") * DAY
    return db.execute("""INSERT INTO charge(company_id,kind,description,amount_cents,due,idempotency,author,created)
        VALUES (?,?,?,?,?,?,?,unixepoch())""", (company, kind, description, amount, due, idempotency, author)).lastrowid


def realized(db, event):
    if event["product"] == "contrata":
        return event["confirmed"] is not None
    starts = db.execute("SELECT d.starts FROM processes p JOIN demand d ON d.job_id=p.job_id WHERE p.id=?", (event["process_id"],)).fetchone()
    return bool(starts) and starts[0] <= now()


def close_invoices(db, author, company=None):
    """Consolida eventos faturáveis ainda não cobrados em uma cobrança por empresa. Idempotente."""
    created = []
    query = "SELECT * FROM billable WHERE status='billable' AND charge_id IS NULL" + (" AND company_id=?" if company else "") + " ORDER BY id"
    pending = {}
    for event in db.execute(query, (company,) if company else ()).fetchall():
        if realized(db, event) and event["unit_cents"] * event["quantity"] > 0:
            pending.setdefault(event["company_id"], []).append(event)
    for company_id, events in pending.items():
        total = sum(e["unit_cents"] * e["quantity"] for e in events)
        key = "events:" + str(company_id) + ":" + ",".join(str(e["id"]) for e in events)
        charge_id = new_charge(db, company_id, "events", f"Fatura de uso · {len(events)} evento(s)", total, key, author)
        for e in events:
            title = db.execute("SELECT j.title FROM processes p JOIN jobs j ON j.id=p.job_id WHERE p.id=?", (e["process_id"],)).fetchone()[0]
            db.execute("INSERT INTO charge_line(charge_id,product,description,amount_cents,billable_id) VALUES (?,?,?,?,?)",
                       (charge_id, e["product"], f"{PRODUCTS[e['product']][0]} · {title} · {e['quantity']} × {brl(e['unit_cents'])}",
                        e["unit_cents"] * e["quantity"], e["id"]))
            db.execute("UPDATE billable SET charge_id=? WHERE id=?", (charge_id, e["id"]))
        created.append(charge_id)
    return created


def record_payment(db, data, author, field, number, require):
    charge = db.execute("SELECT * FROM charge WHERE id=?", (number(data, "charge", 1),)).fetchone()
    require(charge and charge["status"] == "pending", "Cobrança inexistente ou já encerrada.", 409)
    amount = number(data, "amount_cents", 1, 100_000_000)
    require(amount <= charge["amount_cents"] - charge["paid_cents"], "Valor maior que o saldo em aberto.", 400)
    method = field(data, "method")
    require(method in METHODS, "Meio de pagamento inválido.", 400)
    received = field(data, "received", 10)
    try:
        received_ts = int(datetime.fromisoformat(received).timestamp())
    except ValueError:
        require(False, "Data de recebimento inválida.", 400)
    require(received_ts <= now() + DAY, "A data de recebimento não pode estar no futuro.", 400)
    db.execute("INSERT INTO payment(charge_id,amount_cents,method,received,reference,author,created) VALUES (?,?,?,?,?,?,unixepoch())",
               (charge["id"], amount, method, received_ts, field(data, "reference", 120), author))
    paid = charge["paid_cents"] + amount
    db.execute("UPDATE charge SET paid_cents=?,status=CASE WHEN ?>=amount_cents THEN 'paid' ELSE status END,paid_at=CASE WHEN ?>=amount_cents THEN unixepoch() ELSE paid_at END WHERE id=?",
               (paid, paid, paid, charge["id"]))
    return charge


def charge_paid(db, charge_id):
    row = db.execute("SELECT status FROM charge WHERE id=?", (charge_id,)).fetchone()
    return bool(row) and row[0] == "paid"


def event_paid(db, event):
    if event["status"] == "covered" and event["agreement_id"]:
        line = db.execute("SELECT charge_id FROM charge_line WHERE agreement_id=?", (event["agreement_id"],)).fetchone()
        return bool(line) and charge_paid(db, line[0])
    return bool(event["charge_id"]) and charge_paid(db, event["charge_id"])


# ---------------------------------------------------------------- leituras
def money_rows(db, sql, args=()):
    return [dict(r) for r in db.execute(sql, args)]


def agreements_with_usage(db, where, args):
    items = money_rows(db, "SELECT * FROM agreement WHERE " + where + " ORDER BY id DESC", args)
    for a in items:
        a["used"] = consumed(db, a["id"])
        a["remaining"] = max(0, a["quantity"] - a["used"]) if a["quantity"] else None
    return items


def charges(db, where, args):
    items = money_rows(db, "SELECT c.*,u.name AS company FROM charge c JOIN users u ON u.id=c.company_id WHERE " + where + " ORDER BY c.id DESC", args)
    t = now()
    for c in items:
        c["lines"] = money_rows(db, "SELECT product,description,amount_cents FROM charge_line WHERE charge_id=?", (c["id"],))
        c["payments"] = money_rows(db, "SELECT amount_cents,method,received,reference FROM payment WHERE charge_id=? ORDER BY id", (c["id"],))
        c["overdue"] = c["status"] == "pending" and c["due"] < t
    return items


def events(db, where, args):
    return money_rows(db, """SELECT b.*,j.title,w.name AS worker,u.name AS company FROM billable b JOIN processes p ON p.id=b.process_id
        JOIN jobs j ON j.id=p.job_id JOIN users w ON w.id=p.worker_id JOIN users u ON u.id=b.company_id WHERE """ + where + " ORDER BY b.id DESC", args)


def guarantees(db, where, args):
    items = money_rows(db, """SELECT g.*,j.title,w.name AS worker,u.name AS company FROM guarantee g JOIN processes p ON p.id=g.process_id
        JOIN jobs j ON j.id=p.job_id JOIN users w ON w.id=p.worker_id JOIN users u ON u.id=g.company_id WHERE """ + where + " ORDER BY g.id DESC", args)
    for g in items:
        event = db.execute("SELECT * FROM billable WHERE id=?", (g["billable_id"],)).fetchone()
        g["paid"] = event_paid(db, event)
    return items


def public_prices(db):
    return [{**r, "label": PRODUCTS[r["product"]][0]} for r in rules(db)]


def company_view(db, uid):
    expire(db)
    return {
        "terms_ok": terms_accepted(db, uid),
        "terms_version": setting(db, "commercial_terms_version"),
        "prices": public_prices(db),
        "agreements": agreements_with_usage(db, "company_id=? AND status<>'cancelled'", (uid,)),
        "events": events(db, "b.company_id=?", (uid,)),
        "charges": charges(db, "c.company_id=? AND c.status<>'cancelled'", (uid,)),
        "guarantees": guarantees(db, "g.company_id=?", (uid,)),
        "guarantee_reasons": GUARANTEE_REASONS,
        "payment": {k: setting(db, k) for k in ("pix_key", "pix_holder", "payment_instructions")},
        "settings": {k: setting(db, k) for k in ("guarantee_days", "gig_free_cancel_hours", "invoice_due_days")},
    }


def finance_summary(db, start=0, end=4102444800):
    t = now()
    paid_lines = money_rows(db, """SELECT l.product,l.amount_cents,c.company_id,u.name AS company FROM charge_line l JOIN charge c ON c.id=l.charge_id
        JOIN users u ON u.id=c.company_id WHERE c.status='paid' AND c.paid_at BETWEEN ? AND ?""", (start, end))
    by_modality, by_company = {}, {}
    for line in paid_lines:
        modality = PRODUCTS[line["product"]][1]
        by_modality[modality] = by_modality.get(modality, 0) + line["amount_cents"]
        by_company[line["company"]] = by_company.get(line["company"], 0) + line["amount_cents"]
    paid = db.execute("SELECT count(*),COALESCE(sum(amount_cents),0) FROM charge WHERE status='paid' AND paid_at BETWEEN ? AND ?", (start, end)).fetchone()
    due = db.execute("SELECT COALESCE(sum(amount_cents-paid_cents),0) FROM charge WHERE status='pending' AND due<?", (t,)).fetchone()[0]
    opened = db.execute("SELECT COALESCE(sum(amount_cents),0) FROM charge WHERE status IN ('pending','paid') AND due<?", (t,)).fetchone()[0]
    mrr = db.execute("SELECT COALESCE(sum(unit_cents),0) FROM agreement WHERE kind='assinatura' AND status='active'").fetchone()[0]
    count = lambda sql, *a: db.execute(sql, a).fetchone()[0]
    credits = sum(max(0, a["quantity"] - consumed(db, a["id"])) for a in db.execute(
        "SELECT id,quantity FROM agreement WHERE status='active' AND quantity>0").fetchall())
    return {
        "Eventos faturáveis": count("SELECT count(*) FROM billable WHERE status='billable'"),
        "Eventos aguardando início": count("SELECT count(*) FROM billable WHERE status='pending'"),
        "Contratações gratuitas": count("SELECT count(*) FROM billable WHERE status='waived' OR (status='covered' AND unit_cents=0)"),
        "Cobertos por pacote ou assinatura": count("SELECT count(*) FROM billable WHERE status='covered' AND unit_cents>0"),
        "Em contestação": count("SELECT count(*) FROM billable WHERE status='disputed'"),
        "Cancelamentos": count("SELECT count(*) FROM billable WHERE status='cancelled'"),
        "Pacotes ativos": count("SELECT count(*) FROM agreement WHERE status='active' AND kind='pacote'"),
        "Valores negociados ativos": count("SELECT count(*) FROM agreement WHERE status='active' AND kind='negociado'"),
        "Créditos disponíveis": credits,
        "Reposições solicitadas": count("SELECT count(*) FROM guarantee WHERE requested IS NOT NULL"),
        "Reposições utilizadas": count("SELECT count(*) FROM guarantee WHERE status='used'"),
        "Cobranças pendentes": count("SELECT count(*) FROM charge WHERE status='pending'"),
        "Cobranças pagas no período": paid[0],
        "Receita no período": brl(paid[1]),
        "Ticket médio": brl(paid[1] // paid[0]) if paid[0] else "—",
        "Em atraso": brl(due),
        "Inadimplência": f"{100 * due / opened:.1f}%" if opened else "—",
        "Receita mensal recorrente (MRR)": brl(mrr),
        "_by_modality": {k: brl(v) for k, v in by_modality.items()},
        "_by_company": sorted(([k, brl(v), v] for k, v in by_company.items()), key=lambda x: -x[2])[:20],
    }


def admin_view(db):
    expire(db)
    return {
        "summary": finance_summary(db),
        "prices": public_prices(db),
        "price_history": money_rows(db, "SELECT * FROM price_rule ORDER BY product,min_qty,valid_from DESC"),
        "settings": {k: setting(db, k) for k in DEFAULT_SETTINGS},
        "setting_history": money_rows(db, "SELECT * FROM setting_history ORDER BY id DESC LIMIT 50"),
        "agreements": agreements_with_usage(db, "1=1", ()),
        "events": events(db, "1=1", ()),
        "charges": charges(db, "1=1", ()),
        "guarantees": guarantees(db, "1=1", ()),
        "coupons": money_rows(db, "SELECT * FROM coupon ORDER BY created DESC"),
        "costs": money_rows(db, "SELECT * FROM cost_entry ORDER BY month DESC,id DESC"),
        "products": {k: v[0] for k, v in PRODUCTS.items()},
        "methods": METHODS,
    }


# ---------------------------------------------------------------- ações
def mutate(db, user, action, data, field, number, require, notify):
    uid, role = user["id"], user["role"]
    admin, company = role == "admin", role == "company"
    if action == "c_accept_terms":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?", (uid,)).fetchone(), "Complete o cadastro da empresa.")
        accept_terms(db, uid)
    elif action == "c_buy":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?", (uid,)).fetchone(), "Complete o cadastro da empresa.")
        require(data.get("accept") is True, "Confirme as condições comerciais antes de contratar.", 400)
        accept_terms(db, uid)
        product = field(data, "product")
        require(product in ("contrata", "freelance_assinatura"), "Produto indisponível para compra direta.", 400)
        if product == "contrata":
            quantity = number(data, "quantity", 2, 10000)
            current = rule(db, "contrata", quantity)
            require(current and not current["negotiable"], "Para 20 ou mais contratações, a equipe Vook monta uma proposta negociada.", 409)
            kind, unit, days = "pacote", current["unit_cents"], None
        else:
            current = rule(db, product)
            require(current, "Assinatura indisponível.", 409)
            active = db.execute("SELECT 1 FROM agreement WHERE company_id=? AND kind='assinatura' AND status='active'", (uid,)).fetchone()
            require(not active, "Já existe uma assinatura ativa.", 409)
            kind, unit, quantity, days = "assinatura", current["unit_cents"], current["included"], setting_int(db, "subscription_days")
        gross = unit * quantity if kind == "pacote" else unit
        code, discount = None, 0
        if data.get("coupon"):
            code = field(data, "coupon", 40).upper()
            c = coupon_for(db, code, uid, product, require)
            require(c["kind"] == "percent", "Este cupom concede créditos. Use a opção Resgatar cupom.", 400)
            discount = gross * min(c["value"], 100) // 100
        terms = json.dumps({"versao": setting(db, "commercial_terms_version"), "regra": current["id"], "aceite": now()})
        aid = create_agreement(db, uid, product, kind, quantity, unit, uid, terms, days, code, discount)
        if code:
            use_coupon(db, code, uid, aid)
        activate(db, aid, uid)
        return {"agreement": aid}
    elif action == "c_redeem":
        require(company and db.execute("SELECT 1 FROM companies WHERE user_id=?", (uid,)).fetchone(), "Complete o cadastro da empresa.")
        code = field(data, "code", 40).upper()
        c = coupon_for(db, code, uid, None, require)
        require(c["kind"] == "credits", "Cupom de desconto: informe-o na compra de pacote ou assinatura.", 400)
        days = 180
        aid = create_agreement(db, uid, c["product"], "cortesia", c["value"], 0, uid,
                               json.dumps({"cupom": code, "descricao": c["description"]}), days, code)
        use_coupon(db, code, uid, aid)
        activate(db, aid, uid)
    elif action == "c_agreement_accept":
        a = db.execute("SELECT * FROM agreement WHERE id=? AND company_id=? AND status='proposed'", (number(data, "id", 1), uid)).fetchone()
        require(company and a, "Proposta indisponível.")
        require(data.get("accept") is True, "Confirme as condições da proposta.", 400)
        accept_terms(db, uid)
        activate(db, a["id"], uid)
    elif action == "c_renew":
        a = db.execute("SELECT * FROM agreement WHERE id=? AND company_id=? AND kind='assinatura' AND status IN ('active','expired')",
                       (number(data, "id", 1), uid)).fetchone()
        require(company and a, "Assinatura indisponível.")
        require(not db.execute("SELECT 1 FROM agreement WHERE renewal_of=?", (a["id"],)).fetchone(), "Esta assinatura já foi renovada.", 409)
        current = rule(db, "freelance_assinatura")
        aid = create_agreement(db, uid, a["product"], "assinatura", current["included"], current["unit_cents"], uid,
                               json.dumps({"renovacao": a["id"]}), setting_int(db, "subscription_days"), renewal=a["id"])
        start = max(now(), a["period_end"] or now())
        db.execute("UPDATE agreement SET period_start=?,period_end=? WHERE id=?", (start, start + setting_int(db, "subscription_days") * DAY, aid))
        activate(db, aid, uid)
    elif action == "c_guarantee_request":
        g = db.execute("SELECT * FROM guarantee WHERE id=? AND company_id=?", (number(data, "id", 1), uid)).fetchone()
        require(company and g, "Garantia indisponível.")
        expire(db)
        g = db.execute("SELECT * FROM guarantee WHERE id=?", (g["id"],)).fetchone()
        require(g["status"] in ("active", "rejected"), "Esta garantia não aceita nova solicitação (" + g["status"] + ").", 409)
        require(g["ends"] >= now(), "O prazo da garantia terminou.", 409)
        category = field(data, "category")
        require(category in GUARANTEE_REASONS, "Motivo inválido.", 400)
        db.execute("UPDATE guarantee SET status='requested',reason_category=?,reason=?,requested=unixepoch() WHERE id=?",
                   (category, field(data, "reason", 1500), g["id"]))
    elif admin and action == "c_guarantee_decide":
        g = db.execute("SELECT * FROM guarantee WHERE id=? AND status='requested'", (number(data, "id", 1),)).fetchone()
        require(g, "Solicitação inexistente.", 404)
        decision = field(data, "decision")
        require(decision in ("approved", "rejected"), "Decisão inválida.", 400)
        note = field(data, "note", 1500)
        if decision == "approved":
            event = db.execute("SELECT * FROM billable WHERE id=?", (g["billable_id"],)).fetchone()
            require(event_paid(db, event), "A contratação original ainda não está paga. A garantia exige contratação paga.", 409)
            require(data.get("checked") is True, "Confirme a análise: prazo, motivo legítimo e não discriminatório.", 400)
            used = db.execute("SELECT count(*) FROM guarantee WHERE id=? AND status='used'", (g["id"],)).fetchone()[0]
            require(used < g["replacements"], "Reposição já utilizada.", 409)
            job = db.execute("SELECT j.* FROM processes p JOIN jobs j ON j.id=p.job_id WHERE p.id=?", (g["process_id"],)).fetchone()
            new_job = db.execute("""INSERT INTO jobs(company_id,title,city,skills,salary,schedule,contract,description,benefits,urgent,replacement_of)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)""", (job["company_id"], job["title"], job["city"], job["skills"], job["salary"], job["schedule"],
                                                     job["contract"], job["description"], job["benefits"], job["urgent"], g["id"])).lastrowid
            db.execute("UPDATE guarantee SET status='approved',decided_by=?,decision=?,decided=unixepoch(),replacement_job=? WHERE id=?",
                       (uid, note, new_job, g["id"]))
            notify(db, g["company_id"], f"Garantia Vook aprovada: nova seleção aberta para {job['title']}, sem custo.", new_job, "garantia")
        else:
            db.execute("UPDATE guarantee SET status='rejected',decided_by=?,decision=?,decided=unixepoch() WHERE id=?", (uid, note, g["id"]))
            notify(db, g["company_id"], "Garantia Vook: a solicitação de reposição foi analisada e não aprovada. Veja o motivo em Financeiro.", None, "garantia")
    elif admin and action == "c_price":
        change_rule(db, data, uid, field, number, require)
    elif admin and action == "c_setting":
        key = field(data, "key")
        require(key in DEFAULT_SETTINGS, "Configuração inválida.", 400)
        value = field(data, "value", 600, False)
        if key in ("guarantee_days", "guarantee_replacements", "gig_free_cancel_hours", "invoice_due_days", "subscription_days", "guarantee_on_courtesy"):
            require(value.isdigit() and int(value) <= 3650, "Informe um número inteiro.", 400)
        require(key != "billing_provider" or value == "manual", "Cobrança automática exige aprovação e integração com provedor.", 400)
        if key == "company_cnpj" and value:
            require(valid_cnpj(value), "CNPJ inválido.", 400)
        if key == "support_whatsapp" and value:
            digits = "".join(ch for ch in value if ch.isdigit())
            require(10 <= len(digits) <= 13, "WhatsApp inválido. Use DDD + número.", 400)
            value = digits
        if key in ("support_email", "privacy_email") and value:
            require(value.count("@") == 1 and "." in value.split("@")[1], "E-mail inválido.", 400)
        set_setting(db, key, value, uid)
    elif admin and action == "c_agreement_create":
        target = number(data, "company", 1)
        require(db.execute("SELECT 1 FROM companies WHERE user_id=?", (target,)).fetchone(), "Empresa inexistente.", 404)
        product, kind = field(data, "product"), field(data, "kind")
        require(product in PRODUCTS and kind in ("pacote", "negociado", "cortesia", "assinatura"), "Produto ou tipo inválido.", 400)
        quantity = number(data, "quantity", 0, 100000)
        unit = 0 if kind == "cortesia" else number(data, "unit_cents", 0, 100_000_000)
        require(kind == "negociado" or quantity > 0, "Informe a quantidade.", 400)
        days = number(data, "days", 0, 3650) or None
        aid = create_agreement(db, target, product, kind, quantity, unit, uid, field(data, "terms", 1500), days)
        if kind == "cortesia":
            activate(db, aid, uid)
            notify(db, target, f"Você recebeu {quantity} crédito(s) promocional(is) da Vook.", None, "cobranca")
        else:
            notify(db, target, "A Vook enviou uma proposta comercial. Confira em Financeiro.", None, "cobranca")
        return {"agreement": aid}
    elif admin and action == "c_agreement_cancel":
        a = db.execute("SELECT * FROM agreement WHERE id=? AND status IN ('proposed','active')", (number(data, "id", 1),)).fetchone()
        require(a, "Compromisso inexistente.", 404)
        require(consumed(db, a["id"]) == 0, "Há contratações vinculadas a este compromisso.", 409)
        line = db.execute("SELECT charge_id FROM charge_line WHERE agreement_id=?", (a["id"],)).fetchone()
        if line:
            c = db.execute("SELECT * FROM charge WHERE id=?", (line[0],)).fetchone()
            require(c["paid_cents"] == 0, "A cobrança já recebeu pagamento. Registre um estorno.", 409)
            db.execute("UPDATE charge SET status='cancelled',note=? WHERE id=?", ("Compromisso cancelado", c["id"]))
        db.execute("UPDATE agreement SET status='cancelled' WHERE id=?", (a["id"],))
    elif admin and action == "c_invoice":
        target = number(data, "company", 0, 10**9) if data.get("company") not in (None, "", 0, "0") else None
        return {"charges": close_invoices(db, uid, target)}
    elif admin and action == "c_payment":
        charge = record_payment(db, data, uid, field, number, require)
        notify(db, charge["company_id"], f"Pagamento registrado na cobrança #{charge['id']}. Obrigado!", None, "cobranca")
    elif admin and action == "c_charge_cancel":
        c = db.execute("SELECT * FROM charge WHERE id=? AND status='pending'", (number(data, "id", 1),)).fetchone()
        require(c and c["paid_cents"] == 0, "Somente cobranças sem pagamento podem ser canceladas.", 409)
        release = field(data, "release")
        require(release in ("rebill", "waive"), "Escolha o destino dos eventos.", 400)
        require(c["kind"] != "agreement", "Cancele o compromisso correspondente.", 409)
        db.execute("UPDATE charge SET status='cancelled',note=? WHERE id=?", (field(data, "note", 500), c["id"]))
        for (bid,) in db.execute("SELECT billable_id FROM charge_line WHERE charge_id=? AND billable_id IS NOT NULL", (c["id"],)).fetchall():
            db.execute("UPDATE billable SET charge_id=NULL,status=? WHERE id=?", ("billable" if release == "rebill" else "waived", bid))
        db.execute("UPDATE charge_line SET billable_id=NULL WHERE charge_id=?", (c["id"],))
    elif admin and action == "c_charge_refund":
        c = db.execute("SELECT * FROM charge WHERE id=? AND status='paid'", (number(data, "id", 1),)).fetchone()
        require(c, "Somente cobranças pagas podem ser estornadas.", 409)
        db.execute("UPDATE charge SET status='refunded',note=? WHERE id=?", (field(data, "note", 500), c["id"]))
    elif admin and action == "c_event_decide":
        e = db.execute("SELECT * FROM billable WHERE id=? AND status='disputed'", (number(data, "id", 1),)).fetchone()
        require(e, "Evento inexistente ou fora de contestação.", 404)
        decision = field(data, "decision")
        require(decision in ("maintain", "waive"), "Decisão inválida.", 400)
        prepaid = e["agreement_id"] and db.execute("SELECT kind FROM agreement WHERE id=?", (e["agreement_id"],)).fetchone()[0] in PREPAID
        status = ("covered" if prepaid else "billable") if decision == "maintain" else "cancelled"
        db.execute("UPDATE billable SET status=?,reason=? WHERE id=?", (status, field(data, "note", 500), e["id"]))
    elif admin and action == "c_coupon":
        product = field(data, "product")
        kind = field(data, "kind")
        require(product in PRODUCTS and kind in ("credits", "percent"), "Produto ou tipo inválido.", 400)
        value = number(data, "value", 1, 1000)
        require(kind == "credits" or value <= 100, "Percentual máximo: 100.", 400)
        until = field(data, "valid_until", 10, False)
        until_ts = int(datetime.fromisoformat(until).timestamp()) + DAY - 1 if until else None
        db.execute("""INSERT INTO coupon(code,description,kind,product,value,max_uses,valid_until,author,created)
            VALUES (?,?,?,?,?,?,?,?,unixepoch()) ON CONFLICT(code) DO UPDATE SET description=excluded.description,kind=excluded.kind,
            product=excluded.product,value=excluded.value,max_uses=excluded.max_uses,valid_until=excluded.valid_until,active=1""",
                   (field(data, "code", 40).upper(), field(data, "description", 200), kind, product, value,
                    number(data, "max_uses", 1, 100000), until_ts, uid))
    elif admin and action == "c_coupon_toggle":
        require(db.execute("UPDATE coupon SET active=1-active WHERE code=?", (field(data, "code", 40),)).rowcount, "Cupom inexistente.", 404)
    elif admin and action == "c_cost":
        month = field(data, "month", 7)
        require(len(month) == 7 and month[4] == "-" and month.replace("-", "").isdigit(), "Use o formato AAAA-MM.", 400)
        modality = field(data, "modality")
        require(modality in ("employment", "freelance", "service", "geral"), "Modalidade inválida.", 400)
        db.execute("INSERT INTO cost_entry(month,modality,amount_cents,description,author,created) VALUES (?,?,?,?,?,unixepoch())",
                   (month, modality, number(data, "amount_cents", 0, 10**10), field(data, "description", 200), uid))
    else:
        return False
    return True


def coupon_for(db, code, company, product, require):
    c = db.execute("SELECT * FROM coupon WHERE code=? AND active=1", (code,)).fetchone()
    require(c, "Cupom inválido.", 404)
    require(c["valid_until"] is None or c["valid_until"] >= now(), "Cupom expirado.", 409)
    require(c["uses"] < c["max_uses"], "Cupom esgotado.", 409)
    require(product is None or c["product"] == product, "Cupom não se aplica a este produto.", 400)
    require(not db.execute("SELECT 1 FROM coupon_use WHERE code=? AND company_id=?", (code, company)).fetchone(), "Cupom já utilizado por esta empresa.", 409)
    return c


def use_coupon(db, code, company, agreement):
    db.execute("INSERT INTO coupon_use VALUES (?,?,unixepoch(),?)", (code, company, agreement))
    db.execute("UPDATE coupon SET uses=uses+1 WHERE code=?", (code,))


def valid_cnpj(value):
    d = [int(ch) for ch in value if ch.isdigit()]
    if len(d) != 14 or len(set(d)) == 1:
        return False
    def dv(nums, weights):
        r = sum(a * b for a, b in zip(nums, weights)) % 11
        return 0 if r < 2 else 11 - r
    w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    return dv(d[:12], w1) == d[12] and dv(d[:13], [6] + w1) == d[13]


def today_iso():
    return date.today().isoformat()
