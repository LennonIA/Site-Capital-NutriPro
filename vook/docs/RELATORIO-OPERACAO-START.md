# Vook · Operação Start — Relatório de entrega

Data: 27/11/2026 · Versão `start-1.0.0` · Base: `Vook-Premium-MVP_1.zip` (preservado no primeiro commit do histórico).

## 1. Auditoria inicial (antes das alterações)

Testes originais executados sobre o ZIP sem modificação: **3/3 aprovados** (Empregos HTTP, Freelance/Serviços HTTP, catálogo com 163 profissões).
O teste de navegador original nunca tinha rodado (bloqueado no ambiente anterior).

Principais bloqueios para uso comercial encontrados:
- Servidor de desenvolvimento (`http.server`) como único servidor; sem healthcheck, logs ou backups.
- Sessões guardadas em texto puro; sem limite de tentativas de login; sem verificação de e-mail, recuperação de senha ou MFA de administrador.
- Sem aceite de termos/privacidade no cadastro; sem landing page nem captação de interessados.
- Nenhuma monetização real (tabela `plans` apenas informativa, “cobrança indisponível”).
- Esquema criado por `CREATE IF NOT EXISTS` sem versionamento de migrações.
- Contas demo com senha fixa poderiam existir em qualquer ambiente.

## 2. O que foi feito (por fase)

**Fase 1 — Publicação e segurança:** núcleo HTTP único (local + WSGI/gunicorn), Dockerfile, Railway/Render, `/healthz`, logs JSON, Sentry opcional,
migrações versionadas (001–004), backups automáticos e restauração, ambientes (`development/demo/staging/production`), bloqueio de demo em produção,
sessões com hash SHA-256, expiração por perfil (7 dias; admin 12 h), limite de tentativas (login, cadastro, recuperação, pré-cadastro),
verificação de e-mail, recuperação e troca de senha, MFA TOTP obrigatório para administração em produção, verificação de origem (CSRF),
CSP sem scripts/estilos inline, HSTS, `X-Frame-Options`, remoção de caracteres de controle, bloqueio de PDFs com conteúdo ativo, auditoria com IP.

**Fase 2 — Monetização:** tabela de preços administrável com vigência e histórico (valores iniciais do briefing), aceite versionado das condições comerciais,
Vook Contrata (avulso R$ 1.090, pacotes R$ 890/790/690, 20+ negociável), Freelance (R$ 19,90/diária, assinatura R$ 199 com 15 confirmações e excedente),
Serviços (R$ 29,90/conexão confirmada), eventos faturáveis (um por processo), faturas consolidadas idempotentes, registro manual de pagamento (parcial, sem excedente,
referência única), cancelamento e estorno, contestação de cobrança e não comparecimento, cupons (créditos e desconto), custos operacionais, Garantia Vook completa.
Nenhum provedor de cobrança foi ativado.

**Fase 3 — Validação:** ver seção 3.

**Fase 4 — Aquisição:** landing page com “Quero contratar” / “Quero trabalhar”, preços lidos da tabela vigente (não fixos no HTML), selo de fase piloto,
pré-cadastro com consentimento LGPD, captura de origem (UTM), proteção contra robôs; CRM das Empresas Fundadoras (status, contatos, reuniões, feedback,
vínculo com conta, liberação de créditos promocionais, conversão); Painel do fundador com filtros por período, cidade, empresa, setor, profissão e modalidade;
9 minutas jurídicas em `/legal`.

**Fase 5 — Integrações:** Vook Scan com níveis de comprovação e leitura no aparelho (sem API paga); e-mail transacional pela Brevo (API HTTPS) ou SMTP, com preferências; WhatsApp por links `wa.me` com modelos editáveis; importação oficial da CBO.

## 3. Resultado dos testes (executados nesta entrega)

| Suíte | Resultado |
|---|---|
| `test_flow.py` (Empregos, HTTP) | aprovado |
| `test_flow.py --gigs` (Freelance/Serviços, HTTP) | aprovado |
| `test_premium.py` (catálogo) | aprovado — 481 profissões |
| `test_commercial.py` | **51/51 verificações aprovadas** |
| `test_scan_parser.js` | 8/8 (extrator de função, empresa e período; não extrai CPF/salário) |
| `test_flow.py --browser` (Chromium real, desktop + celular) | aprovado — inclui contratação com aceite de preço, fatura, pagamento Pix manual, Garantia, áudio, pré-cadastro mobile, WhatsApp (botão, modelos, registro) e **foto → OCR no aparelho → 3/3 campos → envio** |
| `test_contrast.js` (WCAG 2.2 AA) | **0 falhas em 52 telas** (desktop e 390 px); controle negativo confirmou que a auditoria detecta falhas |
| Responsividade | sem rolagem horizontal em todas as abas dos 3 perfis (1280 px e 390 px) e na landing (360 px) |
| Modo produção com gunicorn | `/healthz` ok, HSTS, cookie `Secure`, login demo recusado, backup automático criado |
| Sintaxe JS | `node --check` em todos os arquivos |

