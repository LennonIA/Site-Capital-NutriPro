# Currículos e LGPD — guia da equipe

Este guia é operacional. **Não substitui a revisão de um(a) advogado(a)**; leve o termo (`public/termo-curriculo.html`) e a política (`public/privacidade.html`) para revisão antes de divulgar em larga escala.

## O que o sistema já faz
- Aceite obrigatório (18+ e Termo) com versão e data gravadas (`termo_versao`, `consentimento_em`).
- Consentimento separado e opcional para ficar 24 meses no banco de talentos.
- Arquivos em pasta privada; só o painel (login) acessa.
- Exclusão sob demanda (botão **Excluir** no painel apaga cadastro e arquivo).
- Exclusão automática dos vencidos (12/24 meses): rotina diária (`api/keepalive.js`).
- Busca sem critérios pessoais (idade, sexo, religião etc.).

## Regras para quem usa o painel
1. Use só para recrutamento. Não repasse currículos por grupos de WhatsApp ou e-mail aberto; envie a cada empresa apenas os candidatos adequados à vaga dela.
2. Não baixe e guarde currículos em pastas pessoais ou pen drives. Baixou e usou? Apague.
3. Não anote nas "Notas internas" dados sensíveis (saúde, religião, política, raça, sindicato) nem opiniões sobre aparência ou vida pessoal.
4. Senha forte e individual; troque se alguém sair da equipe.
5. Exporte CSV só quando necessário e apague o arquivo depois.

## Pedido de titular (acesso, correção, exclusão, revogação)
1. Chega em `contato@nutripro.com.br` (ou WhatsApp). Confirme quem é pelo nome e WhatsApp cadastrados.
2. Localize no painel (busque pelo nome) e atenda: corrigir (peça os dados corretos e atualize/recadastre), exportar (copie os dados dele) ou **Excluir**.
3. Responda em até **15 dias** dizendo o que foi feito.

## Incidente (vazamento, acesso indevido)
Troque `ADMIN_PASS`, avise o responsável da empresa na hora e, se houver risco relevante aos candidatos, comunique os titulares e a ANPD. Procure o(a) advogado(a).

## Pendências recomendadas
- Encarregado(a) de dados: Lennon Soares (nome já publicado no termo). Formalize a nomeação por escrito (um documento simples assinado pela empresa).
- Revisão jurídica dos textos e, se for compartilhar currículos com muitas empresas, contrato simples com cada empresa-cliente sobre uso dos dados (só para seleção, sem repasse).

## Aviso de currículo novo (Telegram / WhatsApp)
- A mensagem leva só: primeiro nome, cidade, função, protocolo e o link do painel. **Telefone, e-mail e arquivo nunca vão no aviso.**
- Mantenha o grupo do Telegram só com a equipe autorizada. Quem sair da equipe sai do grupo.
- Configuração na Vercel: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` e, opcional, `CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY`.
