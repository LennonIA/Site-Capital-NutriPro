'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCentral } = require('../lib/central');
const { memBackend } = require('../lib/central-mem');
const root = path.join(__dirname, '..');

function setup() {
  const be = memBackend();
  const c = createCentral({ store: be.store, auth: be.auth, secret: Buffer.from('segredo-de-teste-segredo-de-teste'), now: () => Date.parse('2026-12-28T15:00:00Z'), ipSalt: 's' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}) }, body, ip: '1.1.1.1' });
  return { call, ck: (r) => r.setCookie.split(';')[0] };
}
async function equipe(s) {
  await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  const o = { dir: s.ck(await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' })) };
  for (const [u, nome, papel] of [['ana', 'Ana Comercial', 'comercial'], ['bia', 'Bia Comercial', 'comercial'], ['nut', 'Nutri', 'nutricionista'], ['fin', 'Fin', 'financeiro']]) {
    const n = await s.call('usuarios', 'POST', { acao: 'criar', nome, usuario: u, papel }, o.dir);
    const l = await s.call('login', 'POST', { usuario: u, senha: n.json.senhaProvisoria });
    o[u] = s.ck(await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l)));
    o[u + 'Id'] = n.json.perfil.id;
  }
  return o;
}
const LEAD = { acao: 'criar', nome: 'Carlos', empresa: 'Padaria Pão Quente', telefone: '(61) 99999-1111', origem: 'Indicação', canal: 'WhatsApp' };

test('Comercial: só Direção, Coordenação e Comercial entram; Comercial vê só os próprios leads', async () => {
  const s = setup(); const u = await equipe(s);
  assert.equal((await s.call('comercial', 'GET', null, u.nut)).status, 403);
  assert.equal((await s.call('comercial', 'GET', null, u.fin)).status, 403);
  assert.equal((await s.call('page_comercial', 'GET', null, u.nut)).json === undefined, true);
  assert.equal((await s.call('page_comercial', 'GET', null, u.nut)).redirect, '/central');
  assert.equal((await s.call('page_comercial', 'GET', null, u.ana)).page, 'comercial');
  const a = await s.call('comercial', 'POST', LEAD, u.ana); assert.equal(a.json.ok, true);
  const b = await s.call('comercial', 'POST', { ...LEAD, empresa: 'Restaurante Sabor', telefone: '(61) 98888-2222' }, u.bia); assert.equal(b.json.ok, true);
  assert.equal((await s.call('comercial', 'GET', null, u.ana)).json.leads.length, 1);
  assert.equal((await s.call('comercial', 'GET', null, u.dir)).json.leads.length, 2);
  assert.equal((await s.call('comercial', 'POST', { acao: 'ficha', id: b.json.id }, u.ana)).status, 404, 'Ana não abre lead da Bia');
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id: b.json.id, etapa: 'conversa' }, u.ana)).status, 404);
  assert.equal((await s.call('comercial', 'GET', null)).status, 401);
});

test('Comercial: campo opcional não bloqueia, duplicidade só avisa, nada é mesclado', async () => {
  const s = setup(); const u = await equipe(s);
  assert.equal((await s.call('comercial', 'POST', { acao: 'criar' }, u.dir)).status, 422, 'precisa de nome ou empresa');
  assert.equal((await s.call('comercial', 'POST', { acao: 'criar', empresa: 'Só o nome da empresa' }, u.dir)).json.ok, true, 'sem telefone/faturamento ok');
  assert.equal((await s.call('comercial', 'POST', { acao: 'criar', empresa: 'X', telefone: '123' }, u.dir)).status, 422);
  assert.equal((await s.call('comercial', 'POST', LEAD, u.dir)).json.ok, true);
  const dup = await s.call('comercial', 'POST', { ...LEAD, nome: 'Outro' }, u.dir);
  assert.equal(dup.status, 409); assert.equal(dup.json.duplicado, true); assert.equal(dup.json.similares.length, 1);
  assert.equal((await s.call('comercial', 'GET', null, u.dir)).json.leads.length, 2, 'duplicado não foi criado');
  assert.equal((await s.call('comercial', 'POST', { ...LEAD, nome: 'Outro', confirmarDuplicado: true }, u.dir)).json.ok, true);
  assert.equal((await s.call('comercial', 'GET', null, u.dir)).json.leads.length, 3, 'só com confirmação');
});

