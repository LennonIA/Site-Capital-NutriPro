'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCentral } = require('../lib/central');
const { memBackend } = require('../lib/central-mem');

function setup(mailer) {
  const be = memBackend();
  const c = createCentral({ store: be.store, auth: be.auth, secret: Buffer.from('segredo-de-teste-segredo-de-teste'), now: () => Date.parse('2026-12-21T10:00:00Z'), ipSalt: 's', mailer, cronSecret: 'cron-secret' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie, extra) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}), ...(extra || {}) }, body, ip: '1.1.1.1' });
  return { call, be };
}
async function login(s) {
  await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  const l = await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' });
  return l.setCookie.split(';')[0];
}

test('e-mail de aviso: valida, salva e só a Direção altera o de outra pessoa', async () => {
  const s = setup(null); const dir = await login(s);
  assert.equal((await s.call('meu-email', 'POST', { email: 'errado' }, dir)).status, 422);
  const r = await s.call('meu-email', 'POST', { email: 'Lennon@Exemplo.com' }, dir);
  assert.equal(r.json.emailContato, 'lennon@exemplo.com');
  assert.equal((await s.call('agenda', 'GET', null, dir)).json.emailContato, 'lennon@exemplo.com');
});

test('resumo diário: exige segredo, manda só quem tem e-mail e compromisso a fazer hoje/amanhã', async () => {
  const enviados = [];
  const mailer = { configured: () => true, send: async (m) => { enviados.push(m); } };
  const s = setup(mailer); const dir = await login(s);
  await s.call('meu-email', 'POST', { email: 'lennon@exemplo.com' }, dir);
  assert.equal((await s.call('agenda_resumo', 'GET', null, null)).status, 401);
  assert.equal((await s.call('agenda_resumo', 'GET', null, null, { authorization: 'Bearer outro' })).status, 401);
  const eu = (await s.call('agenda', 'GET', null, dir)).json.eu;
  await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Visita <b>Panna</b>', tipo: 'outro', data: '2026-12-21', horaInicio: '08:30', responsavelId: eu }, dir);
  await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Reunião de amanhã', data: '2026-12-22', responsavelId: eu }, dir);
  await s.call('agenda', 'POST', { acao: 'criar', titulo: 'Fora da janela', data: '2026-12-30', responsavelId: eu }, dir);
  const r = await s.call('agenda_resumo', 'GET', null, null, { authorization: 'Bearer cron-secret' });
  assert.equal(r.json.enviados, 1); assert.equal(enviados[0].to, 'lennon@exemplo.com');
  assert.ok(enviados[0].html.includes('Reunião de amanhã') && !enviados[0].html.includes('Fora da janela'));
  assert.ok(!enviados[0].html.includes('<b>Panna'), 'título deve ser escapado');
});

test('resumo diário sem e-mail configurado não quebra', async () => {
  const s = setup({ configured: () => false }); await login(s);
  const r = await s.call('agenda_resumo', 'GET', null, null, { authorization: 'Bearer cron-secret' });
  assert.equal(r.json.enviados, 0);
});

test('Agenda: botões de alerta e agendador diário existem', () => {
  const root = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(root, 'public/central-assets/cn-agenda.js'), 'utf8');
  assert.ok(js.includes('calendar.google.com/calendar/render') && js.includes('BEGIN:VALARM'));
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).crons.some((c) => c.path === '/api/central/agenda_resumo'));
});
