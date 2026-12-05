"""API do Capital Nutri RH: leituras (GET /api/rh/...) e ações (POST /api/rh_*).

Permissões
- admin (equipe Capital Nutri): tudo.
- company com vínculo em rh_client_access: somente os próprios clientes, candidatos já pré-selecionados e sem contato pessoal.
- worker: somente o próprio cadastro (depois de vincular com protocolo + WhatsApp).
- público: configuração do portal e envio de currículo.
"""
import json
import time
from datetime import date, datetime

import commerce
import messaging
import professions
import resume
import rh
import security

SHORTLISTED = ("pre_selecionado", "contato_realizado", "entrevista_agendada", "entrevistado", "aprovado", "documentacao_pendente", "contratado")


def is_admin(user):
    return bool(user) and user["role"] == "admin"


def client_scope(db, user):
    if not user or user["role"] != "company":
        return None
    return [r[0] for r in db.execute("SELECT client_id FROM rh_client_access WHERE user_id=?", (user["id"],))]


def public_config(db, public_info):
    openings = rh.rows(db, """SELECT o.id,o.role,o.quantity,p.title,u.city,u.neighborhood FROM rh_opening o JOIN rh_project p ON p.id=o.project_id
        LEFT JOIN rh_unit u ON u.id=p.unit_id WHERE o.public=1 AND p.status='aberto' ORDER BY o.id DESC LIMIT 40""")
    return {"brand": public_info, "openings": openings, "availability": rh.AVAIL, "consent_version": rh.CONSENT_VERSION,
            "roles": [r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='role' ORDER BY label")]}


def candidate_detail(db, cid):
    c = db.execute("SELECT * FROM rh_candidate WHERE id=? AND merged_into IS NULL", (cid,)).fetchone()
    if not c:
        return None
    d = dict(c)
    d["availability_label"] = rh.AVAIL.get(c["availability"], c["availability"])
    d["roles"] = rh.rows(db, "SELECT role,kind,years,source FROM rh_role WHERE candidate_id=? ORDER BY kind,role", (cid,))
    d["skills"] = rh.rows(db, "SELECT skill,source FROM rh_skill WHERE candidate_id=? ORDER BY skill", (cid,))
    d["experiences"] = rh.rows(db, "SELECT id,role,company,period,months,source,confirmed FROM rh_experience WHERE candidate_id=? ORDER BY start_ym DESC", (cid,))
    d["courses"] = rh.rows(db, "SELECT title,source FROM rh_course WHERE candidate_id=?", (cid,))
    d["files"] = rh.rows(db, "SELECT id,name,mime,size,method,created,length(text)>0 AS has_text FROM rh_file WHERE candidate_id=? ORDER BY id DESC", (cid,))
    d["notes"] = rh.rows(db, "SELECT n.id,n.body,n.created,n.application_id,u.name author FROM rh_note n LEFT JOIN users u ON u.id=n.author WHERE n.candidate_id=? ORDER BY n.id DESC", (cid,))
    d["applications"] = rh.rows(db, """SELECT a.id,a.stage,a.result,a.created,a.updated,o.role,o.id opening_id,p.id project_id,p.title,cl.name client FROM rh_application a
        JOIN rh_opening o ON o.id=a.opening_id JOIN rh_project p ON p.id=o.project_id JOIN rh_client cl ON cl.id=p.client_id WHERE a.candidate_id=? ORDER BY a.id DESC""", (cid,))
    d["interviews"] = rh.rows(db, """SELECT i.id,i.starts,i.mode,i.location,i.interviewer,i.status,i.scores,i.notes,a.id application_id,o.role FROM rh_interview i JOIN rh_application a ON a.id=i.application_id
        JOIN rh_opening o ON o.id=a.opening_id WHERE a.candidate_id=? ORDER BY i.starts DESC""", (cid,))
    d["whatsapp"] = rh.rows(db, "SELECT template,created FROM rh_wa_log WHERE candidate_id=? ORDER BY id DESC LIMIT 20", (cid,))
    d["duplicates"] = rh.rows(db, """SELECT d.id,d.reason,d.status,CASE WHEN d.a=? THEN d.b ELSE d.a END other,
        (SELECT name FROM rh_candidate WHERE id=CASE WHEN d.a=? THEN d.b ELSE d.a END) other_name FROM rh_duplicate d WHERE (d.a=? OR d.b=?) AND d.status='pending'""", (cid, cid, cid, cid))
    d["can_ocr"] = any(not f["has_text"] and (f["mime"].startswith("image/") or f["mime"] == "application/pdf") for f in d["files"])
    return d


def read(db, user, parts, query, public_info):
    """parts = caminho depois de /api/rh/. Retorna dict (JSON) ou tupla (status, headers, corpo) para arquivos."""
    head = parts[0] if parts else ""
    if head == "public":
        return public_config(db, public_info)
    scope = client_scope(db, user)
    if user and user["role"] == "company" and head == "my_client":
        return client_view(db, user, scope)
    if user and user["role"] == "worker" and head == "me":
        return me_view(db, user)
    if not is_admin(user):
        return {"error": "Acesso indisponível."}, 403
    arg = parts[1] if len(parts) > 1 else ""
    num = int(arg) if arg.isdigit() else 0
    if head == "dashboard":
        return rh.dashboard(db)
    if head == "tasks":
        return {"tasks": rh.tasks(db), "log": rh.rows(db, "SELECT key,detail,created FROM rh_automation_log ORDER BY id DESC LIMIT 30"),
                "settings": {k: commerce.setting(db, k) or "" for k in ("rh_auto_parse", "rh_auto_dedupe", "rh_auto_suggest", "rh_retention_months", "rh_bank_retention_months")}}
    if head in ("search", "candidates"):
        filters = {k: v for k, v in query.items() if k not in ("q",) and v != ""}
        return rh.search(db, query.get("q", ""), filters)
    if head == "candidate":
        d = candidate_detail(db, num)
        return d if d else ({"error": "Candidato indisponível."}, 404)
    if head == "openings":
        return {"items": rh.rows(db, """SELECT o.id,p.title||' · '||o.role||' ('||c.name||')' label FROM rh_opening o JOIN rh_project p ON p.id=o.project_id JOIN rh_client c ON c.id=p.client_id
            WHERE p.status='aberto' ORDER BY p.id DESC,o.id""")}
    if head == "duplicates":
        return {"items": rh.rows(db, """SELECT d.id,d.reason,d.a,d.b,(SELECT name FROM rh_candidate WHERE id=d.a) a_name,(SELECT name FROM rh_candidate WHERE id=d.b) b_name,
            (SELECT phone FROM rh_candidate WHERE id=d.a) a_phone,(SELECT phone FROM rh_candidate WHERE id=d.b) b_phone FROM rh_duplicate d WHERE d.status='pending' ORDER BY d.id DESC""")}
    if head == "clients":
        items = rh.rows(db, "SELECT * FROM rh_client ORDER BY name")
        for c in items:
            c["units"] = rh.rows(db, "SELECT * FROM rh_unit WHERE client_id=? ORDER BY name", (c["id"],))
            c["managers"] = rh.rows(db, "SELECT * FROM rh_manager WHERE client_id=? ORDER BY name", (c["id"],))
            c["employees"] = db.execute("SELECT count(*) FROM rh_employee WHERE client_id=? AND status='ativo'", (c["id"],)).fetchone()[0]
            c["users"] = rh.rows(db, "SELECT u.id,u.name,u.email FROM rh_client_access a JOIN users u ON u.id=a.user_id WHERE a.client_id=?", (c["id"],))
        return {"items": items}
    if head == "projects":
        items = rh.rows(db, """SELECT p.*,c.name client,u.name unit,(SELECT coalesce(sum(quantity),0) FROM rh_opening WHERE project_id=p.id) total,
            (SELECT count(*) FROM rh_application a JOIN rh_opening o ON o.id=a.opening_id WHERE o.project_id=p.id AND a.stage='contratado' AND a.result IS NULL) hired
            FROM rh_project p JOIN rh_client c ON c.id=p.client_id LEFT JOIN rh_unit u ON u.id=p.unit_id ORDER BY (p.status='aberto') DESC,p.id DESC""")
        return {"items": items, "kinds": rh.KINDS}
    if head == "project":
        v = rh.project_view(db, num)
        return v if v else ({"error": "Processo indisponível."}, 404)
    if head == "match":
        v = rh.match_opening(db, num)
        return v if v else ({"error": "Vaga indisponível."}, 404)
    if head == "compare":
        return rh.compare(db, num)
    if head == "interviews":
        return {"items": rh.rows(db, """SELECT i.id,i.starts,i.mode,i.location,i.interviewer,i.status,i.scores,i.notes,i.questionnaire_id,a.id application_id,c.id candidate_id,c.name,c.phone,o.role,p.title,cl.name client
            FROM rh_interview i JOIN rh_application a ON a.id=i.application_id JOIN rh_candidate c ON c.id=a.candidate_id JOIN rh_opening o ON o.id=a.opening_id
            JOIN rh_project p ON p.id=o.project_id JOIN rh_client cl ON cl.id=p.client_id WHERE i.starts>=? ORDER BY i.starts LIMIT 200""", (int(time.time()) - 30 * 86400,)),
                "questionnaires": [{**q, "criteria": json.loads(q["criteria"])} for q in rh.rows(db, "SELECT * FROM rh_questionnaire WHERE active=1 ORDER BY id")]}
    if head == "employees":
        items = rh.rows(db, """SELECT e.*,c.name client,u.name unit FROM rh_employee e JOIN rh_client c ON c.id=e.client_id LEFT JOIN rh_unit u ON u.id=e.unit_id ORDER BY e.status,e.name""")
        for e in items:
            e["trainings"] = rh.rows(db, "SELECT * FROM rh_training WHERE employee_id=? ORDER BY valid_until", (e["id"],))
        return {"items": items}
    if head == "file":
        f = db.execute("SELECT * FROM rh_file WHERE id=?", (num,)).fetchone()
        if not f:
            return {"error": "Documento indisponível."}, 404
        return ("file", f)
    return {"error": "Operação indisponível."}, 404


def client_view(db, user, scope):
    if not scope:
        return {"error": "Acesso indisponível."}, 403
    marks = ",".join("?" * len(scope))
    projects = rh.rows(db, f"""SELECT p.id,p.title,p.kind,p.status,p.start_date,c.name client,u.name unit,(SELECT coalesce(sum(quantity),0) FROM rh_opening WHERE project_id=p.id) total
        FROM rh_project p JOIN rh_client c ON c.id=p.client_id LEFT JOIN rh_unit u ON u.id=p.unit_id WHERE p.client_id IN ({marks}) ORDER BY p.id DESC""", scope)
    for p in projects:
        v = rh.project_view(db, p["id"], scope)
        p["hired"] = v["hired"]
        p["openings"] = v["openings"]
        # somente candidatos já pré-selecionados pela Capital Nutri, sem telefone, e-mail ou anotações internas
        p["shortlist"] = [{"name": a["name"], "role": a["role"], "stage": rh.stage_name(a["stage"]), "years": a["years_exp"]}
                          for a in v["applications"] if a["stage"] in SHORTLISTED and not a["result"]]
    return {"projects": projects, "employees": rh.rows(db, f"SELECT name,role,admission,status FROM rh_employee WHERE client_id IN ({marks}) ORDER BY name", scope)}


def me_view(db, user):
    c = db.execute("SELECT * FROM rh_candidate WHERE user_id=? AND anonymized=0", (user["id"],)).fetchone()
    if not c:
        return {"linked": False}
    apps = rh.rows(db, "SELECT o.role,a.stage,a.result,a.updated FROM rh_application a JOIN rh_opening o ON o.id=a.opening_id WHERE a.candidate_id=?", (c["id"],))
    for a in apps:
        a["stage_name"] = "Processo encerrado" if a["result"] else rh.stage_name(a["stage"])
    return {"linked": True, "protocol": c["protocol"], "name": c["name"], "phone": c["phone"], "email": c["email"], "city": c["city"], "neighborhood": c["neighborhood"],
            "primary_role": c["primary_role"], "availability": c["availability"], "salary": c["salary"], "temp_ok": bool(c["temp_ok"]), "bank_consent": bool(c["bank_consent"]),
            "applications": apps, "availability_options": rh.AVAIL}


# ------------------------------------------------------------------ ações
def mutate(db, user, action, data, field, number, require):
    uid = user["id"]
    admin = is_admin(user)
    if action.startswith("rh_me_"):
        return mutate_me(db, user, action, data, field, number, require)
    require(admin, "Acesso indisponível.", 403)
    one = lambda sql, a=(): db.execute(sql, a).fetchone()

    def exists(table, key, message="Registro inexistente."):
        row = one(f"SELECT * FROM {table} WHERE id=?", (number(data, key, 1),))
        require(row, message, 404)
        return row

    def iso(key, required=False):
        v = field(data, key, 10, required)
        if v:
            try:
                date.fromisoformat(v)
            except ValueError:
                require(False, "Data inválida.", 400)
        return v

    if action == "rh_candidate_update":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        status = field(data, "status", 20, False) or c["status"]
        avail = field(data, "availability", 20, False) or c["availability"]
        require(status in rh.STATUS and avail in rh.AVAIL, "Status ou disponibilidade inválidos.", 400)
        primary = rh.role_label(db, field(data, "primary_role", 80, False)) or c["primary_role"]
        phone = "".join(ch for ch in field(data, "phone", 30, False) if ch.isdigit()) or c["phone"]
        db.execute("""UPDATE rh_candidate SET name=?,phone=?,phone_norm=?,email=?,city=?,neighborhood=?,primary_role=?,availability=?,status=?,salary=?,temp_ok=?,temp_notes=?,admin_notes=?,updated=unixepoch() WHERE id=?""",
                   (field(data, "name", 120, False) or c["name"], phone, rh.norm_phone(phone), field(data, "email", 254, False).lower(), field(data, "city", 80, False), field(data, "neighborhood", 80, False),
                    primary, avail, status, number(data, "salary", 0, 100000) if data.get("salary") not in (None, "") else 0, int(data.get("temp_ok") is True),
                    field(data, "temp_notes", 300, False), field(data, "admin_notes", 2000, False), c["id"]))
        if primary and primary != c["primary_role"]:
            db.execute("DELETE FROM rh_role WHERE candidate_id=? AND kind='principal' AND source='declarado'", (c["id"],))
            rh.add_role(db, c["id"], primary, "principal", "revisado")
    elif action in ("rh_role_add", "rh_role_remove"):
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        label = rh.role_label(db, field(data, "role", 80))
        kind = field(data, "kind")
        require(kind in ("principal", "secundaria", "desejada", "exercida"), "Tipo inválido.", 400)
        if action == "rh_role_add":
            years = float(data["years"]) if data.get("years") not in (None, "") else None
            rh.add_role(db, c["id"], label, kind, "revisado", years)
        else:
            db.execute("DELETE FROM rh_role WHERE candidate_id=? AND role=? AND kind=?", (c["id"], label, kind))
        db.execute("UPDATE rh_candidate SET updated=unixepoch() WHERE id=?", (c["id"],))
    elif action == "rh_exp_save":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        role, months = rh.role_label(db, field(data, "role", 80, False)), number(data, "months", 0, 900) if data.get("months") not in (None, "") else None
        if data.get("exp"):
            e = exists("rh_experience", "exp")
            db.execute("UPDATE rh_experience SET role=?,company=?,period=?,months=COALESCE(?,months),confirmed=1 WHERE id=? AND candidate_id=?", (role, field(data, "company", 90, False), field(data, "period", 40, False), months, e["id"], c["id"]))
        else:
            db.execute("INSERT INTO rh_experience(candidate_id,role,company,period,months,source,confirmed) VALUES (?,?,?,?,?,'revisado',1)", (c["id"], role, field(data, "company", 90, False), field(data, "period", 40, False), months))
        rh.recalc(db, c["id"])
    elif action == "rh_exp_delete":
        e = exists("rh_experience", "exp")
        db.execute("DELETE FROM rh_experience WHERE id=?", (e["id"],))
        rh.recalc(db, e["candidate_id"])
    elif action == "rh_candidate_note":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        db.execute("INSERT INTO rh_note(candidate_id,application_id,author,body,created) VALUES (?,?,?,?,unixepoch())", (c["id"], number(data, "application", 1) if data.get("application") else None, uid, field(data, "body", 1500)))
    elif action == "rh_candidate_review":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        db.execute("UPDATE rh_experience SET confirmed=1 WHERE candidate_id=?", (c["id"],))
        db.execute("UPDATE rh_candidate SET parse_status='revisado',status=CASE WHEN status='novo' THEN 'disponivel' ELSE status END,updated=unixepoch() WHERE id=?", (c["id"],))
    elif action in ("rh_cv_text", "rh_reparse"):
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        f = one("SELECT * FROM rh_file WHERE candidate_id=? ORDER BY id DESC LIMIT 1", (c["id"],))
        require(f, "Este candidato não enviou arquivo.", 409)
        text = field(data, "text", 40000) if action == "rh_cv_text" else (f["text"] or "")
        require(text.strip(), "Não há texto para interpretar.", 409)
        return rh.apply_parse(db, c["id"], f["id"], text, "ocr-navegador" if action == "rh_cv_text" else (f["method"] or "texto"))
    elif action == "rh_dup_resolve":
        d = exists("rh_duplicate", "id", "Duplicidade inexistente.")
        decision = field(data, "decision")
        require(decision in ("merge_a", "merge_b", "dismiss"), "Decisão inválida.", 400)
        if decision == "dismiss":
            db.execute("UPDATE rh_duplicate SET status='dismissed' WHERE id=?", (d["id"],))
        else:
            keep, drop = (d["a"], d["b"]) if decision == "merge_a" else (d["b"], d["a"])
            rh.merge(db, keep, drop)
    elif action == "rh_candidate_delete":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        require(data.get("confirm") is True, "Confirme a exclusão dos dados.", 400)
        rh.anonymize(db, c["id"], "pedido registrado pela equipe")
    elif action == "rh_wa_log":
        c = exists("rh_candidate", "id", "Candidato inexistente.")
        db.execute("INSERT INTO rh_wa_log(candidate_id,template,body,author,created) VALUES (?,?,?,?,unixepoch())", (c["id"], field(data, "template", 60), field(data, "body", 1500)[:1500], uid))
        db.execute("UPDATE rh_candidate SET status=CASE WHEN status='novo' THEN 'em_analise' ELSE status END,updated=unixepoch() WHERE id=?", (c["id"],))
    elif action == "rh_client_save":
        name = field(data, "name", 120)
        cnpj = "".join(ch for ch in field(data, "cnpj", 24, False) if ch.isdigit())
        require(not cnpj or commerce.valid_cnpj(cnpj), "CNPJ inválido.", 400)
        if data.get("id"):
            c = exists("rh_client", "id")
            db.execute("UPDATE rh_client SET name=?,cnpj=?,segment=?,city=?,notes=?,active=? WHERE id=?", (name, cnpj, field(data, "segment", 80, False), field(data, "city", 80, False), field(data, "notes", 800, False), int(data.get("active") is not False), c["id"]))
            return {"client": c["id"]}
        return {"client": db.execute("INSERT INTO rh_client(name,cnpj,segment,city,notes,created) VALUES (?,?,?,?,?,unixepoch())", (name, cnpj, field(data, "segment", 80, False), field(data, "city", 80, False), field(data, "notes", 800, False))).lastrowid}
    elif action == "rh_unit_save":
        c = exists("rh_client", "client")
        if data.get("id"):
            u = exists("rh_unit", "id")
            db.execute("UPDATE rh_unit SET name=?,city=?,neighborhood=?,address=? WHERE id=?", (field(data, "name", 120), field(data, "city", 80, False), field(data, "neighborhood", 80, False), field(data, "address", 200, False), u["id"]))
        else:
            db.execute("INSERT INTO rh_unit(client_id,name,city,neighborhood,address) VALUES (?,?,?,?,?)", (c["id"], field(data, "name", 120), field(data, "city", 80, False), field(data, "neighborhood", 80, False), field(data, "address", 200, False)))
    elif action == "rh_manager_save":
        c = exists("rh_client", "client")
        phone = "".join(ch for ch in field(data, "phone", 30, False) if ch.isdigit())
        db.execute("INSERT INTO rh_manager(client_id,name,role,phone,email) VALUES (?,?,?,?,?)", (c["id"], field(data, "name", 120), field(data, "role", 80, False), phone, field(data, "email", 254, False)))
    elif action == "rh_manager_delete":
        db.execute("DELETE FROM rh_manager WHERE id=?", (number(data, "id", 1),))
    elif action == "rh_project_save":
        client = exists("rh_client", "client")
        unit_id = number(data, "unit", 1) if data.get("unit") else None
        require(unit_id is None or one("SELECT 1 FROM rh_unit WHERE id=? AND client_id=?", (unit_id, client["id"])), "Unidade inválida para este cliente.", 400)
        kind = field(data, "kind")
        require(kind in rh.KINDS, "Tipo de processo inválido.", 400)
        title = field(data, "title", 140)
        if data.get("id"):
            p = exists("rh_project", "id")
            status = field(data, "status", 20, False) or p["status"]
            require(status in ("aberto", "concluido", "cancelado"), "Status inválido.", 400)
            db.execute("UPDATE rh_project SET client_id=?,unit_id=?,title=?,kind=?,status=?,start_date=?,notes=? WHERE id=?", (client["id"], unit_id, title, kind, status, iso("start_date"), field(data, "notes", 1000, False), p["id"]))
            return {"project": p["id"]}
        pid = db.execute("INSERT INTO rh_project(client_id,unit_id,title,kind,start_date,notes,created) VALUES (?,?,?,?,?,?,unixepoch())", (client["id"], unit_id, title, kind, iso("start_date"), field(data, "notes", 1000, False))).lastrowid
        ops = data.get("openings") or []
        require(isinstance(ops, list) and len(ops) <= 30, "Vagas inválidas.", 400)
        for o in ops:
            if isinstance(o, dict) and str(o.get("role") or "").strip():
                db.execute("INSERT INTO rh_opening(project_id,role,quantity,min_years,requirements,temporary,public,created) VALUES (?,?,?,?,?,?,?,unixepoch())",
                           (pid, rh.role_label(db, str(o["role"])[:80]), max(1, min(500, int(o.get("quantity") or 1))), float(o.get("min_years") or 0), str(o.get("requirements") or "")[:500], int(bool(o.get("temporary"))), int(bool(o.get("public")))))
        return {"project": pid}
    elif action == "rh_opening_save":
        p = exists("rh_project", "project")
        vals = (rh.role_label(db, field(data, "role", 80)), number(data, "quantity", 1, 500), float(data.get("min_years") or 0), field(data, "requirements", 500, False), int(data.get("temporary") is True), int(data.get("public") is True))
        if data.get("id"):
            o = exists("rh_opening", "id")
            db.execute("UPDATE rh_opening SET role=?,quantity=?,min_years=?,requirements=?,temporary=?,public=? WHERE id=?", (*vals, o["id"]))
        else:
            db.execute("INSERT INTO rh_opening(project_id,role,quantity,min_years,requirements,temporary,public,created) VALUES (?,?,?,?,?,?,?,unixepoch())", (p["id"], *vals))
    elif action == "rh_opening_delete":
        o = exists("rh_opening", "id")
        require(not one("SELECT 1 FROM rh_application WHERE opening_id=?", (o["id"],)), "Há candidatos nesta vaga. Encerre o processo em vez de excluir.", 409)
        db.execute("DELETE FROM rh_opening WHERE id=?", (o["id"],))
    elif action == "rh_apply":
        c, o = exists("rh_candidate", "candidate", "Candidato inexistente."), exists("rh_opening", "opening", "Vaga inexistente.")
        require(not c["anonymized"] and c["status"] != "inativo", "Candidato indisponível.", 409)
        require(not one("SELECT 1 FROM rh_application WHERE candidate_id=? AND opening_id=?", (c["id"], o["id"])), "Este candidato já está nesta vaga.", 409)
        aid = db.execute("INSERT INTO rh_application(candidate_id,opening_id,stage,source,created,updated) VALUES (?,?,'curriculo_recebido','admin',unixepoch(),unixepoch())", (c["id"], o["id"])).lastrowid
        db.execute("INSERT INTO rh_stage_log(application_id,from_stage,to_stage,author,note,created) VALUES (?,?,?,?,?,unixepoch())", (aid, None, "curriculo_recebido", uid, "Incluído pela equipe"))
        if c["status"] in ("novo", "disponivel"):
            db.execute("UPDATE rh_candidate SET status='em_processo' WHERE id=?", (c["id"],))
        return {"application": aid}
    elif action == "rh_move":
        a = exists("rh_application", "application", "Candidatura inexistente.")
        stage = field(data, "stage")
        require(stage in rh.STAGE_KEYS, "Etapa inválida.", 400)
        try:
            rh.move(db, a["id"], stage, uid, field(data, "note", 500, False), iso("admission"))
        except ValueError as e:
            require(False, str(e), 409)
    elif action == "rh_close":
        a = exists("rh_application", "application", "Candidatura inexistente.")
        result = field(data, "result")
        require(result in ("reprovado", "desistiu"), "Resultado inválido.", 400)
        db.execute("UPDATE rh_application SET result=?,updated=unixepoch() WHERE id=?", (result, a["id"]))
        db.execute("INSERT INTO rh_stage_log(application_id,from_stage,to_stage,author,note,created) VALUES (?,?,?,?,?,unixepoch())", (a["id"], a["stage"], a["stage"], uid, f"Encerrado: {result}. " + field(data, "note", 400, False)))
    elif action == "rh_reopen":
        a = exists("rh_application", "application", "Candidatura inexistente.")
        db.execute("UPDATE rh_application SET result=NULL,updated=unixepoch() WHERE id=?", (a["id"],))
    elif action == "rh_interview_save":
        a = exists("rh_application", "application", "Candidatura inexistente.")
        mode = field(data, "mode")
        require(mode in ("presencial", "online"), "Modalidade inválida.", 400)
        starts = number(data, "starts", int(time.time()) - 86400, 4102444800)
        q = number(data, "questionnaire", 1) if data.get("questionnaire") else None
        if data.get("id"):
            i = exists("rh_interview", "id")
            db.execute("UPDATE rh_interview SET starts=?,mode=?,location=?,interviewer=?,questionnaire_id=?,status='agendada' WHERE id=?", (starts, mode, field(data, "location", 200, False), field(data, "interviewer", 80, False), q, i["id"]))
        else:
            db.execute("INSERT INTO rh_interview(application_id,starts,mode,location,interviewer,questionnaire_id,created) VALUES (?,?,?,?,?,?,unixepoch())", (a["id"], starts, mode, field(data, "location", 200, False), field(data, "interviewer", 80, False), q))
        if rh.STAGE_KEYS.index(a["stage"]) < rh.STAGE_KEYS.index("entrevista_agendada"):
            rh.move(db, a["id"], "entrevista_agendada", uid, "Entrevista agendada")
    elif action == "rh_interview_eval":
        i = exists("rh_interview", "id", "Entrevista inexistente.")
        status = field(data, "status", 20, False) or "realizada"
        require(status in ("realizada", "cancelada", "faltou"), "Status inválido.", 400)
        scores = data.get("scores") or {}
        require(isinstance(scores, dict) and all(isinstance(v, int) and 1 <= v <= 5 for v in scores.values()), "Notas devem ser de 1 a 5.", 400)
        if i["questionnaire_id"]:
            allowed = json.loads(one("SELECT criteria FROM rh_questionnaire WHERE id=?", (i["questionnaire_id"],))["criteria"])
            require(all(k in allowed for k in scores), "Critério fora do questionário.", 400)
        db.execute("UPDATE rh_interview SET status=?,scores=?,notes=? WHERE id=?", (status, rh.jdump(scores), field(data, "notes", 1500, False), i["id"]))
        a = one("SELECT * FROM rh_application WHERE id=?", (i["application_id"],))
        if status == "realizada" and rh.STAGE_KEYS.index(a["stage"]) < rh.STAGE_KEYS.index("entrevistado"):
            rh.move(db, a["id"], "entrevistado", uid, "Entrevista realizada")
    elif action == "rh_questionnaire_save":
        criteria = data.get("criteria") or []
        require(isinstance(criteria, list) and 1 <= len(criteria) <= 12 and all(isinstance(c, str) and 2 <= len(c.strip()) <= 60 for c in criteria), "Informe de 1 a 12 critérios profissionais.", 400)
        require(all(not (resume.fold(c) in rh.SENSITIVE_QUERY) for c in criteria), "Critérios devem ser profissionais e objetivos.", 400)
        db.execute("INSERT INTO rh_questionnaire(title,kind,criteria) VALUES (?,?,?)", (field(data, "title", 120), field(data, "kind", 20, False) or "entrevista", rh.jdump([c.strip() for c in criteria])))
    elif action == "rh_employee_save":
        client = exists("rh_client", "client")
        status = field(data, "status", 20, False) or "ativo"
        require(status in ("ativo", "afastado", "desligado"), "Status inválido.", 400)
        vals = (client["id"], number(data, "unit", 1) if data.get("unit") else None, field(data, "name", 120), field(data, "role", 80, False), iso("admission"), status, field(data, "notes", 500, False))
        if data.get("id"):
            e = exists("rh_employee", "id")
            db.execute("UPDATE rh_employee SET client_id=?,unit_id=?,name=?,role=?,admission=?,status=?,notes=? WHERE id=?", (*vals, e["id"]))
        else:
            db.execute("INSERT INTO rh_employee(client_id,unit_id,name,role,admission,status,notes,created) VALUES (?,?,?,?,?,?,?,unixepoch())", vals)
    elif action == "rh_training_save":
        e = exists("rh_employee", "employee")
        db.execute("INSERT INTO rh_training(employee_id,title,completed,valid_until) VALUES (?,?,?,?)", (e["id"], field(data, "title", 120), iso("completed"), iso("valid_until")))
    elif action == "rh_training_delete":
        db.execute("DELETE FROM rh_training WHERE id=?", (number(data, "id", 1),))
    elif action == "rh_identity":
        labels = {"company_legal_name": 120, "company_trade_name": 80, "company_address": 200, "support_email": 120, "privacy_email": 120, "support_whatsapp": 30, "company_cnpj": 24}
        for key, limit in labels.items():
            if key not in data:
                continue
            value = field(data, key, limit, False)
            if key == "company_cnpj" and value:
                require(commerce.valid_cnpj(value), "CNPJ inválido.", 400)
            if key in ("support_email", "privacy_email") and value:
                require(value.count("@") == 1 and "." in value.split("@")[1], "E-mail inválido.", 400)
            if key == "support_whatsapp" and value:
                value = "".join(ch for ch in value if ch.isdigit())
                require(10 <= len(value) <= 13, "WhatsApp inválido. Use DDD + número.", 400)
            commerce.set_setting(db, key, value, uid)
    elif action == "rh_setting":
        key, value = field(data, "key", 60), field(data, "value", 10, False)
        if key in ("rh_auto_parse", "rh_auto_dedupe", "rh_auto_suggest"):
            require(value in ("0", "1"), "Valor inválido.", 400)
        elif key in ("rh_retention_months", "rh_bank_retention_months"):
            require(value.isdigit() and 1 <= int(value) <= 120, "Informe de 1 a 120 meses.", 400)
        elif key in ("feature_rh", "feature_marketplace", "feature_finance", "feature_founders"):
            require(value in ("0", "1"), "Valor inválido.", 400)
        else:
            require(False, "Configuração inválida.", 400)
        commerce.set_setting(db, key, value, uid)
    else:
        return False
    return True


def mutate_me(db, user, action, data, field, number, require):
    require(user["role"] == "worker", "Acesso indisponível.", 403)
    uid = user["id"]
    if action == "rh_me_claim":
        if security.throttled(db, "claim", str(uid)):
            require(False, "Muitas tentativas. Tente mais tarde.", 429)
        security.record_attempt(db, "claim", str(uid))
        c = db.execute("SELECT * FROM rh_candidate WHERE protocol=? AND phone_norm=? AND anonymized=0", (field(data, "protocol", 20).upper(), rh.norm_phone(field(data, "phone", 30))), ).fetchone()
        require(c, "Não encontramos esse protocolo com esse WhatsApp. Confira os dados.", 404)
        require(not c["user_id"] or c["user_id"] == uid, "Este cadastro já está vinculado a outra conta.", 409)
        db.execute("UPDATE rh_candidate SET user_id=? WHERE id=?", (uid, c["id"]))
        return True
    c = db.execute("SELECT * FROM rh_candidate WHERE user_id=? AND anonymized=0", (uid,)).fetchone()
    require(c, "Vincule seu cadastro com o protocolo recebido.", 409)
    if action == "rh_me_update":
        avail = field(data, "availability", 20)
        require(avail in rh.AVAIL, "Disponibilidade inválida.", 400)
        phone = "".join(ch for ch in field(data, "phone", 30) if ch.isdigit())
        require(10 <= len(phone) <= 13, "WhatsApp inválido.", 400)
        bank = data.get("bank_consent") is True
        db.execute("""UPDATE rh_candidate SET phone=?,phone_norm=?,email=?,city=?,neighborhood=?,availability=?,salary=?,temp_ok=?,
            bank_consent=?,bank_consent_at=CASE WHEN ? AND bank_consent=0 THEN unixepoch() ELSE bank_consent_at END,updated=unixepoch() WHERE id=?""",
                   (phone, rh.norm_phone(phone), field(data, "email", 254, False).lower(), field(data, "city", 80), field(data, "neighborhood", 80, False), avail,
                    number(data, "salary", 0, 100000) if data.get("salary") not in (None, "") else 0, int(data.get("temp_ok") is True), int(bank), int(bank), c["id"]))
    elif action == "rh_me_delete":
        require(data.get("confirm") is True, "Confirme a exclusão dos seus dados.", 400)
        rh.anonymize(db, c["id"], "solicitação do titular pelo app")
    else:
        return False
    return True