test('Comercial: funil registra histórico; perdido exige motivo; retomar exige data; fechado marca data', async () => {
  const s = setup(); const u = await equipe(s);
  const id = (await s.call('comercial', 'POST', LEAD, u.ana)).json.id;
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'inexistente' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'perdido' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'retomar' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'conversa' }, u.ana)).json.ok, true);
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'perdido', motivo: 'Achou caro' }, u.ana)).json.ok, true);
  let f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.ana)).json;
  assert.equal(f.lead.etapa, 'perdido'); assert.equal(f.lead.motivoPerda, 'Achou caro');
  const et = f.historico.filter((h) => h.tipo === 'etapa'); assert.equal(et.length, 2); assert.equal(et[0].para, 'Perdido'); assert.equal(et[0].por, 'Ana Comercial');
  await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'fechado' }, u.ana);
  f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.ana)).json; assert.equal(f.lead.motivoPerda, ''); assert.ok(f.lead.fechadoEm);
  assert.equal((await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'retomar', retorno: '2027-02-01' }, u.ana)).json.ok, true);
});

test('Comercial: contatos, tarefas, propostas e conversão em cliente só com confirmação da Direção', async () => {
  const s = setup(); const u = await equipe(s);
  const id = (await s.call('comercial', 'POST', LEAD, u.ana)).json.id;
  assert.equal((await s.call('comercial', 'POST', { acao: 'nota', id, tipo: 'contato', canal: 'WhatsApp', texto: 'Falei com o dono, quer reunião.' }, u.ana)).json.ok, true);
  assert.equal((await s.call('comercial', 'POST', { acao: 'nota', id, texto: '' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'tarefa_criar', leadId: id, titulo: 'Ligar amanhã', prazo: '2026-12-29' }, u.ana)).json.ok, true);
  assert.equal((await s.call('comercial', 'POST', { acao: 'tarefa_criar', leadId: id, titulo: '' }, u.ana)).status, 422);
  let g = (await s.call('comercial', 'GET', null, u.ana)).json; assert.equal(g.tarefas.length, 1); assert.equal(g.leads[0].tarefasAbertas, 1); assert.ok(g.leads[0].ultimoContatoEm);
  assert.equal((await s.call('comercial', 'POST', { acao: 'tarefa_feita', leadId: id, tarefaId: g.tarefas[0].id, feito: true }, u.ana)).json.ok, true);
  assert.equal((await s.call('comercial', 'GET', null, u.ana)).json.tarefas.length, 0);
  assert.equal((await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: id, servico: 'Assessoria mensal', valor: '1.500,50', tipoValor: 'mensal', status: 'enviada', enviadaEm: '2026-12-28' }, u.ana)).json.ok, true);
  assert.equal((await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: id, servico: 'X', valor: 'abc' }, u.ana)).status, 422);
  const f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.ana)).json; assert.equal(f.propostas[0].valor, 1500.5);
  assert.equal(f.lead.etapa, 'novo', 'proposta não move o funil sozinha');
  // conversão
  assert.equal((await s.call('comercial', 'POST', { acao: 'converter', id, confirmar: true }, u.ana)).status, 403, 'Comercial não converte');
  assert.equal((await s.call('comercial', 'POST', { acao: 'converter', id, confirmar: true }, u.dir)).status, 422, 'só em Fechado');
  await s.call('comercial', 'POST', { acao: 'mover', id, etapa: 'fechado' }, u.dir);
  assert.equal((await s.call('comercial', 'POST', { acao: 'converter', id }, u.dir)).status, 422, 'exige confirmação');
  const cv = await s.call('comercial', 'POST', { acao: 'converter', id, confirmar: true }, u.dir); assert.equal(cv.json.clienteId, 'padaria-pao-quente');
  assert.equal((await s.call('comercial', 'POST', { acao: 'converter', id, confirmar: true }, u.dir)).status, 409);
  const cls = (await s.call('clientes', 'GET', null, u.dir)).json.clientes; assert.equal(cls.some((c) => c.id === 'padaria-pao-quente'), true);
  // exclusão só Direção
  assert.equal((await s.call('comercial', 'POST', { acao: 'excluir', id }, u.ana)).status, 403);
  assert.equal((await s.call('comercial', 'POST', { acao: 'excluir', id }, u.dir)).json.ok, true);
  assert.equal((await s.call('comercial', 'GET', null, u.dir)).json.leads.length, 0);
});

