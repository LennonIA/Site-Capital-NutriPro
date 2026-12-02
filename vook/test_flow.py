"""Run the browser journey on an isolated, temporary database."""
import http.cookiejar
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request


ROOT = Path(__file__).resolve().parent

def login(page, label):
    from playwright.sync_api import expect
    page.get_by_role("button", name=label, exact=True).click()
    expect(page.get_by_role("button",name="Sair")).to_be_visible()

def tab(page, name):
    page.get_by_role("navigation").get_by_role("button",name=name,exact=True).click()

def notify(page):
    from playwright.sync_api import expect
    expect(page.locator("#notice")).to_have_text("Alteração registrada.")

def post(context, base, action, data):
    return context.request.post(base+"/api/"+action,data=data)

def journey(base):
    from playwright.sync_api import expect, sync_playwright
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"),args=["--no-sandbox","--autoplay-policy=no-user-gesture-required"])
        corp=browser.new_context()
        person=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        company,worker=corp.new_page(),person.new_page()
        company.goto(base+"/app")
        login(company,"Empresa")
        company.locator("summary",has_text="Publicar vaga").click()
        company.get_by_label("Cargo",exact=True).fill("Salgadeiro")
        company.get_by_label("Remuneração em reais").fill("3500")
        company.get_by_label("Jornada e horário").fill("08h às 16h")
        company.get_by_label("Competências separadas por vírgula").fill("Modelagem")
        company.get_by_label("Descrição, requisitos e início").fill("Produção de salgados.")
        company.get_by_role("button",name="Publicar vaga").click()
        expect(company.get_by_role("heading",name="Salgadeiro")).to_be_visible()

        worker.goto(base+"/app")
        registration=worker.get_by_role("article").filter(has=worker.get_by_role("heading",name="Criar conta"))
        registration.get_by_label("Nome ou nome da empresa").fill("Pessoa Teste")
        registration.get_by_label("E-mail").fill("trabalhador@example.test")
        registration.get_by_label("Senha com pelo menos 12 caracteres").fill("senha-ficticia-2026")
        registration.locator("input[name=accept]").check()
        registration.get_by_role("button",name="Criar conta").click()
        expect(worker.get_by_role("heading",name="Vook ID · Passaporte Profissional")).to_be_visible()
        worker.get_by_label("Cidade",exact=True).fill("Brasília")
        worker.get_by_label("Funções (escolha uma ou mais)").fill("salgad")
        worker.get_by_role("button",name="Salgadeiro",exact=True).click()
        worker.get_by_label("Competências separadas por vírgula").fill("Modelagem")
        worker.get_by_label("Pretensão salarial em reais").fill("3000")
        worker.get_by_label("Mostrar meu perfil na busca das empresas").check()
        worker.get_by_role("button",name="Salvar perfil").click()
        notify(worker)
        tab(worker,"Encontrar vagas")
        target=worker.get_by_role("article").filter(has=worker.get_by_role("heading",name="Salgadeiro",exact=True))
        expect(target.get_by_text("100% de compatibilidade")).to_be_visible()
        assert worker.evaluate("document.documentElement.scrollWidth <= innerWidth")

        company.reload()
        tab(company,"Banco de talentos")
        candidate=company.get_by_role("article").filter(has=company.get_by_role("heading",name="Pessoa Teste"))
        expect(candidate.get_by_text("100% de compatibilidade")).to_be_visible()
        candidate.get_by_role("button",name="Convidar").click()
        notify(company)
        worker.reload()
        tab(worker,"Minhas seleções")
        worker.get_by_role("button",name="Aceitar convite").click()
        expect(worker.get_by_text("Em seleção",exact=True)).to_be_visible()
        pid=person.request.get(base+"/api/state").json()["processes"][0]["id"]
        assert post(person,base,"transition",{"process":pid,"stage":"hired"}).status==403
        company.reload()
        tab(company,"Seleções")
        company.get_by_label("Data e hora local da entrevista").fill("2099-01-01T10:00")
        company.get_by_role("button",name="Registrar entrevista").click()
        expect(company.get_by_text("Entrevista",exact=True)).to_be_visible()
        company.get_by_role("button",name="Enviar proposta").click()
        expect(company.get_by_text("Proposta",exact=True)).to_be_visible()
        worker.reload()
        tab(worker,"Minhas seleções")
        worker.get_by_role("button",name="Aceitar proposta").click()
        expect(worker.get_by_text("Proposta aceita",exact=True)).to_be_visible()
        company.reload()
        tab(company,"Seleções")
        company.get_by_label("Aceito as condições comerciais do Vook Contrata").check()
        expect(company.get_by_text("R$ 1.090,00",exact=False)).to_be_visible()
        company.get_by_role("button",name="Confirmar contratação").click()
        expect(company.get_by_text("Contratação confirmada",exact=True)).to_be_visible()
        company.get_by_role("button",name="Registrar experiência concluída").click()
        expect(company.get_by_text("Experiência concluída",exact=True)).to_be_visible()

        company.get_by_text("Avaliar experiência",exact=True).click()
        company.get_by_label("Pontual",exact=True).check()
        company.get_by_role("button",name="Enviar avaliação").click()
        notify(company)
        assert person.request.get(base+"/api/state").json()["reputation"]["count"]==0
        assert post(corp,base,"review",{"process":pid,"stars":4}).status==409
        worker.reload()
        tab(worker,"Minhas seleções")
        worker.get_by_text("Avaliar experiência",exact=True).click()
        worker.get_by_label("Paga em dia").check()
        worker.get_by_role("button",name="Enviar avaliação").click()
        notify(worker)
        tab(worker,"Vook ID")
        expect(worker.get_by_text("Salgadeiro · Padaria Horizonte")).to_be_visible()
        expect(worker.get_by_text("Pontual",exact=False)).to_be_visible()
        assert person.request.get(base+"/api/state").json()["reputation"]["average"] is None
        assert corp.request.get(base+"/api/state").json()["reputation"]["count"]==1
        worker.get_by_role("button",name="Criar link").click()
        shared=worker.get_by_role("link",name="Abrir passaporte compartilhável").get_attribute("href")
        public=browser.new_page()
        public.goto(shared)
        expect(public.get_by_role("heading",name="Pessoa Teste")).to_be_visible()
        worker.get_by_role("button",name="Revogar link").click()
        notify(worker)
        public.reload()
        expect(public.get_by_text("Passaporte indisponível.")).to_be_visible()

        worker.get_by_text("Contestar avaliação").click()
        worker.get_by_label("Motivo",exact=True).fill("Teste de moderação.")
        worker.get_by_role("button",name="Enviar contestação").click()
        notify(worker)
        assert person.request.get(base+"/api/state").json()["reputation"]["count"]==0
        assert post(person,base,"resolve",{"review":1,"decision":"maintained"}).status==404
        public.goto(base+"/app")
        login(public,"Administração")
        tab(public,"Contestações")
        public.get_by_role("button",name="Manter avaliação").click()
        expect(public.get_by_text("Mantida",exact=True)).to_be_visible()
        assert person.request.get(base+"/api/state").json()["reputation"]["count"]==1
        commercial_ui(browser,base,company,worker,public)
        print("Fluxo Chromium aprovado: cadastro, vaga, compatibilidade, convite, entrevista, proposta, contratação, avaliações, passaporte, moderação e permissões.")

