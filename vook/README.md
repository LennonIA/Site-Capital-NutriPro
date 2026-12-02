# Capital Nutri RH · Central de Inteligência de RH e Banco de Talentos

Evolução do projeto Vook para uso interno da Capital Nutri e de seus clientes: recebe currículos por um **link público** (celular, sem conta), lê e organiza os perfis, mantém um **banco de talentos pesquisável em linguagem natural**, conduz **processos seletivos** (abertura de lojas, reposição, temporários) com **funil Kanban**, matching explicável, entrevistas e acompanhamento de colaboradores.
O marketplace Vook original está **preservado e reservado** (Configurações → Módulos, ou `VOOK_MODE=marketplace`).

- Portal público de currículos: `/` e `/curriculo` (também `?vaga=ID` para uma vaga pública)
- Área da equipe: `/app` · Aviso de privacidade: `/legal/rh-aviso-de-privacidade`
- **Diagnóstico completo, testes, sugestões e pendências: `docs/AUDITORIA-CAPITAL-NUTRI-RH.md`**

Rodar localmente (Windows: `INICIAR-VOOK.bat`): `VOOK_DEMO=1 VOOK_DB=demo.sqlite python app.py` → http://127.0.0.1:8000 (dados fictícios; botões de acesso na tela de login).
Testes do RH: `python test_rh.py` · `CHROMIUM_BIN=... python test_rh_browser.py` · `node test_contrast.js http://127.0.0.1:8000`.
Leitura de currículos sem API paga: texto de PDF/Word (pypdf), OCR no servidor (Tesseract no Docker) ou OCR no navegador da equipe para fotos; revisão humana sempre possível.

---

## Vook (marketplace preservado) — Sua história abre portas.

Plataforma brasileira de empregabilidade: **Vook Empregos**, **Vook Freelance** e **Vook Serviços**, com um único Vook ID.
Versão **start-1.0.0 (Operação Start)** — preparada para piloto comercial. Profissionais usam de graça; empresas pagam por resultado.

- Página pública (landing + pré-cadastro): `/`
- Aplicativo: `/app`
- Documentos jurídicos (minutas): `/legal/...`
- Saúde do serviço: `/healthz`

---

## 1. Rodar localmente (demonstração)

Requer Python 3.11+. Nenhuma dependência externa.

```bash
VOOK_DEMO=1 VOOK_DB=vook-demo.sqlite python app.py
```

Windows: instale o Python (python.org, marcando “Add to PATH”), dê dois cliques em `INICIAR-VOOK.bat`. O navegador abre em http://127.0.0.1:8000 (página inicial); o app fica em `/app`.
No modo demonstração aparecem botões de acesso às contas fictícias (Empresa, Profissional, Administração · senha `Vook-demo-2026`).
Links de e-mail (confirmação, redefinição de senha) aparecem no terminal enquanto não houver SMTP.

## 2. Ambientes

| `VOOK_ENV` | Uso | Contas demo | Cookie Secure | MFA admin |
|---|---|---|---|---|
| `development` | máquina local | só com `VOOK_DEMO=1` | não | opcional (`VOOK_ADMIN_MFA=1`) |
| `demo` | apresentação | sim | não | opcional |
| `staging` | homologação | **não use demo** | `VOOK_SECURE_COOKIE=1` | `VOOK_ADMIN_MFA=1` |
| `production` | operação real | **bloqueado** (servidor recusa iniciar) e contas `@vook.test` desativadas | sim | **obrigatório** |

Todas as variáveis estão em `.env.example`. Nunca coloque credenciais no código ou no repositório.

## 3. Publicar (recomendação: Railway)

Arquitetura: um contêiner (Dockerfile) com **gunicorn** (1 processo, 8 threads), SQLite em **volume persistente** com WAL,
backups automáticos diários no volume, HTTPS fornecido pela plataforma.

**Por que SQLite e não PostgreSQL agora?** Para o piloto (centenas a poucos milhares de usuários), SQLite em volume é mais simples,
mais barato e mais rápido. O limite real é rodar uma única instância. O código centraliza o acesso ao banco (`connect()`) e as migrações
são versionadas; a migração para PostgreSQL é o passo seguinte quando houver necessidade de mais de uma instância (ver Pendências).

### Railway (passo a passo)
1. Crie conta em railway.com e escolha o plano Hobby.
2. *New Project → Deploy from GitHub repo* → este repositório. Em *Settings → Root Directory* informe `vook`.
3. *Add Volume* → mount path `/data`.
4. Em *Variables*, defina: `VOOK_ENV=production`, `VOOK_PUBLIC_URL=https://seu-dominio`, `VOOK_ADMIN_EMAIL`, `VOOK_ADMIN_PASSWORD` (12+ caracteres),
   `BREVO_API_KEY` e `VOOK_MAIL_FROM` (ver seção “E-mail com a Brevo”). O Dockerfile já define `VOOK_DB=/data/vook.sqlite` e backups em `/data/backups`.
