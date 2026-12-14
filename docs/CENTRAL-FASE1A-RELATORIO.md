# Central de Gestão — Fase 1A: identidade visual, login (tela) e painel executivo (demonstração)

Data: 2026-12-14 · Branch: `claude/lucid-archimedes-wi9rpx` · **Nada publicado, nenhum PR aberto.**

## O que foi implementado
- **Design System isolado** (`--cn-*`, classes `cn-*`): paleta do briefing, profundidade, brilho ciano localizado, painéis translúcidos moderados, componentes (cartões, chips, tabela, gaveta lateral, avisos, esqueleto de carregamento, navegação inferior no celular).
- **Fundo tecnológico** em Canvas (rede de pontos conectados + esfera de dados girando), leve, pausa com a aba oculta, ~30 fps, e **botão para reduzir/desativar animações** (também respeita a configuração do sistema).
- **Tela de entrada** com a identidade pedida (texto institucional, recuperação de senha, mensagens de erro). **O login real ainda não está conectado** (depende de Supabase Auth + e-mail): a tela não finge validar senha e avisa isso.
- **Painel executivo** com saudação, resumo gerado dos dados, filtro Mês/Trimestre/Ano, 6 indicadores clicáveis (abrem gaveta com a composição), gráfico mensal clicável, metas (mínima/boa/alvo, com progresso, falta, necessário por mês e projeção linear), tabela de clientes (busca, filtro, ordenação, abre ficha), decisões e alertas (resolver/reabrir), pesquisa global, menu retrátil, navegação do celular.
- Módulos ainda não construídos aparecem **esmaecidos e sem clique**, não como botões decorativos.

## Dados
**Todos fictícios**, identificados na tela ("AMBIENTE DE DEMONSTRAÇÃO") e no código. Nada é gravado. Os patamares de meta (R$ 300 mil / 500 mil / 700 mil) vêm do briefing.

## Arquivos criados
`central/index.html`, `central/login.html`, `public/central-assets/{cn.css,cn-bg.js,cn-data.js,cn-app.js,cn-login.js}`, `tests/central.test.js`, `docs/CENTRAL-FASE0-AUDITORIA.md`, este relatório.

## Arquivos existentes alterados (apenas ferramentas de desenvolvimento)
- `local-server.js`: +1 bloco de rotas `/central` e `/central/login` para pré-visualização local. Não é usado em produção.
- `package.json`: o script `test` passa a rodar todos os `tests/*.test.js` (antes só o de currículos).
- **Nenhum** arquivo do site, dos currículos, dos leads, do painel atual, de `api/`, `lib/` ou `vercel.json` foi alterado.

## Testes executados
- `npm test`: 14/14 (11 de currículos + 3 novos: CSS isolado em `.cn`, páginas sem CSS/JS do site e sem script externo/inline, dados marcados como demonstração e metas 300/500/700 mil).
- Navegador (Chromium, local): painel em 1440 px e 390 px; gaveta de indicador, mudança de período, patamar de meta, ficha de cliente, resolver alerta (contador do sino), pesquisa global, menu retrátil, clique em barra do gráfico, tela de login; sem erros de console e sem rolagem horizontal no celular.
- Regressão local: `/`, `/curriculo`, `/termo-curriculo.html`, `/insights/` respondem 200; `/admin/curriculos` segue protegido (503 sem credenciais locais, como antes).

## Não testado / pendente
- Câmera, upload, vídeo, comparador antes/depois, relatórios PDF, PWA, acessibilidade formal (leitor de tela) e desempenho em celular fraco.
- Login real, permissões (RLS), isolamento entre clientes: só existem a partir da Fase 1B.
- Fontes: o Manrope vem do Google Fonts (mesmo recurso que o site usa); sem internet cai para a fonte do sistema.
- Cabeçalhos de segurança da Central (câmera/vídeo) ainda não foram configurados.

## Riscos
- **Publicar `public/central-assets/` torna o CSS/JS e os dados fictícios acessíveis por URL.** Não há dado real, mas só vale publicar junto com o login. As páginas em `central/` **não** são servidas em produção enquanto não houver rota + autenticação.
- A projeção "linear" é só indicativa; está rotulada assim.

## Como reverter
Nada está em produção. Para descartar: apagar a branch ou `git revert` do commit desta etapa. Em produção, não há nada a desfazer.

## Ajuste visual (2026-12-14, a pedido da direção)
- A esfera foi substituída por um **mapa do Brasil pontilhado**, com os 26 pontos das capitais e Brasília como sede (Capital Nutri), conectados por arcos com pulsos de dados. É uma ilustração simplificada (não cartografia oficial). Mesmas regras: Canvas leve, pausa em aba oculta, respeita "reduzir animações".
- Azul de fundo: testei uma versão levemente mais clara e o Lennon pediu para **voltar à cor original** (`#061827 / #0A2438 / #0D3048 / #123B55`). Revertido.
- Logo da Capital Nutri em pontos desenhado sobre Brasília (DF), lido do PNG oficial (arquivo original não é alterado).
- Espaço do Plano Diretor Estratégico: Capítulo 1 — Identidade e direcionamento estratégico, 7 itens aprovados (100%), informados pela direção; o texto de cada item ainda não está cadastrado (nada foi inventado). Teste: `npm test` 14/14, navegador sem erros no console, clique no item abre o painel lateral.
- Pendente de decisão: versão do logotipo (escudo) pontilhado como elemento adicional.