test('Comercial: arquivos e estrutura (SQL aditivo, página, sem chave no navegador)', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase-central-comercial.sql'), 'utf8');
  assert.match(sql, /create table if not exists public\.central_leads/);
  assert.doesNotMatch(sql, /drop |truncate |delete from/i, 'SQL só adiciona');
  assert.match(sql, /enable row level security/);
  const js = fs.readFileSync(path.join(root, 'public/central-assets/cn-comercial.js'), 'utf8');
  assert.doesNotMatch(js, /service_role|innerHTML|eval\(/);
  assert.ok(fs.existsSync(path.join(root, 'central/comercial.html')));
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.ok(v.rewrites.some((r) => r.source === '/central/comercial'));
});

const PROSP = { acao: 'criar', empresa: 'Padaria Estrela', segmento: 'Padaria', bairro: 'Asa Norte', cidade: 'Brasília', origem: 'Prospecção presencial', canal: 'Presencial', primeiraVisita: '2026-12-21', falouDecisor: 'nao', proximoPasso: 'Voltar à tarde', proximoRetorno: '2026-12-23' };

test('Prospecção: funil único, 1ª visita vira histórico, novo contato não cria novo estabelecimento', async () => {
  const s = setup(); const u = await equipe(s);
  const g0 = (await s.call('comercial', 'GET', null, u.ana)).json;
  assert.deepEqual(g0.etapas.map((e) => e[0]), ['novo', 'visitado', 'conversa', 'interessado', 'reuniao', 'proposta', 'negociacao', 'fechado', 'retomar', 'perdido']);
  const id = (await s.call('comercial', 'POST', PROSP, u.ana)).json.id;
  let f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.ana)).json;
  assert.equal(f.lead.etapa, 'visitado'); assert.equal(f.lead.bairro, 'Asa Norte'); assert.equal(f.lead.primeiraVisita, '2026-12-21');
  assert.ok(f.historico.some((h) => h.tipo === 'visita' && h.dataContato === '2026-12-21'));
  // mesmo estabelecimento de novo: não duplica
  const dup = await s.call('comercial', 'POST', PROSP, u.ana);
  assert.equal(dup.status, 409);
  // retorno com conversa com o decisor: mesmo registro, etapa avança
  assert.equal((await s.call('comercial', 'POST', { acao: 'nota', id, tipo: 'visita', texto: 'Falei com a dona Maria.', dataContato: '2026-12-23', falouDecisor: 'sim', proximaAcao: 'Enviar proposta', proximaData: '2026-12-24' }, u.ana)).json.ok, true);
  f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.ana)).json;
  assert.equal(f.lead.etapa, 'conversa'); assert.equal(f.lead.falouDecisor, 'sim'); assert.equal(f.lead.proximoRetorno, '2026-12-24'); assert.equal(f.lead.proximoPasso, 'Enviar proposta');
  assert.equal((await s.call('comercial', 'GET', null, u.ana)).json.leads.length, 1);
  // proposta exige dizer se o valor é mensal ou do projeto
  assert.equal((await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: id, servico: 'Assessoria/BPF', valor: '2000', status: 'enviada', enviadaEm: '2026-12-24' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: id, servico: 'Assessoria/BPF', valor: '2000', tipoValor: 'mensal', status: 'enviada', enviadaEm: '2026-12-24' }, u.ana)).json.ok, true);
});