Cobertura dos 23 itens obrigatórios: cadastro empresarial e profissional; login, recuperação de senha; vaga; candidatura; compatibilidade; convite; entrevista;
contratação; cobrança; pagamento; solicitação e utilização de garantia; freelance; serviços; avaliação bilateral; profissões; notificações; segurança;
persistência; responsividade; Vook Elevate; backup e restauração — todos com teste automatizado. Falhas testadas: permissões, duplicidades (fatura, pagamento,
cupom, garantia, pré-cadastro), cancelamentos (antes do início, tardio, pelo profissional), cobrança indevida (preço retroativo, excedente de pagamento).

**Não testado:** áudio audível em aparelhos reais (testado reprodução no navegador), leitores de tela, envio real pela Brevo, OCR com fotos reais de celular e de carteira de trabalho física (testado com documento impresso sintético), abertura real do WhatsApp (testado o link gerado), deploy em Railway/Render.

## 4. Pendências e riscos

1. **Revisão jurídica** das minutas (razão social, CNPJ, DPO, foro, nota fiscal, multa/juros, enquadramento freelance por setor, base legal do Scan).
2. **E-mail (Brevo)**: implementado e testado contra um servidor simulado; o primeiro envio real depende da sua chave de API e do remetente verificado. Sem isso, a recuperação de senha depende do administrador (“Gerar link de senha”).
3. **PostgreSQL**: necessário apenas para múltiplas instâncias; exige portar SQL específico do SQLite (`unixepoch`, `INSERT OR IGNORE`).
4. **Cobrança automática** (Asaas/Mercado Pago): pendente da sua aprovação; o campo `billing_provider` só aceita `manual`.
5. **Vook Scan**: leitura gratuita no aparelho; escrita à mão e PDF exigem preenchimento manual. **Arquivos** ficam no banco (até 1 MB, acesso restrito e auditado), sem antivírus externo nem criptografia própria — usar com volume real moderado.
6. **Backup externo** (fora do servidor) ainda não automatizado.
7. **Selos e reputação** dependem de volume; no piloto quase ninguém terá média (exige 3 avaliadores).
8. WhatsApp Business oficial, push e mapas: não implementados.

## 5. Checklist de lançamento comercial

- [ ] Criar conta no Railway, conectar o repositório (Root Directory `vook`), criar volume `/data`
- [ ] Definir `VOOK_ENV=production`, `VOOK_PUBLIC_URL`, `VOOK_ADMIN_EMAIL`, `VOOK_ADMIN_PASSWORD`
- [ ] Gerar domínio e/ou apontar domínio próprio; conferir `https://.../healthz`
- [ ] Entrar como administrador, ativar verificação em duas etapas, trocar a senha inicial
- [ ] Preencher chave Pix e instruções em *Preços e regras*; revisar valores e prazos
- [ ] Brevo: criar conta, verificar remetente, gerar chave de API, definir `BREVO_API_KEY` e `VOOK_MAIL_FROM`; testar em Contas › Enviar e-mail de teste
- [ ] Em Preços e regras: razão social (como no CNPJ 45.544.215/0001-01), WhatsApp da Vook, e-mail de atendimento e de privacidade, endereço
- [ ] Conferir as minutas (`/legal/...`, já puxam razão social/CNPJ das configurações), definir o encarregado (DPO) e enviar para revisão jurídica
- [ ] Criar cupom `FUNDADORA` (ex.: 1 contratação cortesia) para as primeiras empresas
- [ ] Teste real: criar 1 empresa e 1 profissional verdadeiros, publicar vaga, contratar, confirmar início, gerar fatura, registrar Pix
- [ ] Configurar UptimeRobot no `/healthz` e baixar o primeiro backup para fora do servidor
- [ ] Divulgar a landing com UTM (`?utm_source=whatsapp&utm_campaign=lancamento`) e acompanhar em *Fundadoras*
