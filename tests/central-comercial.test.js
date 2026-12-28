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
  assert.equal((await s.call('comercial', 'POST', { acao: 'proposta_salvar', leadId: id, servico: 'Assessoria mensal', valor: '1.500,50', status: 'enviada', enviadaEm: '2026-12-28' }, u.ana)).json.ok, true);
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