test('Prospecção: indicadores por turma, visitas separadas de retornos, tempo com hora de início e fim', async () => {
  const s = setup(); const u = await equipe(s);
  const a = (await s.call('comercial', 'POST', PROSP, u.ana)).json.id;
  await s.call('comercial', 'POST', { ...PROSP, empresa: 'Restaurante Sabor', segmento: 'Restaurante', falouDecisor: 'sim' }, u.ana);
  const c = (await s.call('comercial', 'POST', { ...PROSP, empresa: 'Mercado Bom', segmento: 'Mercado', falouDecisor: 'sim', primeiraVisita: '2026-12-22' }, u.ana)).json.id;
  await s.call('comercial', 'POST', { ...PROSP, empresa: 'Fora do período', primeiraVisita: '2026-11-02' }, u.ana);
  await s.call('comercial', 'POST', { acao: 'nota', id: a, tipo: 'visita', texto: 'Retorno.', dataContato: '2026-12-24' }, u.ana);
  await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: c, servico: 'BPF', valor: '1500', tipoValor: 'mensal', status: 'enviada', enviadaEm: '2026-12-23' }, u.ana);
  await s.call('comercial', 'POST', { acao: 'mover', id: c, etapa: 'negociacao' }, u.ana);
  let r = (await s.call('comercial', 'POST', { acao: 'indicadores', de: '2026-12-21', ate: '2026-12-27' }, u.ana)).json;
  assert.equal(r.contagens.primeirasVisitas, 3); assert.equal(r.contagens.visitasPresenciais, 4); assert.equal(r.contagens.retornosPresenciais, 1);
  assert.equal(r.contagens.comDecisor, 2); assert.equal(r.contagens.comProposta, 1); assert.equal(r.contagens.contratosFechados, 0);
  assert.equal(r.taxas.acessoDecisor.valor, 66.7); assert.equal(r.taxas.propostas.valor, 50);
  assert.equal(r.taxas.conversaoPropostas.valor, 0); assert.equal(r.taxas.conversaoPropostas.emAndamento, 1, 'negociação em andamento não é perda');
  assert.equal(r.taxas.conversaoPropostas.semInteresseOuPerdido, 0);
  assert.ok(r.criterio.includes('1ª visita'));
  assert.equal((await s.call('comercial', 'POST', { acao: 'indicadores', de: '2026-12-27', ate: '2026-12-01' }, u.ana)).status, 422);
  // saída com hora de início e fim
  assert.equal((await s.call('comercial', 'POST', { acao: 'saida_criar', data: '2026-12-21', horaInicio: '09:00', horaFim: '12:00' }, u.ana)).json.minutos, 180);
  assert.equal((await s.call('comercial', 'POST', { acao: 'saida_criar', data: '2026-12-22', horaInicio: '12:00', horaFim: '10:00' }, u.ana)).status, 422);
  assert.equal((await s.call('comercial', 'POST', { acao: 'saida_criar', data: '2026-12-22', horaInicio: '9h', horaFim: '12:00' }, u.ana)).status, 422);
  r = (await s.call('comercial', 'POST', { acao: 'indicadores', de: '2026-12-21', ate: '2026-12-27' }, u.ana)).json;
  assert.equal(r.tempo.realizadoMin, 180); assert.equal(r.tempo.planejadoMin, 540); assert.equal(r.saidas.length, 1);
  // a colega não enxerga nada disso
  const bia = (await s.call('comercial', 'POST', { acao: 'indicadores', de: '2026-12-21', ate: '2026-12-27' }, u.bia)).json;
  assert.equal(bia.contagens.primeirasVisitas, 0); assert.equal(bia.tempo.realizadoMin, 0);
  // contrato fechado entra na conversão da mesma turma
  await s.call('comercial', 'POST', { acao: 'mover', id: c, etapa: 'fechado' }, u.ana);
  r = (await s.call('comercial', 'POST', { acao: 'indicadores', de: '2026-12-21', ate: '2026-12-27' }, u.ana)).json;
  assert.equal(r.taxas.conversaoPropostas.valor, 100); assert.equal(r.contagens.contratosFechados, 1);
});

