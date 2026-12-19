'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCentral, makeToken, readToken, passwordError, normUsuario, COOKIE } = require('../lib/central');
const { memBackend } = require('../lib/central-mem');

const SECRET = Buffer.from('segredo-de-teste-segredo-de-teste');
function setup() {
  const be = memBackend();
  let t = 1_700_000_000_000;
  const c = createCentral({ store: be.store, auth: be.auth, secret: SECRET, now: () => t, ipSalt: 's' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}) }, body, ip: '1.1.1.1' });
  const ck = (r) => r.setCookie.split(';')[0];
  return { be, c, call, ck, advance: (ms) => { t += ms; } };
}
async function comDirecao(s) {
  const r = await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'Lennon', cargo: 'Gestor', senha: 'Senha-Forte-123' });
  assert.equal(r.status, 201);
  const l = await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' });
  assert.equal(l.status, 200);
  return s.ck(l);
}

test('bootstrap cria a Direção uma única vez', async () => {
  const s = setup();
  const r = await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  assert.equal(r.status, 201); assert.equal(r.json.perfil.papel, 'direcao');
  const r2 = await s.call('bootstrap', 'POST', { nome: 'Outro', usuario: 'outro', senha: 'Senha-Forte-123' });
  assert.equal(r2.status, 403);
  assert.deepEqual((await s.c.handle({ method: 'GET', route: 'page_bootstrap', headers: {} })), { redirect: '/central/login' });
});

test('login: senha errada e usuário inexistente dão a mesma mensagem; login ok entrega cookie HttpOnly', async () => {
  const s = setup(); await comDirecao(s);
  const a = await s.call('login', 'POST', { usuario: 'lennon', senha: 'errada-123456' });
  const b = await s.call('login', 'POST', { usuario: 'ninguem', senha: 'errada-123456' });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.error, b.json.error);
  const ok = await s.call('login', 'POST', { usuario: 'LENNON', senha: 'Senha-Forte-123' });
  assert.match(ok.setCookie, /HttpOnly/); assert.match(ok.setCookie, /Secure/); assert.match(ok.setCookie, /SameSite=Strict/);
});

test('bloqueia após muitas tentativas erradas do mesmo IP', async () => {
  const s = setup(); await comDirecao(s);
  for (let i = 0; i < 8; i++) await s.call('login', 'POST', { usuario: 'lennon', senha: 'errada-123456' });
  const r = await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' });
  assert.equal(r.status, 429);
});

test('API e páginas exigem sessão; token adulterado ou expirado é recusado', async () => {
  const s = setup(); const cookie = await comDirecao(s);
  assert.equal((await s.call('me', 'GET')).status, 401);
  assert.deepEqual(await s.c.handle({ method: 'GET', route: 'page_index', headers: {} }), { redirect: '/central/login' });
  assert.equal((await s.call('me', 'GET', null, cookie)).status, 200);
  assert.equal((await s.call('me', 'GET', null, cookie.slice(0, -2) + 'xx')).status, 401);
  s.advance(13 * 3600e3);
  assert.equal((await s.call('me', 'GET', null, cookie)).status, 401);
});

test('Direção cria nutricionista com senha provisória; troca obrigatória no primeiro acesso', async () => {
  const s = setup(); const dir = await comDirecao(s);
  const n = await s.call('usuarios', 'POST', { acao: 'criar', nome: 'Débora', usuario: 'debora', cargo: 'Nutricionista', papel: 'nutricionista' }, dir);
  assert.equal(n.status, 201); assert.ok(n.json.senhaProvisoria);
  const l = await s.call('login', 'POST', { usuario: 'debora', senha: n.json.senhaProvisoria });
  assert.equal(l.json.destino, '/central/trocar-senha');
  const ck = s.ck(l);
  assert.equal((await s.call('usuarios', 'GET', null, ck)).status, 403); // bloqueada até trocar
  assert.deepEqual(await s.c.handle({ method: 'GET', route: 'page_index', headers: { cookie: ck } }), { redirect: '/central/trocar-senha' });
  assert.equal((await s.call('trocar-senha', 'POST', { atual: 'errada', nova: 'NovaSenha-2026' }, ck)).status, 401);
  assert.equal((await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'curta' }, ck)).status, 422);
  const t = await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, ck);
  assert.equal(t.status, 200);
  const ck2 = s.ck(t);
  assert.equal((await s.call('me', 'GET', null, ck)).status, 401); // sessão antiga invalidada
  assert.equal((await s.call('me', 'GET', null, ck2)).json.perfil.trocarSenha, false);
  assert.equal((await s.call('login', 'POST', { usuario: 'debora', senha: n.json.senhaProvisoria })).status, 401);
});

test('permissões: nutricionista não gerencia acessos nem abre a página de acessos', async () => {
  const s = setup(); const dir = await comDirecao(s);
  const n = await s.call('usuarios', 'POST', { acao: 'criar', nome: 'Débora', usuario: 'debora', papel: 'nutricionista' }, dir);
  const l = await s.call('login', 'POST', { usuario: 'debora', senha: n.json.senhaProvisoria });
  const t = await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l));
  const ck = s.ck(t);
  assert.equal((await s.call('usuarios', 'GET', null, ck)).status, 403);
  assert.equal((await s.call('usuarios', 'POST', { acao: 'criar', nome: 'X Y', usuario: 'xy', papel: 'direcao' }, ck)).status, 403);
  assert.deepEqual(await s.c.handle({ method: 'GET', route: 'page_acessos', headers: { cookie: ck } }), { redirect: '/central' });
});

