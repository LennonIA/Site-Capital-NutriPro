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
  const c = createCentral({ store: be.store, auth: be.auth, secret: Buffer.from('segredo-de-teste-segredo-de-teste'), now: () => Date.parse('2026-12-21T15:00:00Z'), ipSalt: 's' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}) }, body, ip: '1.1.1.1' });
  return { call, ck: (r) => r.setCookie.split(';')[0] };
}
async function equipe(s) {
  await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  const dir = s.ck(await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' }));
  const o = { dir };
  for (const [u, nome] of [['debora', 'Débora'], ['jessicaf', 'Jéssica Fernandes']]) {
    const n = await s.call('usuarios', 'POST', { acao: 'criar', nome, usuario: u, papel: 'nutricionista' }, dir);
    const l = await s.call('login', 'POST', { usuario: u, senha: n.json.senhaProvisoria });
    o[u] = s.ck(await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l)));
    o[u + 'Id'] = n.json.perfil.id;
  }
  await s.call('clientes', 'POST', { acao: 'salvar', nome: 'Panna Bread', nutricionistaId: o.deboraId }, dir);
  await s.call('clientes', 'POST', { acao: 'salvar', nome: 'Supermercado Piauí', nutricionistaId: o.jessicafId }, dir);
  return o;
}

test('Visitas: cada profissional marca a sua, só nos seus clientes, com nome/dia/horário registrados', async () => {
  const s = setup(); const u = await equipe(s);
  const ok = await s.call('visitas', 'POST', { acao: 'agendar', clienteId: 'panna-bread', data: '2026-12-22', horaInicio: '09:00', horaFim: '11:00' }, u.debora);
  assert.equal(ok.json.ok, true);
  const outro = await s.call('visitas', 'POST', { acao: 'agendar', clienteId: 'supermercado-piaui', data: '2026-12-22', horaInicio: '14:00' }, u.debora);
  assert.equal(outro.status >= 400, true, 'não pode marcar em cliente de outra nutricionista');
  assert.equal((await s.call('visitas', 'POST', { acao: 'agendar', data: '2026-12-22' }, u.debora)).status, 422);
  const deb = (await s.call('visitas', 'GET', null, u.debora)).json;
  assert.equal(deb.visitas.length, 1); assert.equal(deb.visitas[0].responsavel, 'Débora'); assert.equal(deb.visitas[0].horaInicio, '09:00'); assert.equal(deb.clientes.length, 1);
  assert.equal((await s.call('visitas', 'GET', null, u.jessicaf)).json.visitas.length, 0);
  assert.equal((await s.call('visitas', 'GET', null, u.dir)).json.visitas.length, 1);
});

test('Visitas: registrar exige relato e evidência; não realizada exige motivo; só o responsável ou a gestão', async () => {
  const s = setup(); const u = await equipe(s);
  await s.call('visitas', 'POST', { acao: 'agendar', clienteId: 'panna-bread', data: '2026-12-21', horaInicio: '09:00' }, u.debora);
  const id = (await s.call('visitas', 'GET', null, u.debora)).json.visitas[0].id;
  assert.equal((await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'realizada', relato: 'curto', evidencia: 'foto' }, u.debora)).status, 422);
  assert.equal((await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'realizada', relato: 'Conferi temperaturas, treinei a equipe e corrigi o armazenamento.' }, u.debora)).status, 422);
  assert.equal((await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'realizada', relato: 'Conferi temperaturas, treinei a equipe e corrigi o armazenamento.', evidencia: 'Fotos no grupo do cliente' }, u.jessicaf)).status, 403);
  const r = await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'realizada', relato: 'Conferi temperaturas, treinei a equipe e corrigi o armazenamento.', evidencia: 'Fotos no grupo do cliente' }, u.debora);
  assert.equal(r.json.ok, true);
  const v = (await s.call('visitas', 'GET', null, u.dir)).json.visitas[0];
  assert.equal(v.status, 'feito'); assert.ok(v.concluidaEm); assert.ok(v.evidencia.includes('Fotos'));
  await s.call('visitas', 'POST', { acao: 'reabrir', id }, u.dir);
  assert.equal((await s.call('visitas', 'GET', null, u.dir)).json.visitas[0].status, 'a fazer');
  assert.equal((await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'nao_realizada', motivo: 'ab' }, u.debora)).status, 422);
  assert.equal((await s.call('visitas', 'POST', { acao: 'registrar', id, resultado: 'nao_realizada', motivo: 'Cliente fechado por feriado' }, u.debora)).json.ok, true);
  assert.equal((await s.call('visitas', 'GET', null, u.dir)).json.visitas[0].status, 'cancelado');
});

test('Visitas: página, rota e SQL existem', () => {
  assert.ok(fs.existsSync(path.join(root, 'central/visitas.html')) && fs.existsSync(path.join(root, 'supabase-central-visitas.sql')));
  assert.ok(/page_visitas/.test(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')));
  for (const f of ['index', 'clientes', 'financeiro', 'agenda', 'planejamento', 'conhecimento']) assert.ok(fs.readFileSync(path.join(root, 'central', f + '.html'), 'utf8').includes('href="/central/visitas"'));
});
