# Vook — Sua história abre portas.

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

Windows: execute `INICIAR-VOOK.bat`. Abra http://127.0.0.1:8000 (landing) e http://127.0.0.1:8000/app (app).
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
   e opcionalmente SMTP (`VOOK_SMTP_HOST`, `VOOK_SMTP_USER`, `VOOK_SMTP_PASSWORD`, `VOOK_MAIL_FROM`). O Dockerfile já define `VOOK_DB=/data/vook.sqlite` e backups em `/data/backups`.
5. *Settings → Networking → Generate Domain* (ou conecte seu domínio `.com.br`).
6. Acesse `/app`, entre com o e-mail do administrador e **ative a verificação em duas etapas** (obrigatória). Depois troque a senha inicial.
7. Em *Preços e regras*, cadastre a **chave Pix** e as instruções de pagamento.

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

## 4. Custos operacionais estimados (piloto)

> Estimativas de referência em 11/2026 — confirme nos sites antes de contratar. Nada foi contratado.

| Item | Opção | Estimativa mensal |
|---|---|---|
| Hospedagem | Railway Hobby (contêiner + volume 1 GB) | US$ 5–10 (≈ R$ 30–60) |
| Alternativa | Render Starter + disco 1 GB | US$ 7–8 (≈ R$ 40–45) |
| Domínio `.com.br` | registro.br | ≈ R$ 40/ano |
| E-mail transacional | Brevo ou Resend (camada gratuita) | R$ 0 até ~3.000 e-mails/mês |
| Monitoramento de erros | Sentry (plano gratuito) | R$ 0 |
| IA do Vook Scan (opcional) | Claude Opus 5.5 (US$ 4 / US$ 20 por milhão de tokens) | ≈ R$ 0,10–0,30 por documento |
| Cobrança automática (futuro) | Asaas / Mercado Pago | tarifa por Pix/boleto recebido |
| **Total para começar** | | **≈ R$ 35–70/mês** |

## 5. Contas externas e APIs

| Necessária para | Serviço | Status |
|---|---|---|
| Publicar | Railway ou Render + GitHub | **necessária** |
| Endereço próprio | registro.br (domínio) | recomendada |
| Confirmação de e-mail e recuperação de senha automáticas | SMTP (Brevo, Resend, SES) | recomendada — sem ela, use “Gerar link de senha” em Contas |
| Monitoramento | Sentry, UptimeRobot | opcional |
| Leitura de documentos por IA | Anthropic API (`ANTHROPIC_API_KEY`, `VOOK_SCAN_AI=1`, `pip install anthropic`) | opcional — preparado e desligado |
| Cobrança automática | Asaas / Mercado Pago | **não ativada** (requer sua aprovação) |
| WhatsApp | WhatsApp Business API oficial (Meta) | não implementado |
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

**Parcialmente operacionais:** e-mails transacionais (funcionam com SMTP configurado; sem ele ficam na fila); Vook Scan (revisão manual; IA preparada e desligada).

**Dependentes de integração externa (não ativos):** cobrança automática (Asaas/Mercado Pago), WhatsApp Business, push, OCR/IA do Scan sem chave, mapas/distância real.

**Ausentes:** PostgreSQL em execução, emissão de nota fiscal, app nativo nas lojas.

## 7. Testes

```bash
python test_flow.py            # Empregos ponta a ponta (HTTP)
python test_flow.py --gigs     # Freelance e Serviços ponta a ponta
python test_premium.py         # catálogo de profissões
python test_commercial.py      # 47 verificações: segurança, cobrança, garantia, financeiro, leads, catálogo, Scan, migração, backup
CHROMIUM_BIN=/caminho/chrome python test_flow.py --browser   # navegador real (requer `pip install playwright`)
node test_contrast.js http://127.0.0.1:8000                  # contraste WCAG AA em 52 telas (servidor demo rodando)
```

Relatório completo: `docs/RELATORIO-OPERACAO-START.md`.