test('redefinir senha e desativar invalidam a sessão; não dá para desativar a última Direção', async () => {
  const s = setup(); const dir = await comDirecao(s);
  const n = await s.call('usuarios', 'POST', { acao: 'criar', nome: 'Jéssica Fernandes', usuario: 'jessica.f', papel: 'nutricionista' }, dir);
  const id = n.json.perfil.id;
  const r = await s.call('usuarios', 'POST', { acao: 'redefinir_senha', id }, dir);
  assert.ok(r.json.senhaProvisoria && r.json.senhaProvisoria !== n.json.senhaProvisoria);
  assert.equal((await s.call('login', 'POST', { usuario: 'jessica.f', senha: n.json.senhaProvisoria })).status, 401);
  assert.equal((await s.call('login', 'POST', { usuario: 'jessica.f', senha: r.json.senhaProvisoria })).status, 200);
  await s.call('usuarios', 'POST', { acao: 'desativar', id }, dir);
  assert.equal((await s.call('login', 'POST', { usuario: 'jessica.f', senha: r.json.senhaProvisoria })).status, 401);
  const me = (await s.call('me', 'GET', null, dir)).json.perfil.id;
  assert.equal((await s.call('usuarios', 'POST', { acao: 'desativar', id: me }, dir)).status, 422);
  assert.equal((await s.call('usuarios', 'POST', { acao: 'mudar_perfil', id: me, papel: 'financeiro' }, dir)).status, 422);
});

test('proteção CSRF: POST sem JSON ou de outra origem é recusado; logout limpa o cookie', async () => {
  const s = setup(); const dir = await comDirecao(s);
  assert.equal((await s.c.handle({ method: 'POST', route: 'logout', headers: { host: 'x.com', 'content-type': 'text/plain', cookie: dir }, body: {} })).status, 415);
  assert.equal((await s.c.handle({ method: 'POST', route: 'logout', headers: { host: 'x.com', origin: 'https://evil.com', 'content-type': 'application/json', cookie: dir }, body: {} })).status, 403);
  const out = await s.call('logout', 'POST', {}, dir);
  assert.match(out.setCookie, /Max-Age=0/);
});

test('utilitários: política de senha, normalização de usuário, token', () => {
  assert.ok(passwordError('curta1')); assert.ok(passwordError('somenteletrasaqui')); assert.equal(passwordError('Senha-Forte-123', 'joao'), null);
  assert.equal(normUsuario(' Jéssica.Soares '), 'jessica.soares');
  const t = makeToken(SECRET, { user_id: 'u', sessao_versao: 1 }, 1000);
  assert.equal(readToken(SECRET, t, 2000).u, 'u'); assert.equal(readToken(Buffer.from('outro'), t, 2000), null);
  assert.equal(COOKIE, 'cn_sess');
});

test('a Central não expõe a chave de serviço e o SQL é aditivo (sem drop/alter em tabelas existentes)', () => {
  const fs = require('fs'), path = require('path');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase-central.sql'), 'utf8').toLowerCase();
  assert.ok(!/drop\s|truncate|delete\s+from|alter table public\.(leads|candidatos)/.test(sql));
  assert.match(sql, /enable row level security/);
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'public', 'central-assets'))) {
    assert.ok(!/service_role|SUPABASE_SERVICE/i.test(fs.readFileSync(path.join(__dirname, '..', 'public', 'central-assets', f), 'utf8')), f);
  }
});

test('vercel.json: destinos dos rewrites não usam ":" fora de variáveis (a Vercel rejeita o deploy)', () => {
  const v = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'vercel.json'), 'utf8'));
  for (const r of v.rewrites) assert.ok(!/=[^&]*[a-z]:[a-z]/i.test(r.destination), r.destination);
});

test('PDE: só a Direção lê e grava; importação e edição persistem; item desconhecido é recusado', async () => {
  const s = setup(); const dir = await comDirecao(s);
  const g = await s.call('pde', 'GET', null, dir);
  assert.equal(g.json.itens.length, 20); assert.equal(g.json.itens[0].status, 'sem texto');
  const im = await s.call('pde', 'POST', { acao: 'importar', itens: [{ id: 'c1-1', texto: '## Visão\n\nTexto', status: 'aprovado' }, { id: 'c1-2', texto: 'x', status: 'invalido' }] }, dir);
  assert.equal(im.json.salvos, 2);
  const g2 = (await s.call('pde', 'GET', null, dir)).json.itens;
  assert.equal(g2[0].status, 'aprovado'); assert.equal(g2[1].status, 'rascunho');
  await s.call('pde', 'POST', { acao: 'salvar', id: 'c1-1', texto: '', status: 'aprovado' }, dir);
  assert.equal((await s.call('pde', 'GET', null, dir)).json.itens[0].status, 'sem texto'); // sem texto não fica "aprovado"
  assert.equal((await s.call('pde', 'POST', { acao: 'salvar', id: 'zzz', texto: 'a' }, dir)).status, 422);
  const n = await s.call('usuarios', 'POST', { acao: 'criar', nome: 'Débora', usuario: 'debora', papel: 'nutricionista' }, dir);
  const l = await s.call('login', 'POST', { usuario: 'debora', senha: n.json.senhaProvisoria });
  const t = await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l));
  assert.equal((await s.call('pde', 'GET', null, s.ck(t))).status, 403);
  assert.equal((await s.call('pde', 'POST', { acao: 'salvar', id: 'c1-1', texto: 'a' }, s.ck(t))).status, 403);
});

test('o repositório não contém o texto do PDE nem dados financeiros reais', () => {
  const fs = require('fs'), path = require('path');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' || e.name === '.git' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(__dirname, '..', 'public', 'central-assets')).concat(walk(path.join(__dirname, '..', 'central')))) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/ecossistema empresarial multimilion|Senso de dono|Soluções em alimentação\s+PDE/i.test(t), f);
  }
});