AUDIO_SPY = """window.__plays=[];const _play=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){const r=_play.call(this);window.__plays.push({src:this.currentSrc||this.src,muted:this.muted});
r.then(()=>this.__ok=true).catch(()=>{});return r;};"""

def commercial_ui(browser,base,company,worker,admin):
    from playwright.sync_api import expect
    # Garantia, cobrança e pagamento manual pela interface
    company.reload()
    tab(company,"Seleções")
    expect(company.get_by_text("Início confirmado em",exact=False)).to_be_visible()
    tab(company,"Financeiro")
    expect(company.get_by_text("Faturável",exact=True)).to_be_visible()
    expect(company.get_by_role("heading",name="Garantia Vook")).to_be_visible()
    admin.reload()
    tab(admin,"Financeiro")
    admin.get_by_role("button",name="Gerar faturas pendentes").click()
    notify(admin)
    charge=admin.get_by_role("article").filter(has=admin.get_by_role("heading",name="Cobrança #1"))
    charge.get_by_text("Registrar pagamento recebido").click()
    charge.get_by_label("Referência (ID Pix / comprovante)").fill("E2E-TESTE-1")
    charge.get_by_role("button",name="Registrar pagamento").click()
    notify(admin)
    company.reload()
    tab(company,"Financeiro")
    expect(company.get_by_text("Paga",exact=True).first).to_be_visible()
    # Áudio Vook Elevate: arquivo válido, reprodução após sucesso e respeito à preferência
    page=browser.new_context().new_page()
    page.add_init_script(AUDIO_SPY)
    page.goto(base+"/app")
    meta=page.evaluate("""async()=>{const a=new Audio('/audio/vook-elevate.mp3');await new Promise((ok,no)=>{a.onloadedmetadata=ok;a.onerror=no});await a.play();return {d:a.duration,playing:!a.paused}}""")
    assert 2.0<meta["d"]<3.5 and meta["playing"], meta
    page.get_by_text("Som e acessibilidade").click()
    page.get_by_role("button",name="Ouvir Elevate").click()
    page.wait_for_timeout(300)
    assert any("vook-elevate" in p["src"] and not p["muted"] for p in page.evaluate("window.__plays")),"preview"
    page.get_by_label("Som Vook Elevate").uncheck()
    count=len(page.evaluate("window.__plays"))
    page.get_by_role("button",name="Ouvir Elevate").click()
    page.wait_for_timeout(200)
    assert len(page.evaluate("window.__plays"))==count,"som desativado não deve tocar"
    page.reload()
    page.get_by_text("Som e acessibilidade").click()
    expect(page.get_by_label("Som Vook Elevate")).not_to_be_checked()
    # Landing: pré-cadastro em celular, sem rolagem horizontal, com confirmação
    mobile=browser.new_context(viewport={"width":360,"height":740},is_mobile=True,has_touch=True).new_page()
    mobile.goto(base+"/")
    assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(mobile.get_by_text("Pré-cadastro recebido!")).to_be_hidden()
    mobile.get_by_role("link",name="Quero trabalhar").click()
    mobile.get_by_label("Seu nome").fill("Pessoa Landing")
    mobile.get_by_label("WhatsApp com DDD").fill("61 99999-1234")
    mobile.get_by_label("Cidade",exact=True).fill("Brasília")
    mobile.get_by_label("Profissão ou funções").fill("Garçom")
    mobile.get_by_label("Diárias (Freelance)").check()
    mobile.locator("input[name=consent]").check()
    mobile.get_by_role("button",name="Enviar pré-cadastro").click()
    expect(mobile.get_by_text("Pré-cadastro recebido!")).to_be_visible()
    admin.reload()
    tab(admin,"Fundadoras")
    expect(admin.get_by_role("heading",name="Pessoa Landing")).to_be_visible()
    whatsapp_ui(browser,base,admin)
    scan_ui(browser,base)
    print("Interface comercial aprovada: início, fatura, pagamento Pix manual, Garantia, áudio (preferência persistida) e pré-cadastro mobile.")

