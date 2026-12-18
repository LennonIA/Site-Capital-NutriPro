# Central — Etapa 3: Clientes, Contratos e Financeiro

**O que foi implementado**
- `/central/clientes` (abas Carteira e Contratos) e `/central/financeiro` (abas Mês a mês e Por cliente).
- API `/api/central/clientes` e `/api/central/financeiro`, com permissão no servidor.
- Importação por arquivo JSON dentro da Central (Direção). Os dados reais nunca entram no repositório.
- Tabelas novas (SQL aditivo, RLS ligado, sem acesso público): `central_clientes`, `central_contratos`, `central_receitas`, `central_despesas` (`supabase-central-clientes.sql`).

**Permissões**
- Direção: vê tudo, edita clientes/contratos e importa lançamentos.
- Financeiro: vê clientes, contratos com valores e o financeiro (não edita).
- Nutricionista: vê só os clientes atribuídos a ela, sem valores de contrato. Não acessa o financeiro (a página redireciona).
- Coordenação e Comercial: veem a carteira sem valores.

**Regras de negócio**
- Valor lançado = pago. Situação do cliente: ativo, a iniciar, ex-cliente.
- Nutricionista sem definição aparece como "a definir".
- Reimportar substitui só os lançamentos vindos de importação.

**Arquivos criados:** `supabase-central-clientes.sql`, `central/clientes.html`, `central/financeiro.html`, `public/central-assets/cn-clientes.js`, `cn-financeiro.js`, `tests/central-clientes.test.js`.
**Arquivos existentes alterados (só adições):** `lib/central.js`, `lib/central-mem.js`, `api/central.js`, `vercel.json` (2 rewrites), `local-server.js`, `cn.css` (final), `cn-session.js`, menus das páginas da Central (itens Financeiro/Clientes/Contratos viraram link), `tests/central.test.js` (lista de páginas).
**Não alterado:** site público, currículos, leads, admin antigo, login e sessões.

**Testes:** 31/31 passando; navegador (Playwright, banco em memória): importação real de 14 clientes, 121 receitas e 85 despesas; nutricionista vê só o cliente dela e é redirecionada do financeiro; sem erro de console.
**Não testado:** Supabase real (depende de rodar o SQL), produção.
**Reverter:** `git revert` do merge; as tabelas novas podem ficar sem uso (não afetam nada).

## Passos de importação (a fazer pela Direção, nesta ordem)
1. Supabase > SQL Editor: rodar `supabase-central-pde.sql` e `supabase-central-clientes.sql` (idempotentes).
2. `/central/acessos`: criar as contas das nutricionistas.
3. `/central/planejamento`: importar o JSON do PDE.
4. `/central/clientes`: importar o JSON de clientes e contratos; atribuir nutricionistas.
5. `/central/financeiro`: importar o JSON de lançamentos (total 2026 esperado: R$ 235.575,00).
Os arquivos de dados reais ficam fora do repositório (ele é público).

## Etapa 3b — painel com dados reais e lançamentos manuais
- Painel executivo (`/central`) passa a ler `/api/central/painel`: recebido, saídas, sobra, meta anual e receita contratada vêm do Financeiro/Clientes. A faixa de demonstração some quando os dados reais carregam (se a API falhar, a demonstração continua como fallback).
- Alertas reais gerados dos dados: contrato vencido/renovação automática a confirmar, contrato não cadastrado, vence em até 90 dias, sem nutricionista, cliente a iniciar.
- Financeiro > aba Lançamentos: Direção adiciona, corrige e exclui receitas e despesas. Linha corrigida vira "manual" e não é apagada por importação; reimportar traz de volta o valor antigo ao lado do corrigido (há aviso na tela).
- Nutricionista e demais perfis recebem do painel só clientes, nunca valores nem meses (testado).
- Sem IA (decisão do Lennon). Testes: 33/33.