test('Reunião comercial: 30 min, janela por perfil (Direção 8–16h, equipe 8–18h), sem conflito, move o funil', async () => {
  const s = setup(); const u = await equipe(s);
  const id = (await s.call('comercial', 'POST', { ...LEAD, responsavelId: u.anaId }, u.dir)).json.id;
  const dia = '2026-12-29'; // terça
  let h = (await s.call('comercial', 'POST', { acao: 'reuniao_horarios', data: dia, responsavelId: u.anaId }, u.dir)).json;
  assert.equal(h.livres[0], '08:00'); assert.equal(h.livres[h.livres.length - 1], '17:30');
  h = (await s.call('comercial', 'POST', { acao: 'reuniao_horarios', data: dia, responsavelId: u.dirId || undefined }, u.dir)).json;
  assert.equal(h.livres[h.livres.length - 1], '15:30', 'Direção só até as 16h');
  assert.equal((await s.call('comercial', 'POST', { acao: 'reuniao_horarios', data: '2026-12-27' }, u.dir)).json.livres.length, 0, 'domingo sem horários');
  assert.equal((await s.call('comercial', 'POST', { acao: 'reuniao_marcar', leadId: id, data: dia, hora: '10:00', responsavelId: u.anaId }, u.dir)).json.ok, true);
  const conflito = await s.call('comercial', 'POST', { acao: 'reuniao_marcar', leadId: id, data: dia, hora: '10:00', responsavelId: u.anaId }, u.dir);
  assert.equal(conflito.status, 409); assert.ok(!conflito.json.livres.includes('10:00'));
  assert.equal((await s.call('comercial', 'POST', { acao: 'reuniao_marcar', leadId: id, data: dia, hora: '18:00', responsavelId: u.anaId }, u.dir)).status, 409, 'fora da janela');
  const f = (await s.call('comercial', 'POST', { acao: 'ficha', id }, u.dir)).json;
  assert.equal(f.lead.etapa, 'reuniao'); assert.equal(f.lead.proximoRetorno, dia);
  const ag = (await s.call('agenda', 'GET', null, u.dir)).json.itens.find((x) => x.tipo === 'reunião');
  assert.equal(ag.horaInicio, '10:00'); assert.equal(ag.horaFim, '10:30');
});

test('Lead do formulário do site cai sozinho no funil (Novo, responsável Direção) e não duplica', async () => {
  const { leadDoSiteParaCentral } = require('../lib/comercial');
  const tab = { central_leads: [], central_lead_hist: [], central_perfis: [{ user_id: 'dir-1', papel: 'direcao', ativo: true }] };
  const sb = { rest: async (p, o = {}) => {
    const nome = p.split('?')[0];
    if (o.method === 'POST') { const r = { ...o.body, id: tab[nome].length + 1 }; tab[nome].push(r); return [r]; }
    if (nome === 'central_leads') { const m = /origem_ref=eq\.([^&]+)/.exec(p); return tab.central_leads.filter((x) => x.origem_ref === decodeURIComponent(m[1])).slice(0, 1); }
    return tab[nome];
  } };
  const rec = { id: 'CN-TESTE-1', nome: 'Maria', empresa: 'Padaria X', whatsapp: '61999990000', email: 'm@x.com', cidade: 'Brasília', uf: 'DF', segmento: 'Padaria', necessidades: ['Boas práticas'], desafio: 'Vigilância', consentimento: true, classificacao: { urgencia: 'alta' } };
  assert.equal((await leadDoSiteParaCentral(sb, rec)).ok, true);
  assert.equal((await leadDoSiteParaCentral(sb, rec)).repetido, true);
  assert.equal(tab.central_leads.length, 1); assert.equal(tab.central_leads[0].etapa, 'novo'); assert.equal(tab.central_leads[0].responsavel_id, 'dir-1'); assert.equal(tab.central_leads[0].origem, 'Formulário do site');
  assert.equal(tab.central_lead_hist.length, 1);
  const sem = { rest: async () => [] };
  assert.equal((await leadDoSiteParaCentral(sem, { ...rec, id: 'CN-2' })).ok, false, 'sem Direção cadastrada: não cria, mas não explode');
  const api = fs.readFileSync(path.join(root, 'api/leads.js'), 'utf8');
  assert.ok(/try \{ await leadDoSiteParaCentral/.test(api), 'falha no funil nunca derruba o envio do visitante');
});

test('SQL da fase 2 é aditivo (sem apagar nada), com RLS e sem chave no navegador', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase-central-comercial-2.sql'), 'utf8');
  assert.ok(!/\bdrop\b|\bdelete\b|\btruncate\b/i.test(sql.replace(/--.*$/gm, '')), 'nada de drop/delete/truncate');
  assert.ok(/add column if not exists/.test(sql) && /create table if not exists public\.central_prospeccao_saidas/.test(sql));
  assert.ok(/hora_inicio\s+time/.test(sql) && /hora_fim\s+time/.test(sql), 'saída guarda hora de início e fim');
  assert.ok(/enable row level security/.test(sql) && /revoke all on public\.central_prospeccao_saidas from anon, authenticated/.test(sql));
  const js = fs.readFileSync(path.join(root, 'public/central-assets/cn-comercial.js'), 'utf8');
  assert.ok(!/service_role|SUPABASE/i.test(js) && !/innerHTML/.test(js), 'navegador sem chave e sem innerHTML');
});
