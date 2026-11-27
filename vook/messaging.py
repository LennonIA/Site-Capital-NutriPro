"""Mensagens prontas para WhatsApp (click-to-chat).

Sem automação: a Vook abre o WhatsApp do próprio usuário com o texto preenchido e a pessoa toca em enviar.
Não há disparo em massa, API não oficial nem armazenamento de conversas. Cada envio por um administrador
é registrado no histórico do contato (Programa Empresas Fundadoras)."""
import commerce

# (chave, público, título, texto). Variáveis: {nome} {empresa} {funcao} {link}
DEFAULTS = [
    ("boas_vindas_empresa", "company", "Boas-vindas · empresa que se pré-cadastrou",
     "Oi, {nome}! Aqui é da Vook. Vi que a {empresa} fez o pré-cadastro, obrigado! A Vook ajuda empresas a contratar com mais segurança: "
     "vaga fixa, diária ou serviço, e você só paga quando contrata. Posso te explicar em 5 minutos como funciona?"),
    ("convite_fundadora", "company", "Convite · Empresa Fundadora",
     "Oi, {nome}, tudo bem? Estamos abrindo a Vook para as primeiras empresas da região e queria te convidar para ser uma empresa fundadora. "
     "Você publica vagas sem custo e as primeiras contratações têm condição especial. Em troca, só peço sua opinião sincera. Topa conhecer? {link}"),
    ("convite_cadastro_empresa", "company", "Convite · criar conta da empresa",
     "Oi, {nome}! Passando para te convidar a criar a conta da {empresa} na Vook: {link} Leva uns 3 minutos e já dá para publicar a primeira vaga."),
    ("pos_reuniao", "company", "Depois da reunião",
     "Oi, {nome}! Obrigado pela conversa. Resumindo o que combinamos: [escreva aqui os pontos combinados]. Qualquer dúvida é só me chamar por aqui."),
    ("followup_empresa", "company", "Retomar contato (sem resposta)",
     "Oi, {nome}! Retomando nosso contato sobre contratação na {empresa}. Ainda faz sentido conversarmos? Se não for o momento, sem problema, é só me avisar."),
    ("lembrete_pagamento", "company", "Lembrete de cobrança",
     "Oi, {nome}! Passando para lembrar da cobrança da Vook referente à {empresa}. O valor e a chave Pix estão em Financeiro, no app: {link} "
     "Se você já pagou, me manda o comprovante que eu dou baixa. Obrigado!"),
    ("garantia_aprovada", "company", "Garantia aprovada",
     "Oi, {nome}! Sua solicitação de reposição foi aprovada. Já abri uma nova seleção para a mesma função, sem custo. Dá uma olhada no app: {link}"),
    ("boas_vindas_profissional", "worker", "Boas-vindas · profissional",
     "Oi, {nome}! Bem-vindo(a) à Vook. Seu cadastro foi recebido. Para quem trabalha a Vook é sempre gratuita: você monta seu Vook ID, "
     "recebe vagas, diárias e serviços compatíveis e constrói seu histórico profissional. Quer ajuda para começar? {link}"),
    ("convite_profissional", "worker", "Convite · profissional",
     "Oi, {nome}! Estão aparecendo oportunidades para {funcao}. Cria seu perfil na Vook, é grátis e leva uns 3 minutos: {link}"),
    ("completar_perfil", "worker", "Completar perfil",
     "Oi, {nome}! Vi que seu perfil na Vook ainda está incompleto. Com função, cidade e disponibilidade preenchidas você passa a aparecer para as empresas. Dá uma olhada: {link}"),
    ("indicacao", "geral", "Indicar a Vook (botão Compartilhar)",
     "Oi! Conheci a Vook, plataforma brasileira que conecta empresas e profissionais para vagas, diárias e serviços. Para quem trabalha é grátis. Dá uma olhada: {link}"),
    ("suporte", "geral", "Falar com a Vook (botão do app)",
     "Olá, Vook! Preciso de ajuda com: "),
]
AUDIENCES = ("company", "worker", "geral")


def seed(db):
    for key, audience, title, body in DEFAULTS:
        db.execute("INSERT OR IGNORE INTO message_template(key,audience,title,body,updated) VALUES (?,?,?,?,unixepoch())",
                   (key, audience, title, body))


def templates(db):
    return [dict(r) for r in db.execute("SELECT key,audience,title,body FROM message_template ORDER BY audience,rowid")]


def public(db, public_url):
    """Dados públicos (landing e app): identificação da empresa, WhatsApp de atendimento e textos de compartilhar/suporte."""
    texts = {r["key"]: r["body"] for r in db.execute("SELECT key,body FROM message_template WHERE key IN ('indicacao','suporte')")}
    digits = "".join(ch for ch in commerce.setting(db, "support_whatsapp") if ch.isdigit())
    if digits and len(digits) <= 11:
        digits = "55" + digits
    return {
        "trade_name": commerce.setting(db, "company_trade_name") or "Vook",
        "legal_name": commerce.setting(db, "company_legal_name"),
        "cnpj": commerce.setting(db, "company_cnpj"),
        "support_email": commerce.setting(db, "support_email"),
        "whatsapp": digits,
        "share_text": texts.get("indicacao", "").replace("{link}", public_url + "/?utm_source=indicacao&utm_medium=whatsapp"),
        "support_text": texts.get("suporte", ""),
    }


def mutate(db, user, action, data, field, number, require):
    if user["role"] != "admin" or not action.startswith("w_"):
        return False
    if action == "w_template":
        key = field(data, "key", 60)
        require(db.execute("SELECT 1 FROM message_template WHERE key=?", (key,)).fetchone(), "Modelo inexistente.", 404)
        title, body = field(data, "title", 120), field(data, "body", 900, True)
        db.execute("UPDATE message_template SET title=?,body=?,updated_by=?,updated=unixepoch() WHERE key=?", (title, body, user["id"], key))
    elif action == "w_log":
        lead = db.execute("SELECT id FROM lead WHERE id=?", (number(data, "id", 1),)).fetchone()
        require(lead, "Contato inexistente.", 404)
        title = field(data, "title", 120)
        db.execute("INSERT INTO lead_event(lead_id,kind,body,author,created) VALUES (?,?,?,?,unixepoch())",
                   (lead["id"], "contato", f"WhatsApp aberto com a mensagem: {title}", user["id"]))
        db.execute("UPDATE lead SET status=CASE WHEN status='novo' THEN 'contatado' ELSE status END,updated=unixepoch() WHERE id=?", (lead["id"],))
    else:
        return False
    return True
