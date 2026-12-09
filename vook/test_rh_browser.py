"""Capital Nutri RH no Chromium real: envio pelo celular, leitura, banco de talentos, busca, funil, WhatsApp e OCR de foto.
Uso: CHROMIUM_BIN=/caminho/chrome python test_rh_browser.py   (requer: pip install playwright)"""
import io
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent


def docx(path, text):
    paragraphs = "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in text.split("\n"))
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", f'<w:document xmlns:w="x"><w:body>{paragraphs}</w:body></w:document>')


def journey(base, tmp):
    cv = Path(tmp) / "curriculo.docx"
    docx(cv, "LUCAS ANDRADE\nPadeiro - Padaria Pão de Ouro Ltda\n02/2020 - 11/2024\nFermentação natural e pães artesanais\nCurso de Boas Práticas de Fabricação")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
        errors = []
        phone = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        page = phone.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(base + "/")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("link", name="Quero enviar meu currículo").click()
        page.get_by_label("Nome completo").fill("Lucas Andrade Souza")
        page.get_by_label("WhatsApp com DDD").fill("(61) 99999-1212")
        page.get_by_label("Cidade", exact=True).fill("Brasília")
        page.get_by_label("Bairro").fill("Asa Norte")
        page.get_by_label("Profissão principal").fill("Padeiro")
        page.locator("#role-search").fill("confeit")
        page.get_by_role("button", name="Confeiteiro", exact=True).click()
        page.get_by_role("button", name="+ Adicionar uma experiência").click()
        page.locator("[data-k=company]").fill("Padaria Pão de Ouro")
        page.locator("[data-k=time]").fill("4 anos")
        page.locator("input[name=file]").set_input_files(str(cv))
        page.locator("input[name=consent]").check()
        page.locator("input[name=bank_consent]").check()
        page.get_by_role("button", name="Enviar currículo").click()
        expect(page.get_by_role("heading", name="Currículo enviado!")).to_be_visible()
        protocol = page.locator("#protocol").text_content()
        assert re.fullmatch(r"CNR-[A-Z2-9]{6}", protocol), protocol
        # envio sem consentimento é bloqueado no navegador
        page2 = phone.new_page()
        page2.goto(base + "/curriculo")
        page2.get_by_label("Nome completo").fill("Teste Sem Aceite")
        page2.get_by_label("WhatsApp com DDD").fill("61988880000")
        page2.get_by_label("Cidade", exact=True).fill("Gama")
        page2.get_by_label("Profissão principal").fill("Atendente")
        page2.locator("textarea[name=experience_text]").fill("Trabalhei como atendente em loja.")
        page2.get_by_role("button", name="Enviar currículo").click()
        expect(page2.get_by_role("alert")).to_contain_text("autorização")

        # foto do currículo (imagem) enviada pelo celular
        doc = browser.new_page(viewport={"width": 900, "height": 420})
        doc.set_content("<body style='margin:0;background:#fff;font:30px/1.7 Arial;padding:30px;color:#222'>CURRICULO<br>Chapeiro - Lanchonete Boa Chapa<br>03/2021 - 06/2024<br>Hamburguer e lanches</body>")
        photo = str(Path(tmp) / "foto.png")
        doc.screenshot(path=photo)
        page3 = phone.new_page()
        page3.goto(base + "/curriculo")
        page3.get_by_label("Nome completo").fill("Bruno Foto Camargo")
        page3.get_by_label("WhatsApp com DDD").fill("61977771234")
        page3.get_by_label("Cidade", exact=True).fill("Taguatinga")
        page3.get_by_label("Profissão principal").fill("Chapeiro")
        page3.locator("input[name=camera]").set_input_files(photo)
        page3.locator("input[name=consent]").check()
        page3.get_by_role("button", name="Enviar currículo").click()
        expect(page3.get_by_role("heading", name="Currículo enviado!")).to_be_visible()

        # equipe
        time.sleep(1.5)
        team = browser.new_context(viewport={"width": 1280, "height": 900})
        adm = team.new_page()
        adm.on("pageerror", lambda e: errors.append(str(e)))
        adm.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        adm.goto(base + "/app")
        adm.get_by_role("button", name="Administração", exact=True).click()
        expect(adm.get_by_role("heading", name="Central de Inteligência de RH")).to_be_visible()
        adm.locator("nav .tabs button", has_text="Banco de talentos").click()
        adm.get_by_label("Pergunte em linguagem natural").fill("Mostre todos os padeiros cadastrados")
        adm.get_by_role("button", name="Buscar", exact=True).click()
        expect(adm.get_by_text("Funções: Padeiro")).to_be_visible()
        card = adm.get_by_role("article").filter(has=adm.get_by_role("heading", name="Lucas Andrade Souza"))
        expect(card).to_be_visible()
        expect(card.get_by_text("Por que apareceu:")).to_be_visible()
        card.get_by_role("button", name="Abrir perfil").click()
        expect(adm.get_by_text("Protocolo " + protocol)).to_be_visible()
        expect(adm.get_by_text("Lido automaticamente").first).to_be_visible()
        expect(adm.get_by_text("Padaria Pão de Ouro", exact=False).first).to_be_visible()
        expect(adm.get_by_text("extraído do currículo").first).to_be_visible()
        # contato por WhatsApp com modelo
        adm.context.route("https://wa.me/**", lambda route: route.fulfill(status=200, content_type="text/html", body="wa"))
        adm.get_by_text("Mensagem no WhatsApp").first.click()
        adm.locator("[data-rhwa-select]").first.select_option(label="RH · Convite para entrevista")
        assert "Oi, Lucas!" in adm.locator("[data-rhwa-text]").first.input_value()
        with adm.expect_popup() as popup:
            adm.get_by_role("button", name="Abrir no WhatsApp").first.click()
        popup.value.wait_for_load_state()
        assert popup.value.url.startswith("https://wa.me/5561999991212?text=")
        popup.value.close()

        # OCR da foto no navegador da equipe
        adm.locator("[data-rh-back]").first.click()
        adm.get_by_label("Pergunte em linguagem natural").fill("chapeiros")
        adm.get_by_role("button", name="Buscar", exact=True).click()
        adm.get_by_role("article").filter(has=adm.get_by_role("heading", name="Bruno Foto Camargo")).get_by_role("button", name="Abrir perfil").click()
        expect(adm.get_by_text("Aguardando leitura").first.or_(adm.get_by_text("Revisar manualmente").first)).to_be_visible()
        adm.get_by_role("button", name="Ler imagem neste navegador").click()
        expect(adm.get_by_text("Lido automaticamente").first).to_be_visible(timeout=150000)
        expect(adm.get_by_text("Lanchonete Boa Chapa", exact=False).first).to_be_visible()

        # processos, funil e matching
        adm.locator("nav .tabs button", has_text="Processos seletivos").click()
        adm.get_by_role("button", name="Abrir funil").first.click()
        expect(adm.get_by_role("heading", name="Pré-selecionado").first).to_be_visible()
        adm.get_by_role("button", name="Sugerir candidatos").first.click()
        expect(adm.get_by_text("Candidatos sugeridos pelo banco de talentos")).to_be_visible()
        expect(adm.get_by_text("A decisão é sempre humana", exact=False)).to_be_visible()
        adm.get_by_role("button", name="Incluir no processo").first.click()
        expect(adm.locator("#notice")).to_have_text("Alteração registrada.")
        adm.locator("[data-rh-move]").first.select_option(label="Em análise")
        expect(adm.locator("#notice")).to_have_text("Alteração registrada.")
        assert adm.evaluate("document.documentElement.scrollWidth <= innerWidth")
        # painel e pendências
        adm.locator("nav .tabs button", has_text="Painel RH").click()
        expect(adm.get_by_text("Currículos recebidos hoje")).to_be_visible()
        assert not errors, errors
        browser.close()
    print("Fluxo RH no Chromium aprovado: envio pelo celular (Word e foto), leitura, perfil com origem dos dados, busca em linguagem natural, WhatsApp com modelo, OCR no navegador, matching e funil.")


def main():
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        base = f"http://127.0.0.1:{port}"
        env = {**os.environ, "PORT": str(port), "VOOK_DEMO": "1", "VOOK_MODE": "rh", "VOOK_LOG_REQUESTS": "0", "VOOK_DB": str(Path(tmp) / "t.sqlite")}
        with subprocess.Popen([sys.executable, str(ROOT / "app.py")], env=env, stdout=subprocess.DEVNULL) as server:
            try:
                for _ in range(80):
                    try:
                        urllib.request.urlopen(base + "/healthz", timeout=1)
                        break
                    except OSError:
                        time.sleep(.1)
                journey(base, tmp)
            finally:
                server.terminate()


if __name__ == "__main__":
    main()