5. *Settings → Networking → Generate Domain* (ou conecte seu domínio `.com.br`).
6. Acesse `/app`, entre com o e-mail do administrador e **ative a verificação em duas etapas** (obrigatória). Depois troque a senha inicial.
7. Em *Preços e regras*, cadastre a **chave Pix**, a **razão social**, o **WhatsApp da Vook** e o e-mail de privacidade.

### Render (alternativa)
`render.yaml` já está pronto (Blueprint com disco persistente em `/data`; ajuste `rootDir`). Disco persistente exige instância paga (Starter).

### Backups e recuperação
- Automático: a cada 24 h em `VOOK_BACKUP_DIR` (mantém 14). Arquivos `vook-AAAAMMDD-HHMMSS.sqlite.gz` com verificação de integridade.
- Manual: `python backup.py create --db /data/vook.sqlite --dir /data/backups`
- Restaurar (com o serviço parado): `python backup.py restore ARQUIVO --db /data/vook.sqlite` — o banco atual é preservado como `.antes-da-restauracao-*`.
- **Recomendado:** cópia fora do servidor (baixar semanalmente, ou Litestream para S3/R2). O volume sozinho não protege contra perda da conta.

### Migrações
Pasta `migrations/`, aplicadas uma vez cada, de forma atômica, na inicialização. Bancos da versão anterior (MVP Premium/TrampGo) são migrados preservando os dados (testado).

### Monitoramento e logs
Logs estruturados em JSON (requisições, erros, migrações). Erros: defina `SENTRY_DSN` (opcional). Disponibilidade: `/healthz` (use um monitor gratuito como UptimeRobot).

## 3.1 E-mail com a Brevo

O envio usa a **API HTTPS da Brevo** (e não SMTP) porque Railway e Render bloqueiam SMTP em planos de entrada.
1. Crie a conta em brevo.com (plano gratuito: 300 e-mails/dia).
2. Cadastre e **verifique o remetente** (Senders, Domains & Dedicated IPs → Senders). Com domínio próprio, autentique o domínio (DKIM/DMARC) para não cair no spam.
3. Gere uma **chave de API** (SMTP & API → API Keys). Use a chave de API, não a chave SMTP.
4. No Railway/Render, em *Variables*: `BREVO_API_KEY=<a chave>` e `VOOK_MAIL_FROM=Vook <remetente verificado>`. **Nunca** coloque a chave no repositório nem em conversas.
5. No app, entre como administrador → *Contas* → **Enviar e-mail de teste para mim**.
6. Se o teste falhar, o motivo aparece na lista de e-mails. Se a Brevo informar IP não autorizado, desative a restrição por IP nas configurações de segurança da conta (os IPs do Railway/Render mudam).

Foi testado contra um servidor simulado que segue o formato documentado da API v3 (envio, falha e descarte do link após o envio); o primeiro envio real depende da sua chave.

## 3.2 WhatsApp

Sem API e sem custo: o app abre o WhatsApp **da própria pessoa** com a mensagem pronta e ela toca em enviar (links `wa.me`). Não há disparo em massa nem envio automático.
- Botão **Falar com a Vook** (app e página inicial): aparece quando você cadastra o WhatsApp da Vook em *Preços e regras*.
- *Fundadoras*: em cada contato com telefone, **Enviar mensagem no WhatsApp** escolhe um modelo (boas-vindas, convite para empresa fundadora, convite para criar conta, pós-reunião, retomar contato, lembrete de cobrança, garantia aprovada, convite e completar perfil de profissional), preenche nome/empresa/link, deixa você editar, e registra o envio no histórico do contato.
- Os modelos são editáveis em *Fundadoras → Modelos de mensagem*.
- Para todos os usuários: **Indique a Vook** (Vook ID/Empresa) compartilha o convite pelo WhatsApp.
- Boas práticas (LGPD): só escreva para quem fez o pré-cadastro ou pediu contato e respeite quem pedir para parar.

## 3.3 Vook Scan sem custo

A foto do documento é lida **no aparelho do usuário** (OCR Tesseract.js embutido em `web/vendor/tesseract`, ~9 MB, carregado só quando o usuário toca em “Ler dados do documento”). Não há API paga, nem custo por documento, e a imagem não vai a terceiros.
Fluxo: fotografar (câmera do celular) ou escolher arquivo → o app corrige a rotação, reduz a foto para caber em 1 MB e lê o texto → sugere **função, empresa e período** (usando também o catálogo de profissões) → o trabalhador confere e corrige → envia → a equipe Vook analisa e define o nível de comprovação.
Limites: funciona bem com impressos e fotos nítidas; escrita à mão (carteira física antiga) e PDF exigem preenchimento manual. Extração não é verificação de autenticidade, e o app não guarda o texto bruto lido nem CPF/salário (só os três campos).