def whatsapp_ui(browser,base,admin):
    from playwright.sync_api import expect
    admin.context.request.post(base+"/api/c_setting",data={"key":"support_whatsapp","value":"(61) 99999-0000"})
    admin.reload()
    expect(admin.get_by_role("link",name="Falar com a Vook no WhatsApp")).to_have_attribute("href",__import__("re").compile(r"^https://wa\.me/5561999990000\?text="))
    tab(admin,"Fundadoras")
    card=admin.get_by_role("article").filter(has=admin.get_by_role("heading",name="Pessoa Landing"))
    card.get_by_text("Enviar mensagem no WhatsApp").click()
    card.get_by_label("Modelo").select_option(label="Boas-vindas · profissional")
    text=card.locator("[data-wa-text]").input_value()
    assert text.startswith("Oi, Pessoa!") and "gratuita" in text and "utm_source=whatsapp" in text, text
    admin.context.route("https://wa.me/**",lambda route:route.fulfill(status=200,content_type="text/html",body="wa"))
    with admin.expect_popup() as popup:
        card.get_by_role("button",name="Abrir no WhatsApp").click()
    popup.value.wait_for_load_state()
    assert popup.value.url.startswith("https://wa.me/5561999991234?text="),popup.value.url
    popup.value.close()
    admin.wait_for_timeout(600)
    admin.get_by_role("article").filter(has=admin.get_by_role("heading",name="Pessoa Landing")).locator("summary",has_text="Histórico").click()
    expect(admin.get_by_text("WhatsApp aberto com a mensagem: Boas-vindas · profissional")).to_be_visible()
    landing=browser.new_context().new_page()
    landing.goto(base+"/")
    expect(landing.locator("a[data-wa]")).to_be_visible()
    expect(landing.locator("[data-identity]")).to_contain_text("45.544.215/0001-01")

