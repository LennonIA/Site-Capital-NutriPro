# Capital Nutri RH · Auditoria, diagnóstico e entrega

Data: 02/12/2026 · Versão `start-1.0.0` + módulo RH · Base preservada: tag Git `vook-marketplace-v1.0.0` (commit `fc469db`) e `Vook-Start-MVP.zip`.

## 1. Como foi preservado o investimento

- **Nada foi excluído.** O marketplace Vook (Empregos, Freelance, Serviços, Scan, Radar, avaliações, selos, financeiro, garantia, empresas fundadoras) continua no código e nos testes.
- O RH entrou como **módulo novo e separado** (tabelas `rh_*`, arquivos `rh.py`, `rh_api.py`, `resume.py`, `web/rh-ui.js`, `web/curriculo.*`). A migração `006_rh.sql` só **cria** tabelas.
- **Módulos ativáveis** (Configurações → Módulos, ou `VOOK_MODE`): `rh` (padrão), `marketplace`, `finance`, `founders`. No modo RH as ações do marketplace respondem “módulo reservado”; ao ativar, tudo volta a funcionar (testado).
- Reaproveitados: autenticação e MFA, sessões, auditoria, catálogo de 481 profissões com sinônimos (agora também alimenta a leitura de currículos e a busca), esquema de matching explicável, WhatsApp, e-mail Brevo, backups, migrações, Vook Elevate, OCR no navegador, contraste/responsividade.

## 2. Diagnóstico (o que existia × o que foi feito)

| Área | Situação encontrada | Decisão |
|---|---|---|
| Autenticação, permissões, MFA admin, rate limit, CSRF, CSP | Operacional e testado | **Preservado** |
| Catálogo de profissões e sinônimos | Operacional (481) | **Preservado e reaproveitado** (busca e leitura) |
| Matching (função, competências, cidade, remuneração, agenda) | Operacional para marketplace, exigia conta de profissional | **Adaptado**: novo matching sobre o banco de talentos (função, experiência, competências, disponibilidade, localização) com critérios explicados |
| Cadastro de profissionais | Exigia conta e senha | **Adaptado**: candidatura pública sem conta; conta passou a ser opcional |
| Vagas e processos | Uma vaga = uma função | **Desenvolvido**: processo seletivo com várias funções e quantidades |
| Entrevistas/agenda | Fluxo do marketplace (conta + agenda) | **Desenvolvido** para o RH (agenda, questionários, notas 1–5, comparação); código original preservado |
| Vook Scan / OCR | Leitura de documento no aparelho | **Reaproveitado**: mesmo OCR gratuito lê foto de currículo no navegador da equipe |
| WhatsApp | Modelos + links `wa.me` | **Adaptado**: 8 modelos de RH, registro de contatos; API oficial só preparada |
| IA paga para leitura | Removida na rodada anterior | **Mantida fora**: leitura por regras próprias |
| Financeiro, pacotes, garantia, fundadoras | Operacionais | **Preservados e reservados** (desativados no modo RH) |
| PostgreSQL | Não implementado | **Reservado** (SQLite em volume atende o piloto) |

### Problemas técnicos encontrados e tratados
1. Upload limitava a 1 MB e só imagens/PDF → novo upload de 5 MB com validação por conteúdo (PDF, Word, foto), bloqueio de scripts/macros e checagem de estrutura.
2. Dados pessoais do currículo iam inteiros para o texto pesquisável → agora CPF, telefone, e-mail, estado civil, filhos, religião, idade etc. são retirados do texto indexado.
3. Estimativa de tempo de experiência inflava períodos só com ano (2019–2024 = 6 anos) → corrigido (5 anos) e sobreposições não são somadas.
4. Busca tratava “chapeiros” como competência “chapa” e excluía quem não tinha o currículo lido → corrigido (função não vira filtro de competência).
5. Protocolo de candidatura sequencial era adivinhável → aleatório (`CNR-XXXXXX`).

## 3. Situação por item do briefing

| Item | Estado |
|---|---|
| Portal público de currículos (celular, sem conta, PDF/Word/foto, perfil simplificado, conta opcional) | **Operacional** (`/` e `/curriculo`) |
| Banco de talentos (perfil, currículo original, experiências, funções, cursos, competências, notas, status, autorizações, várias categorias) | **Operacional** |
| Duplicidades (WhatsApp, e-mail, nome+cidade, mesmo arquivo) com revisão e mesclagem | **Operacional** |
| Leitura de currículos (texto de PDF/Word, OCR, estruturação, origem declarado/extraído/inferido/revisado, revisão humana) | **Operacional**; escaneados exigem OCR (servidor Docker ou navegador da equipe) |
| Busca inteligente em linguagem natural + filtros + motivos; ignora critérios pessoais | **Operacional** (os 6 exemplos do briefing testados) |
| Clientes, unidades, gestores, colaboradores, vagas, processos, indicadores | **Operacional** |
| Permissões para clientes verem só os próprios dados | **Operacional** (somente leitura, só pré-selecionados, sem contato pessoal) |
| Processos seletivos com várias funções e quantidades + progresso | **Operacional** |
| Funil Kanban (9 etapas), observações, histórico | **Operacional** (mover por seletor; sem arrastar e soltar) |
| Matching vaga × banco com critérios | **Operacional** |
| Entrevistas (presencial/online, questionários, avaliações técnicas, comparação objetiva) | **Operacional**; avaliação psicológica **não** implementada, de propósito |
| WhatsApp (convite, confirmação, documentos, teste prático, aprovação, encerramento) | **Operacional manual**; API oficial **preparada, não ativa** |
| Temporários | **Operacional** (filtro e disponibilidade); sem marketplace público |
| Colaboradores e treinamentos com vencimento | **Operacional** (básico, sem folha) |
| Automações (leitura, duplicidades, lembretes, vagas sem candidatos, treinamentos a vencer) | **Operacional**, com liga/desliga e registro |
| Dashboard | **Operacional** |
| LGPD (consentimentos separados, retenção, exclusão, anonimização, auditoria de download) | **Operacional**; textos precisam de revisão jurídica |
| Publicação com endereço público | **Pendente da sua conta** (ver seção 6) |