## 4. Custos operacionais estimados (piloto)

> Estimativas de referência em 11/2026 — confirme nos sites antes de contratar. Nada foi contratado.

| Item | Opção | Estimativa mensal |
|---|---|---|
| Hospedagem | Railway Hobby (contêiner + volume 1 GB) | US$ 5–10 (≈ R$ 30–60) |
| Alternativa | Render Starter + disco 1 GB | US$ 7–8 (≈ R$ 40–45) |
| Domínio `.com.br` | registro.br | ≈ R$ 40/ano |
| E-mail transacional | Brevo (plano gratuito: 300 e-mails/dia) | R$ 0 |
| Monitoramento de erros | Sentry (plano gratuito) | R$ 0 |
| Leitura de documentos (Vook Scan) | OCR no aparelho do usuário | **R$ 0** (sem API paga) |
| Cobrança automática (futuro) | Asaas / Mercado Pago | tarifa por Pix/boleto recebido |
| **Total para começar** | | **≈ R$ 35–70/mês** |

## 5. Contas externas e APIs

| Necessária para | Serviço | Status |
|---|---|---|
| Publicar | Railway ou Render + GitHub | **necessária** |
| Endereço próprio | registro.br (domínio) | recomendada |
| Confirmação de e-mail e recuperação de senha automáticas | Brevo (gratuito) | recomendada — sem ela, use “Gerar link de senha” em Contas |
| Monitoramento | Sentry, UptimeRobot | opcional |
| Leitura de documentos | nenhuma — roda no aparelho (Tesseract.js embutido) | não precisa de conta |
| Cobrança automática | Asaas / Mercado Pago | **não ativada** (requer sua aprovação) |
| WhatsApp | links `wa.me` (envio manual, grátis). API oficial só se um dia quiser envio automático | já funciona sem conta |
| Push | Web Push (VAPID) | não implementado |

## 6. Situação das funcionalidades

**Operacionais (testadas):** cadastro e login de empresas e profissionais; aceite de termos; confirmação de e-mail; recuperação e troca de senha;
bloqueio de tentativas; sessões com hash e expiração; MFA (TOTP) para administradores; proteção de origem (CSRF), cabeçalhos de segurança e CSP;
publicação de vagas e demandas; Vook Match; convites, candidaturas, entrevistas, propostas, contratação; agenda e conflitos; avaliações bilaterais,
elogios, selos, contestações; banco de talentos, favoritos, equipes, recontratação; passaporte Vook ID; Vook Radar interno com preferências;
bloqueio e denúncia; moderação; **Vook Contrata** (avulso, pacotes, negociados, cortesias), **Freelance** (diária e assinatura), **Serviços** (conexão);
tabela de preços com vigência e histórico; eventos faturáveis sem duplicidade; faturas; registro manual de pagamento Pix; estorno e cancelamento;
**Garantia Vook** completa; financeiro da empresa e da administração; cupons; custos; **Painel do fundador** com filtros; **landing page** e pré-cadastro;
**Programa Empresas Fundadoras** (CRM); catálogo com **481 profissões**, sinônimos, busca sem acento, seleção múltipla, sugestões, aprovação, fusão,
histórico e **importação da CBO oficial**; Vook Scan com níveis de comprovação e confirmação pelo trabalhador; backups; migrações; som Vook Elevate.

**Parcialmente operacionais:** e-mails transacionais (precisam da sua chave Brevo; sem ela ficam na fila); Vook Scan (leitura no aparelho + revisão manual da equipe).

**Dependentes de integração externa (não ativos):** cobrança automática (Asaas/Mercado Pago), WhatsApp Business API (envio automático), push, mapas/distância real.

**Ausentes:** PostgreSQL em execução, emissão de nota fiscal, app nativo nas lojas.

## 7. Testes

```bash
python test_flow.py            # Empregos ponta a ponta (HTTP)
python test_flow.py --gigs     # Freelance e Serviços ponta a ponta
python test_premium.py         # catálogo de profissões
python test_commercial.py      # 51 verificações: segurança, cobrança, garantia, financeiro, leads, catálogo, Scan, migração, backup
CHROMIUM_BIN=/caminho/chrome python test_flow.py --browser   # navegador real (requer `pip install playwright`)
node test_contrast.js http://127.0.0.1:8000                  # contraste WCAG AA em 52 telas (servidor demo rodando)
node test_scan_parser.js                                      # extrator do Vook Scan (8 verificações)
```

Relatório completo: `docs/RELATORIO-OPERACAO-START.md`.