def scan_ui(browser,base):
    """Foto do documento -> leitura no aparelho (OCR) -> conferência -> envio. Sem API paga."""
    import tempfile
    from playwright.sync_api import expect
    doc=browser.new_page(viewport={"width":900,"height":420})
    doc.set_content("<body style='margin:0;background:#f4f1e8;font:30px/1.7 Arial;padding:30px;color:#222'><b>CONTRATO DE TRABALHO</b><br>Empregador: PADARIA SOL LTDA<br>Cargo: Padeiro<br>Data de admissão: 01/03/2021<br>Data de saída: 15/08/2023</body>")
    image=str(Path(tempfile.mkdtemp())/"documento.png")
    doc.screenshot(path=image)
    page=browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True).new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
    page.goto(base+"/app")
    login(page,"Profissional")
    tab(page,"Vook ID")
    page.locator("input[name=camera]").set_input_files(image)
    page.get_by_role("button",name="Ler dados do documento").click()
    expect(page.locator("[data-scan-status]")).to_contain_text("Lemos 3 de 3 campos",timeout=150000)
    assert page.locator("input[name=funcao]").input_value()=="Padeiro"
    assert page.locator("input[name=empresa]").input_value()=="PADARIA SOL LTDA"
    assert page.locator("input[name=periodo]").input_value()=="03/2021 a 08/2023"
    page.locator("input[name=title]").fill("CTPS fotografada")
    page.locator("[data-submit=g_scan] input[name=ack]").check()
    page.get_by_role("button",name="Enviar evidência").click()
    expect(page.locator("#vook-success")).to_be_visible()
    expect(page.get_by_text("Aguardando a análise da equipe Vook.")).to_be_visible()
    assert not errors, errors
    print("Scan no aparelho aprovado: foto -> OCR local -> 3/3 campos -> envio pendente de análise, sem erros de CSP.")

def client(base):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def call(action, data=None, expected=200):
        request = urllib.request.Request(base + "/api/" + action,
            data=json.dumps(data).encode() if data is not None else None,
            headers={"Content-Type":"application/json"})
        try:
            response = opener.open(request, timeout=3)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            result = json.load(response)
            assert response.code == expected, (action, response.code, result)
            return result
    return call