## 4. Testes executados (todos nesta entrega)

| Suíte | Resultado |
|---|---|
| `test_rh.py` (API, segurança, isolamento, LGPD, módulos) | 27 verificações aprovadas |
| `test_rh_browser.py` (Chromium: celular envia Word e foto → equipe lê, busca, abre perfil, WhatsApp, OCR da foto, matching, funil) | aprovado |
| `test_contrast.js` em modo RH (portal + 3 perfis) e auditoria profunda (perfil, funil, sugestões, comparação, entrevistas, mensagens, pendências, configurações; desktop e celular) | 0 falhas em 52 telas, sem rolagem horizontal |
| Regressão do marketplace (`test_commercial.py` 51, `test_flow.py` 3 fluxos, `test_premium.py`, navegador original) | tudo aprovado |
| Produção real (gunicorn, `VOOK_ENV=production`) | `/healthz`, portal, envio de currículo, demo bloqueado, aviso de privacidade com razão social, backup criado |

**Não testado:** OCR de PDF escaneado/foto no servidor (depende do Docker com Tesseract, não há Docker aqui); fotos reais de celular e currículos reais de padeiros/atendentes (testei documentos sintéticos); envio real de e-mail; deploy no Railway; WhatsApp real (testado o link gerado).

## 5. Sugestões (seção 24 do briefing)

| # | Sugestão | Utilidade | Complexidade | Custo | Prioridade |
|---|---|---|---|---|---|
| 1 | **Importar em lote os currículos que já estão no WhatsApp do gestor** (ZIP/várias fotos) | Muito alta | Média | Zero | **Alta** |
| 2 | QR Code e cartaz com o link para colar nas lojas | Alta | Baixa | Zero | **Alta** |
| 3 | Backup externo automático (Litestream/R2) | Alta (segurança) | Baixa | ~R$ 5/mês | **Alta** |
| 4 | Link por unidade/loja (`?origem=loja01`) para saber de onde vêm os currículos | Média | Baixa | Zero | Média |
| 5 | Agendamento de entrevista pelo próprio candidato (escolhe horário) | Alta | Média | Zero | Média |
| 6 | Perguntas objetivas por vaga (turno, transporte, início) na candidatura | Alta | Média | Zero | Média (cuidado para não discriminar) |
| 7 | Disponibilidade por turno/dia para temporários e cobertura de faltas | Alta | Média | Zero | Média |
| 8 | Alerta de reposição por unidade (desligamentos, faltas, giro) | Alta | Média | Zero | Média |
| 9 | **Treinamentos como serviço Capital Nutri** (vencimento de BPF/NR vira oferta ao cliente) | Alta (receita) | Baixa | Zero | Média |
| 10 | Aviso automático ao candidato (e-mail/WhatsApp oficial) a cada etapa | Média | Média | Conversa WhatsApp paga | Baixa |
| 11 | IA paga só para currículos mal formatados | Baixa | Baixa | ~R$ 0,10–0,30/currículo | Baixa |
| 12 | Drag-and-drop no Kanban | Baixa | Média | Zero | Baixa |
| 13 | PostgreSQL e arquivos em armazenamento de objetos (acima de ~5.000 currículos) | Futura | Média | ~US$ 5–15/mês | Futura |
| 14 | Vender como software (módulos reservados: planos, financeiro, marketplace) | Potencial | Já pronto | — | Decidir após validar |

## 6. Para publicar e receber currículos reais

**Contas/credenciais necessárias (nada foi contratado):** Railway (ou Render) + GitHub; opcional Brevo (e-mail) e domínio.
Variáveis (Railway → Variables): `VOOK_ENV=production`, `VOOK_PUBLIC_URL=https://seu-endereço`, `VOOK_ADMIN_EMAIL`, `VOOK_ADMIN_PASSWORD` (12+), e opcionais `BREVO_API_KEY` + `VOOK_MAIL_FROM`. Volume em `/data`. O Dockerfile já usa `VOOK_MODE=rh` e instala o OCR.
Depois de publicar: entrar em `/app`, ativar o autenticador, trocar a senha, preencher **WhatsApp da Capital Nutri** e e-mail em Configurações do marketplace/identidade (ou via `rh_setting`/painel), cadastrar o primeiro cliente e divulgar `https://seu-endereço/`.
**Custo estimado:** ~R$ 35–70/mês (hospedagem + volume), e-mail gratuito, OCR e leitura sem custo por currículo. Cada currículo ocupa em média 0,2–1 MB no volume (1 GB comporta milhares).
**Antes de divulgar em escala:** revisão jurídica do aviso de privacidade; definir o encarregado (DPO).
