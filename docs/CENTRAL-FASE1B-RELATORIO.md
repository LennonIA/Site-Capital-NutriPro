# Central de Gestão — Etapa 1B: login individual e acessos

## O que foi implementado
- Login individual por usuário e senha (Supabase Auth no servidor; o navegador nunca fala com o Supabase).
- Sessão em cookie HttpOnly + Secure + SameSite=Strict (12 h), assinada no servidor; invalidada ao trocar/redefinir senha, desativar ou mudar perfil.
- Senha provisória gerada pelo sistema, mostrada uma vez à Direção; troca obrigatória no primeiro acesso (mín. 10 caracteres, letras e números).
- Tela **Equipe e acessos** (somente Direção): criar acesso, gerar nova senha, desativar/reativar. Não permite desativar a si mesmo nem a última pessoa da Direção.
- Perfis: Direção, Coordenação técnica, Nutricionista, Financeiro, Comercial (Cliente e Parceiro regional entram nas fases seguintes).
- Proteções: bloqueio após 8 tentativas erradas por IP em 15 min, mensagem única para usuário/senha errados, checagem de origem + JSON em todo POST (CSRF), auditoria em `central_auditoria` (sem senhas).
- Configuração inicial (`/central/configuracao-inicial`): cria o 1º usuário da Direção, só funciona enquanto não existe nenhum usuário e exige as credenciais do painel antigo (ADMIN_USER/ADMIN_PASS).

## Arquivos criados
`lib/central.js`, `lib/central-mem.js` (só testes/dev), `api/central.js`, `supabase-central.sql`, `central/{trocar-senha,acessos,bootstrap}.html`, `public/central-assets/cn-{session,senha,bootstrap,acessos}.js`, `tests/central-auth.test.js`, este relatório.

## Arquivos existentes alterados
- `vercel.json`: +1 função (`api/central.js`, includeFiles `central/**`) e +7 rewrites novos no início (`/central…`, `/api/central/:r`). Nenhuma regra existente mudou.
- `central/index.html` (usuário real, Sair, atalho Acessos), `central/login.html`, `public/central-assets/{cn.css,cn-login.js}`, `local-server.js` (rota local usa banco em memória), `tests/central.test.js`.
- Nada do site, currículos, leads, painel /admin ou banco existente foi alterado.

## Testes
`npm test`: 24/24. Navegador (local, banco em memória): sem login → redireciona; senha errada; bootstrap; login da Direção; criar nutricionista; troca obrigatória; nutricionista não vê Acessos nem entra em /central/acessos; sair funciona.
**Não testado ainda:** Supabase real (Auth/tabelas) — só depois de rodar o SQL e publicar; MFA; RLS por papel nas tabelas futuras.

## Riscos / pontos de atenção
- Supabase exige e-mail interno: usamos `usuario@central.capitalnutri.com.br` (nenhum e-mail é enviado; confirmado no servidor). Sem recuperação automática de senha: a Direção gera outra.
- A senha provisória aparece na tela da Direção: entregar em mão/canal seguro.
- `public/central-assets/` (CSS/JS e dados fictícios de demonstração) é público por URL; não contém dado real. Sai quando os módulos passarem a ler dados reais por API.
- O painel ainda mostra dados de demonstração (rotulado).

## Como reverter
Remover as 8 linhas novas de `vercel.json` e o arquivo `api/central.js`; as tabelas `central_*` podem ficar (não afetam nada) ou ser apagadas no Supabase.