def api_journey(base):
    company, worker, outsider, admin = [client(base) for _ in range(4)]
    for client_fn, role in ((company,"company"),(admin,"admin")):
        client_fn("login",{"email":role+"@vook.test","password":"Vook-demo-2026"})
    company("job",{"title":"Salgadeiro","city":"Brasília","skills":"Modelagem","salary":3500,
                   "schedule":"08h às 16h","contract":"CLT","description":"Produção de salgados."})
    job = company("state")["jobs"][0]["id"]
    worker("register",{"role":"worker","name":"Pessoa Teste","email":"test@example.test","password":"senha-ficticia-2026","accept":True})
    person = worker("state")["user"]["id"]
    profile = {"name":"Pessoa Teste","city":"Brasília","roles":"Salgadeiro","skills":"Modelagem","experience":"Dois anos",
               "salary":3000,"contract":"CLT","availability":"Empregado, mas aberto a propostas","visible":True}
    worker("profile",profile)
    assert not any(w["user_id"]==person for w in company("state")["talent"])
    company("invite",{"job":job,"worker":person},403)
    worker("profile",{**profile,"availability":"Disponível imediatamente"})
    assert worker("state")["jobs"][0]["match"]["score"]==100
    candidate = next(w for w in company("state")["talent"] if w["user_id"]==person)
    assert candidate["matches"][str(job)]["score"]==100 and "email" not in candidate
    outsider("apply",{"job":job},401)
    company("invite",{"job":job,"worker":person})
    company("invite",{"job":job,"worker":person},409)
    pid = worker("state")["processes"][0]["id"]
    outsider("register",{"role":"worker","name":"Outra Pessoa","email":"other@example.test","password":"senha-ficticia-2026","accept":True})
    outsider("message",{"process":pid,"body":"Teste de acesso"},403)
    worker("transition",{"process":pid,"stage":"hired"},403)
    for account, stage in ((worker,"accepted"),(company,"interview"),(company,"offer"),
                           (worker,"agreed"),(company,"hired"),(company,"completed")):
        account("transition",{"process":pid,"stage":stage,"interview":"2099-01-01T10:00","accept_commercial":True})
        assert worker("state")["processes"][0]["stage"]==stage
    company("message",{"process":pid,"body":"Experiência concluída."})
    assert worker("state")["processes"][0]["messages"][0]["body"]=="Experiência concluída."
    company("review",{"process":pid,"stars":5,"praise":["Pontual"]})
    assert worker("state")["reputation"]["count"]==0
    company("review",{"process":pid,"stars":5},409)
    worker("review",{"process":pid,"stars":4,"praise":["Paga em dia"]})
    assert company("state")["reputation"]["count"]==1
    rep=worker("state")["reputation"]
    assert rep["average"] is None and rep["received"][0]["praise"]=="Pontual"
    worker("passport",{})
    token=worker("state")["passport"]
    public=outsider("passport/"+token)
    assert public["name"]=="Pessoa Teste" and "email" not in public and "salary" not in public
    worker("passport",{})
    outsider("passport/"+token,expected=404)
    review=rep["received"][0]["id"]
    worker("dispute",{"review":review,"reason":"Teste de moderação"})
    assert worker("state")["reputation"]["count"]==0
    worker("resolve",{"review":review,"decision":"maintained"},404)
    admin("resolve",{"review":review,"decision":"maintained"})
    assert worker("state")["reputation"]["count"]==1
    company("close_job",{"job":job})
    assert job not in [item["id"] for item in worker("state")["jobs"]]
    with urllib.request.urlopen(base+"/app") as response:
        assert b"/app.js" in response.read()
    print("Fluxo HTTP aprovado: cadastro, vaga, compatibilidade, convite, entrevista, proposta, contratação, avaliações, passaporte, moderação e permissões.")

