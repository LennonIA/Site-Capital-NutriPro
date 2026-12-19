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
  const c = createCentral({ store: be.store, auth: be.auth, secret: Buffer.from('segredo-de-teste-segredo-de-teste'), now: () => Date.parse('2026-12-21T12:00:00Z'), ipSalt: 's' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}) }, body, ip: '1.1.1.1' });
  const ck = (r) => r.setCookie.split(';')[0];
  return { call, ck };
}
async function usuarios(s) {
  await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  const dir = s.ck(await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' }));
  const out = { dir };
  for (const [u, nome, papel] of [['debora', 'Débora', 'nutricionista'], ['jessicaf', 'Jéssica Fernandes', 'nutricionista']]) {
    const n = await s.call('usuarios', 'POST', { acao: 'criar', nome, usuario: u, papel }, dir);
    const l = await s.call('login', 'POST', { usuario: u, senha: n.json.senhaProvisoria });
    out[u] = s.ck(await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l)));
    out[u + 'Id'] = n.json.perfil.id;
  }
  return out;
}

test('Agenda: Direção marca para a equipe; cada profissional vê e altera só o que é seu', async () => {
  const s = setup(); const u = await usuarios(s);
  const a = await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Reunião semanal', tipo: 'reunião', data: '2026-12-22', horaInicio: '09:00', horaFim: '10:00', responsavelId: u.deboraId }, u.dir);
  assert.equal(a.json.ok, true);
  await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Fichas técnicas', data: '2026-12-23', responsavelId: u.jessicafId }, u.dir);
  const dir = (await s.call('agenda', 'GET', null, u.dir)).json;
  assert.equal(dir.itens.length, 2); assert.equal(dir.gestor, true);
  assert.equal(dir.itens[0].responsavel, 'Débora');
  const deb = (await s.call('agenda', 'GET', null, u.debora)).json;
  assert.equal(deb.itens.length, 1); assert.equal(deb.itens[0].titulo, 'Reunião semanal'); assert.equal(deb.gestor, false); assert.equal(deb.pessoas.length, 1);
  // não mexe no que é de outra pessoa
  const outro = dir.itens.find((i) => i.titulo === 'Fichas técnicas');
  assert.equal((await s.call('agenda', 'POST', { acao: 'excluir', id: outro.id }, u.debora)).status, 403);
  // quem não é gestor cria sempre para si mesmo, mesmo tentando atribuir a outra pessoa
  await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Minha tarefa', data: '2026-12-24', responsavelId: u.jessicafId }, u.debora);
  const dep = (await s.call('agenda', 'GET', null, u.debora)).json.itens.find((i) => i.titulo === 'Minha tarefa');
  assert.equal(dep.responsavelId, deb.eu);
  // marcar como feito e excluir o próprio
  assert.equal((await s.call('agenda', 'POST', { acao: 'status', id: dep.id, status: 'feito' }, u.debora)).json.ok, true);
  assert.equal((await s.call('agenda', 'GET', null, u.debora)).json.itens.find((i) => i.id === dep.id).status, 'feito');
  assert.equal((await s.call('agenda', 'POST', { acao: 'excluir', id: dep.id }, u.debora)).json.ok, true);
});

test('Agenda: validações, aviso de horário sobreposto e acesso sem login', async () => {
  const s = setup(); const u = await usuarios(s);
  const ruim = (b) => s.call('agenda', 'POST', { acao: 'criar', ...b }, u.dir);
  assert.equal((await ruim({ titulo: '', data: '2026-12-22' })).status, 422);
  assert.equal((await ruim({ titulo: 'x', data: '22/12/2026' })).status, 422);
  assert.equal((await ruim({ titulo: 'x', data: '2026-12-22', horaInicio: '25:00' })).status, 422);
  assert.equal((await ruim({ titulo: 'x', data: '2026-12-22', horaInicio: '10:00', horaFim: '09:00' })).status, 422);
  assert.equal((await ruim({ titulo: 'x', data: '2026-12-22', responsavelId: '00000000-0000-0000-0000-000000000000' })).status, 422);
  assert.equal((await ruim({ titulo: 'x', data: '2026-12-22', clienteId: 'nao-existe' })).status, 422);
  await ruim({ titulo: 'Primeiro', data: '2026-12-22', horaInicio: '09:00', horaFim: '10:00', responsavelId: u.deboraId });
  const dup = await ruim({ titulo: 'Segundo', data: '2026-12-22', horaInicio: '09:30', horaFim: '10:30', responsavelId: u.deboraId });
  assert.equal(dup.json.ok, true); assert.equal(dup.json.avisos.length, 1);
  const seguido = await ruim({ titulo: 'Terceiro', data: '2026-12-22', horaInicio: '10:30', horaFim: '11:00', responsavelId: u.deboraId });
  assert.equal(seguido.json.avisos.length, 0);
  assert.equal((await s.call('agenda', 'GET', null, undefined)).status, 401);
});

test('Agenda: nutricionista só vincula cliente da própria carteira; página e SQL existem e não vazam dados', async () => {
  const s = setup(); const u = await usuarios(s);
  await s.call('clientes', 'POST', { acao: 'importar', clientes: [{ id: 'panna', nome: 'Panna', nutricionistaId: u.deboraId }, { id: 'piaui', nome: 'Piauí', nutricionistaId: u.jessicafId }] }, u.dir);
  assert.equal((await s.call('agenda', 'POST', { acao: 'criar', titulo: 'v', data: '2026-12-22', clienteId: 'piaui' }, u.debora)).status, 403);
  assert.equal((await s.call('agenda', 'POST', { acao: 'criar', titulo: 'v', data: '2026-12-22', clienteId: 'panna' }, u.debora)).json.ok, true);
  assert.deepEqual((await s.call('agenda', 'GET', null, u.debora)).json.clientes.map((c) => c.id), ['panna']);
  const sql = fs.readFileSync(path.join(root, 'supabase-central-agenda.sql'), 'utf8');
  assert.match(sql, /enable row level security/); assert.match(sql, /revoke all on public\.central_agenda from anon, authenticated/);
  assert.ok(fs.existsSync(path.join(root, 'central', 'agenda.html')));
  assert.ok(/page_agenda/.test(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')));
});

test('Menu: o link Planejamento estratégico só some para quem não é da Direção', () => {
  const js = fs.readFileSync(path.join(root, 'public', 'central-assets', 'cn-session.js'), 'utf8');
  assert.match(js, /if \(p\.papel !== 'direcao'\) \{ var pl = document\.querySelector\('a\[href="\/central\/planejamento"\]'\)/);
  assert.ok(!/else \{ var pl/.test(js));
});
