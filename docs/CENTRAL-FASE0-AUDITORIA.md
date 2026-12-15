# Central de Gestão Capital Nutri — Fase 0: auditoria, preservação e isolamento

Data: 2026-12-14 · Estado de produção auditado: `main` @ `3c39747` (PR #5). **Nenhum arquivo de produção foi alterado nesta fase.** Este documento é a única mudança.

## 1. O que existe hoje (e não será tocado)

| Área | Arquivos | Observação |
|---|---|---|
| Site institucional | `public/index.html`, `public/css/styles.css`, `public/js/app.js`, `config.js`, `insights/*`, `404.html` | CSS e JS globais do site. A Central **não** os usa nem os altera. |
| Leads comerciais | `api/leads.js`, `lib/core.js`, `lib/supabase.js`, tabela `leads` | Formulário público, rate limit, LGPD. |
| Painel de leads | `admin/index.html`, `public/js/admin.js`, `api/admin.js` | Basic Auth (`ADMIN_USER`/`ADMIN_PASS`). |
| Currículos | `public/curriculo.html`, `termo-curriculo.html`, `api/curriculos.js`, `lib/curriculos.js`, `cv-*.js`, `regioes.json`, `admin/curriculos.html`, tabela `candidatos`, bucket privado `curriculos` | Em produção, com dados reais de candidatos. |
| Manutenção | `api/keepalive.js` (cron diário), `api/content.js` (artigos, sitemap, robots) | |
| Testes | `tests/curriculos.test.js` (11 testes) | Só cobre currículos. Não há teste de regressão para leads/site. |
| Legado em outra stack | `vook/` (Python, 77 arquivos) | **Não é publicado** (`.vercelignore`). Tem módulos de RH (clientes, processos, colaboradores) úteis só como referência de regras de negócio. |

Stack: Node 22, **zero dependências**, Vercel (Hobby) com funções em `api/`, Supabase por REST com a chave `service_role` só no servidor, RLS ligada e sem política pública. Variáveis de ambiente existentes (só em *Production*): `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `IP_HASH_SALT`, `ADMIN_USER`, `ADMIN_PASS`.

Dependências entre módulos: `lib/supabase.js` é usado por leads, currículos e keepalive; `api/admin.js` serve os dois painéis atuais; `vercel.json` concentra rewrites, cron e cabeçalhos de segurança. Esses três pontos são os de maior risco para a Central.

## 2. Restrições técnicas que moldam a Central

1. **Limite de funções (Vercel Hobby): 12.** Hoje são 5. A Central deve usar **uma única função roteadora** (`api/central.js?route=...`), como o painel atual já faz.
2. **CSP global restritiva** (`script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`) e `Permissions-Policy: camera=()`. A Central precisa de câmera (fotos em visita), vídeo e, possivelmente, fontes externas. Isso exige uma regra de cabeçalho **só para `/central/*`**, sem afrouxar a política do site. Precisa ser verificada em teste (a ordem/mescla de regras de `headers` na Vercel deve ser confirmada num deploy de teste antes de depender dela).
3. **O navegador não pode falar com o Supabase** (CSP `connect-src 'self'`). Toda a Central passa pelas nossas funções, o que combina com o modelo atual: a segurança é aplicada **no servidor** e no banco.
4. **Sem ambiente de teste hoje.** As variáveis existem só em *Production*; previews da Vercel não conseguem gravar. Preciso de: (a) variáveis também em *Preview*, apontando para (b) um **segundo projeto Supabase** gratuito, só de testes, com dados demonstrativos identificados.
5. **Autenticação atual é inadequada para a Central.** Basic Auth com uma senha única compartilhada contraria a exigência de usuário individual, perfis, revogação, auditoria e MFA. O painel atual **continua como está**; a Central terá autenticação própria.

## 3. Decisões que dependem de você (preciso delas antes de codar a Fase 1)

**D1 — Autenticação.** Recomendo **Supabase Auth** (e-mail+senha, recuperação de senha, MFA TOTP, sessões revogáveis), com a nossa função validando o token em toda chamada e o banco aplicando RLS. Alternativa: usuários próprios com senha em hash e cookie assinado (zero dependência, mas recuperação de senha e MFA eu teria que construir). Pré-requisito da recomendação: um **remetente de e-mail** (SMTP próprio; o do Supabase gratuito envia poucos e-mails por hora). Brevo tem plano gratuito, mas é um serviço novo e precisa da sua autorização.

**D2 — Banco para dados reais.** Hoje é o plano gratuito do Supabase, que **não oferece backup restaurável** e pausa por inatividade. Para faturamento, contratos e dados de clientes, recomendo o **plano Pro (≈ US$ 25/mês)** antes de lançar dado financeiro real. Não contrato nada sem sua ordem.

**D3 — Vídeos e arquivos grandes.** Plano gratuito: 1 GB de armazenamento. Vídeos de treinamento ficam melhor em um serviço de vídeo (YouTube não listado ou Vimeo) incorporado, em vez do Supabase. Decisão de custo e privacidade sua.

**D4 — IA sobre contratos e consultas.** Usa um serviço externo pago e envia texto do contrato para fora. Só entra na Fase 4, depois de aprovação sua e análise LGPD (conforme o seu próprio requisito).

**D5 — Imagens de referência.** Não chegaram nas duas mensagens. Sem elas, farei a estética pela descrição e paleta; me envie para eu ajustar.

## 4. Plano de isolamento (como a Central entra sem tocar no existente)

- **Rotas novas:** `/central/*` (páginas), `/api/central` (única função). Em `vercel.json` só **acrescento** rewrites; nenhuma linha existente é alterada.
- **Arquivos novos:** `central/` (páginas servidas após autenticação, fora de `public/`, como o admin atual), `public/central-assets/` (CSS e JS próprios, prefixo `cn-`), `lib/central/*`.
- **Estilo:** design tokens `--cn-*` em arquivo próprio, carregado só nas páginas da Central. Nada de `styles.css` do site.
- **Banco:** só tabelas novas com prefixo `central_` (RLS ligada, sem política pública, acesso por `service_role` no servidor + políticas por perfil). Scripts SQL **somente aditivos** e idempotentes (`create table if not exists`). Nenhuma alteração em `leads` e `candidatos`.
- **Integração com leads/currículos (CRM, RH):** leitura apenas, por uma camada que não altera os campos existentes; só com sua autorização.
- **Ligações no que existe:** no máximo um botão "Central de Gestão" no `admin/index.html`, e só se você quiser.

## 5. Plano de reversão

1. **Ponto de restauração:** produção = `main` @ `3c39747`. *(A tag `backup-pre-central-2026-12-14` foi criada localmente, mas o GitHub recusou o envio dela; veja a pendência abaixo.)*
2. **Reverter código:** cada entrega é um PR separado; desfazer = "Revert" do PR no GitHub (um clique) e a Vercel republica.
3. **Reverter rápido sem GitHub:** Vercel → Deployments → deploy anterior → *Promote to Production*.
4. **Banco:** as tabelas `central_*` são independentes; remover = `drop table central_*` (nada existente depende delas).
5. **Dados atuais (currículos e leads):** exportar do Supabase (Table Editor → Export CSV) antes de cada fase com SQL. Os **arquivos** dos currículos (bucket) não têm backup automático no plano gratuito.

## 6. Pendências desta fase

- [ ] **Tag de backup:** o GitHub não aceitou o envio. Faça em 1 minuto: GitHub → Releases → *Draft a new release* → criar tag `backup-pre-central-2026-12-14` apontando para `main` → publicar. (Ou autorize outro caminho.)
- [ ] **Exportar currículos e leads** (CSV) e guardar fora do GitHub.
- [ ] D1 a D5 acima.
- [ ] Criar o projeto Supabase de testes e as variáveis em *Preview*.
- [ ] Ampliar os testes de regressão (leads, site público, painel) **antes** de a Central tocar `vercel.json`.

## 7. Escopo e entrega por fases

Seguirei a ordem do seu texto (Fase 1 → 4) e **não declaro nada concluído sem teste**. A Fase 1 será entregue em partes publicáveis: (1) design system, login e perfis; (2) dashboard e navegação; (3) clientes e contratos; (4) financeiro e metas; (5) projetos e equipe. Cada parte vai por PR, com relatório (o que foi criado, reaproveitado, arquivos alterados, testes, riscos e reversão) e só publica com a sua autorização.