def gigs_journey(base, db_path):
    import base64
    import sqlite3
    company, worker, outsider, admin = [client(base) for _ in range(4)]
    for actor,role in ((company,"company"),(worker,"worker"),(admin,"admin")):
        actor("login",{"email":role+"@vook.test","password":"Vook-demo-2026"})
    worker_id=worker("state")["user"]["id"]
    company_id=company("state")["user"]["id"]
    now=int(time.time())
    prefs=dict(freelance=True,service=True,immediate=False,radar=True,region="Asa Norte",
               distance=10,hourly=35,daily=150,project=200)
    worker("g_profile",prefs)
    worker("g_slot",{"starts":now+300,"ends":now+18000})
    payload=dict(title="Padeiro",city="Brasilia",region="Asa Norte",salary=210,
                 contract="Demanda pontual · análise necessária", description="Produzir pães",
                 conditions="Avental fornecido no local.",price_unit="day",mode="freelance",
                 starts=now+600,ends=now+3600,ack=True)
    company("g_job",{**payload,"ack":False},400)
    company("g_job",{**payload,"contract":"MEI"},400)
    company("g_job",payload)
    jid=company("state")["jobs"][0]["id"]
    assert any(item["job_id"]==jid for item in worker("state")["alerts"])
    assert company("state")["talent"][0]["gig_matches"][str(jid)]["score"]==100
    company("invite",{"job":jid,"worker":worker_id})
    pid=worker("state")["processes"][0]["id"]
    worker("transition",{"process":pid,"stage":"accepted"},403)
    worker("g_transition",{"process":pid,"stage":"scheduled"},409)
    worker("g_transition",{"process":pid,"stage":"interested"})
    company("g_transition",{"process":pid,"stage":"conditions"})
    worker("g_transition",{"process":pid,"stage":"scheduled"})
    worker("g_transition",{"process":pid,"stage":"completed"},409)
    worker("review",{"process":pid,"stars":5},403)
    company("g_job",{**payload,"mode":"service","contract":"MEI","price_unit":"project"})
    service=company("state")["jobs"][0]["id"]
    company("invite",{"job":service,"worker":worker_id},409)
    worker("apply",{"job":service},409)
    outsider("g_case",{"id":1,"response":"Tentativa"},401)
    worker("g_incident",{"process":pid,"category":"Ocorrência","body":"Registro de teste."})
    case=admin("state")["incidents"][0]["id"]
    assert "incidents" not in company("state")
    admin("g_case",{"id":case,"response":"Verificado pela equipe."})
    assert worker("state")["processes"][0]["incident"][0]["status"]=="resolved"
    with sqlite3.connect(db_path) as fixture:
        fixture.execute("UPDATE demand SET starts=?, ends=? WHERE job_id=?",(now-300,now-60,jid))
    company("g_transition",{"process":pid,"stage":"completed"})
    assert worker("state")["processes"][0]["stage"]=="scheduled"
    worker("g_transition",{"process":pid,"stage":"completed"})
    assert worker("state")["processes"][0]["stage"]=="completed"
    company("review",{"process":pid,"stars":5,"praise":["Pontual"]})
    assert not worker("state")["freelance_reputation"]["count"]
    worker("review",{"process":pid,"stars":5,"praise":["Boa liderança"]})
    result=worker("state")
    assert result["freelance_reputation"]["count"]==1 and result["freelance_reputation"]["average"] is None
    assert result["by_role"][0]["total"]==1 and result["badges"]==[]
    worker("g_follow",{"id":company_id})
    assert worker("state")["processes"][0]["following"]
    company("g_team",{"name":"Eventos"})
    tid=company("state")["teams"][0]["id"]
    company("g_member",{"team":tid,"worker":worker_id})
    assert company("state")["teams"][0]["members"]==[worker_id]
    company("favorite",{"worker":worker_id})
    assert company("state")["talent"][0]["favorite"]
    company("g_rehire",{"process":pid,"starts":now+4000,"ends":now+5000})
    worker("g_transition",{"process":worker("state")["processes"][0]["id"],"stage":"closed","reason":"Outro compromisso"})
    assert company("state")["dashboard"]["Trabalhos realizados"]==1
    worker("apply",{"job":service})
    second=worker("state")["processes"][0]["id"]
    company("g_transition",{"process":second,"stage":"conditions"})
    worker("g_transition",{"process":second,"stage":"scheduled"})
    worker("g_transition",{"process":second,"stage":"closed","reason":"Imprevisto"})
    assert next(job for job in company("state")["jobs"] if job["id"]==service)["open"]
    doc={"title":"Contrato fictício","category":"Contrato de prestação de serviços","mime":"application/pdf","ack":True,
         "file":base64.b64encode(b"%PDF-1.4\nFixture de teste\n%%EOF\n").decode()}
    worker("g_scan",{**doc,"file":"nonsense!"},400)
    worker("g_scan",doc)
    docid=worker("state")["evidence"][0]["id"]
    company("evidence/"+str(docid),expected=404)
    admin("g_scan_review",{"id":docid,"decision":"approved","reason":"Evidência fictícia válida para teste."})
    assert "Experiência comprovada" in worker("state")["badges"]
    assert "Vook Verificado" not in worker("state")["badges"]
    worker("g_scan_remove",{"id":docid})
    assert worker("state")["badges"]==[]
    worker("g_read",{})
    assert all(alert["seen"] for alert in worker("state")["alerts"])
    print("Fluxo por demanda aprovado: modalidades, agenda, convite, aceite, cancelamento, conclusão bilateral, selos, Scan, Radar, recontratação e moderação.")

def main():
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
        sock.close()
        base=f"http://127.0.0.1:{port}"
        env={**os.environ,"PORT":str(port),"VOOK_DEMO":"1","VOOK_MODE":"marketplace","VOOK_LOG_REQUESTS":"0","VOOK_DB":str(Path(tmp)/"test.sqlite")}
        with subprocess.Popen([sys.executable,str(ROOT/"app.py")],env=env) as server:
            try:
                for _ in range(60):
                    try:
                        with urllib.request.urlopen(base+"/api/state",timeout=1) as response:
                            assert json.load(response)["demo"]
                        break
                    except OSError:
                        if server.poll() is not None:
                            raise
                        time.sleep(.1)
                if "--browser" in sys.argv:
                    journey(base)
                elif "--gigs" in sys.argv:
                    gigs_journey(base,env["VOOK_DB"])
                else:
                    api_journey(base)
            finally:
                server.terminate()

if __name__=="__main__":
    main()
