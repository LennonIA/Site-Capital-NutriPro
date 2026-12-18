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
  const c = createCentral({ store: be.store, auth: be.auth, secret: Buffer.from('segredo-de-teste-segredo-de-teste'), now: () => 1_700_000_000_000, ipSalt: 's' });
  const H = { 'content-type': 'application/json', host: 'x.com' };
  const call = (route, method = 'POST', body, cookie) => c.handle({ method, route, headers: { ...H, ...(cookie ? { cookie } : {}) }, body, ip: '1.1.1.1' });
  const ck = (r) => r.setCookie.split(';')[0];
  return { call, ck, c };
}
async function usuarios(s) {
  await s.call('bootstrap', 'POST', { nome: 'Lennon Soares', usuario: 'lennon', senha: 'Senha-Forte-123' });
  const dir = s.ck(await s.call('login', 'POST', { usuario: 'lennon', senha: 'Senha-Forte-123' }));
  const out = { dir };
  for (const [u, nome, papel] of [['debora', 'Débora', 'nutricionista'], ['jessicaf', 'Jéssica Fernandes', 'nutricionista'], ['fin', 'Financeiro', 'financeiro']]) {
    const n = await s.call('usuarios', 'POST', { acao: 'criar', nome, usuario: u, papel }, dir);
    const l = await s.call('login', 'POST', { usuario: u, senha: n.json.senhaProvisoria });
    out[u] = s.ck(await s.call('trocar-senha', 'POST', { atual: n.json.senhaProvisoria, nova: 'NovaSenha-2026' }, s.ck(l)));
    out[u + 'Id'] = n.json.perfil.id;
  }
  return out;
}

test('Clientes: Direção importa; nutricionista vê só os seus e nunca os valores', async () => {
  const s = setup(); const u = await usuarios(s);
  const im = await s.call('clientes', 'POST', { acao: 'importar', clientes: [
    { id: 'panna-bread', nome: 'Panna Bread', status: 'ativo', nutricionistaId: u.deboraId, contrato: { valorMensal: 2000, diaPagamento: 5, vigenciaFim: '2026-07-28', contratante: 'Capital Nutri' } },
    { nome: 'Supermercado Piauí', status: 'ativo', nutricionistaId: u.jessicafId, contrato: { valorMensal: 3500, diaPagamento: 7 } },
    { nome: 'Santo Pão', status: 'a iniciar' },
    { nome: 'Dog', status: 'ex-cliente' },
  ] }, u.dir);
  assert.equal(im.json.salvos, 4);
  const d = (await s.call('clientes', 'GET', null, u.dir)).json;
  assert.equal(d.clientes.length, 4); assert.equal(d.veValores, true); assert.equal(d.podeEditar, true);
  assert.equal(d.clientes.find((c) => c.id === 'santo-pao').nutricionista, 'a definir');
  assert.equal(d.clientes.find((c) => c.id === 'panna-bread').contrato.valorMensal, 2000);
  const n = (await s.call('clientes', 'GET', null, u.debora)).json;
  assert.deepEqual(n.clientes.map((c) => c.id), ['panna-bread']);
  assert.equal(n.veValores, false);
  assert.ok(!('valorMensal' in n.clientes[0].contrato) && !('diaPagamento' in n.clientes[0].contrato));
  assert.ok(!JSON.stringify(n).includes('3500'));
  assert.equal((await s.call('clientes', 'POST', { acao: 'salvar', nome: 'X' }, u.debora)).status, 403);
  assert.equal((await s.call('clientes', 'POST', { acao: 'salvar', nome: 'X' }, u.fin)).status, 403);
  assert.equal((await s.call('clientes', 'GET', null)).status, 401);
});

test('Clientes: validação e reimportação preservam o vínculo com a nutricionista', async () => {
  const s = setup(); const u = await usuarios(s);
  assert.equal((await s.call('clientes', 'POST', { acao: 'salvar', nome: '' }, u.dir)).status, 422);
  assert.equal((await s.call('clientes', 'POST', { acao: 'salvar', nome: 'A', nutricionistaId: u.finId }, u.dir)).status, 422); // só nutricionista pode ser responsável
  await s.call('clientes', 'POST', { acao: 'salvar', id: 'a', nome: 'A', nutricionistaId: u.deboraId }, u.dir);
  await s.call('clientes', 'POST', { acao: 'importar', clientes: [{ id: 'a', nome: 'A', cidade: 'Brasília' }] }, u.dir);
  const c = (await s.call('clientes', 'GET', null, u.dir)).json.clientes[0];
  assert.equal(c.cidade, 'Brasília'); assert.equal(c.nutricionistaId, u.deboraId);
  const r = await s.call('clientes', 'POST', { acao: 'salvar', id: 'a', nome: 'A', status: 'qualquer', contrato: { valorMensal: -5, diaPagamento: 99, vigenciaFim: 'ontem' } }, u.dir);
  assert.equal(r.status, 200);
  const k = (await s.call('clientes', 'GET', null, u.dir)).json.clientes[0];
  assert.equal(k.status, 'ativo'); assert.equal(k.contrato.valorMensal, null); assert.equal(k.contrato.diaPagamento, null); assert.equal(k.contrato.vigenciaFim, null);
});

test('Financeiro: só Direção e Financeiro leem; só Direção importa; importação é repetível', async () => {
  const s = setup(); const u = await usuarios(s);
  const arq = { receitas: [{ competencia: '2026-12', cliente: 'Panna Bread', valor: 2000 }, { competencia: '2026-12', cliente: 'Ganash', valor: 6000 }], despesas: [{ competencia: '2026-12', categoria: 'Operacional', descricao: 'Contador', valor: 400 }] };
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.fin)).status, 403);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.debora)).status, 403);
  assert.equal((await s.call('financeiro', 'GET', null, u.debora)).status, 403);
  assert.deepEqual(await s.c.handle({ method: 'GET', route: 'page_financeiro', headers: { cookie: u.debora } }), { redirect: '/central' });
  assert.equal((await s.c.handle({ method: 'GET', route: 'page_financeiro', headers: { cookie: u.fin } })).page, 'financeiro');
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.dir)).json.receitas, 2);
  await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.dir); // de novo: não duplica
  const g = (await s.call('financeiro', 'GET', null, u.fin)).json;
  assert.equal(g.receitas.length, 2); assert.equal(g.despesas.length, 1); assert.equal(g.podeEditar, false);
  assert.equal(g.receitas[0].competencia, '2026-12');
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar', receitas: [{ competencia: '2026-13', cliente: 'X', valor: 1 }] }, u.dir)).status, 422);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar', receitas: [{ competencia: '2026-01', cliente: 'X', valor: -1 }] }, u.dir)).status, 422);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'importar' }, u.dir)).status, 422);
});

test('Clientes/Financeiro: SQL é aditivo, com RLS; nenhum dado real de cliente no repositório', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase-central-clientes.sql'), 'utf8');
  assert.ok(!/drop\s|truncate|delete\s+from|alter\s+table\s+\S+\s+drop/i.test(sql));
  for (const t of ['central_clientes', 'central_contratos', 'central_receitas', 'central_despesas']) { assert.match(sql, new RegExp(`create table if not exists public\\.${t}`)); assert.match(sql, new RegExp(`alter table public\\.${t}\\s+enable row level security`)); }
  const scan = (dir) => fs.readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return fs.statSync(p).isDirectory() ? scan(p) : [p]; });
  for (const f of [...scan(path.join(root, 'central')), ...scan(path.join(root, 'public/central-assets')), path.join(root, 'lib/central.js')]) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/27\.353\.041|30\.273\.678|05\.385\.914|47\.626\.881|Antero|Nilton Evangelista/.test(t), f + ' contém dado real de cliente');
  }
  for (const f of ['central/clientes.html', 'central/financeiro.html']) {
    const h = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(/noindex/.test(h) && !/<script>|onclick=|<script[^>]+src="https?:/.test(h), f);
  }
});

test('Lançamento manual: Direção adiciona, corrige e exclui; correção sobrevive à reimportação; painel usa dados reais', async () => {
  const s = setup(); const u = await usuarios(s);
  const arq = { receitas: [{ competencia: '2026-12', cliente: 'Ganash', valor: 6000 }], despesas: [{ competencia: '2026-12', categoria: 'Operacional', descricao: 'Contador', valor: 400 }] };
  await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.dir);
  const g0 = (await s.call('financeiro', 'GET', null, u.dir)).json;
  const rid = g0.receitas[0].id; assert.ok(rid);
  // só a Direção altera
  assert.equal((await s.call('financeiro', 'POST', { acao: 'editar', tipo: 'receita', id: rid, competencia: '2026-12', cliente: 'Ganash', valor: 7000 }, u.fin)).status, 403);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'excluir', tipo: 'receita', id: rid }, u.debora)).status, 403);
  // corrige 6000 -> 7500 e adiciona uma nova
  assert.equal((await s.call('financeiro', 'POST', { acao: 'editar', tipo: 'receita', id: rid, competencia: '2026-12', cliente: 'Ganash', valor: 7500 }, u.dir)).status, 200);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'lancar', tipo: 'receita', competencia: '2026-12', cliente: 'Panna Bread', valor: 2000 }, u.dir)).status, 200);
  assert.equal((await s.call('financeiro', 'POST', { acao: 'lancar', tipo: 'despesa', competencia: '2026-12', valor: 10 }, u.dir)).status, 422); // despesa sem descrição
  assert.equal((await s.call('financeiro', 'POST', { acao: 'lancar', tipo: 'receita', competencia: '2026-12', cliente: 'X', valor: -1 }, u.dir)).status, 422);
  // reimportar não desfaz a correção nem o lançamento manual
  await s.call('financeiro', 'POST', { acao: 'importar', ...arq }, u.dir);
  const g = (await s.call('financeiro', 'GET', null, u.dir)).json;
  assert.deepEqual(g.receitas.map((r) => r.valor).sort((a, b) => a - b), [2000, 6000, 7500]); // 7500 e 2000 mantidos; 6000 volta da importação
  const painel = (await s.call('painel', 'GET', null, u.dir)).json;
  assert.equal(painel.veValores, true); assert.equal(painel.meses[0].recebido, 15500);
  await s.call('financeiro', 'POST', { acao: 'excluir', tipo: 'receita', id: g.receitas.find((r) => r.valor === 2000).id }, u.dir);
  assert.equal((await s.call('financeiro', 'GET', null, u.dir)).json.receitas.length, 2);
});

test('Painel: nutricionista e outros perfis nunca recebem valores nem meses', async () => {
  const s = setup(); const u = await usuarios(s);
  await s.call('clientes', 'POST', { acao: 'importar', clientes: [{ nome: 'Panna Bread', nutricionistaId: u.deboraId, contrato: { valorMensal: 2000, vigenciaFim: '2030-01-01' } }, { nome: 'Piauí', nutricionistaId: u.jessicafId, contrato: { valorMensal: 3500 } }, { nome: 'Dog', status: 'ex-cliente' }] }, u.dir);
  await s.call('financeiro', 'POST', { acao: 'importar', receitas: [{ competencia: '2026-12', cliente: 'Panna Bread', valor: 2000 }] }, u.dir);
  const n = (await s.call('painel', 'GET', null, u.debora)).json;
  assert.equal(n.veValores, false); assert.equal(n.meses, null); assert.deepEqual(n.clientes.map((c) => c.nome), ['Panna Bread']);
  assert.ok(!JSON.stringify(n).includes('2000') && !JSON.stringify(n).includes('3500'));
  const d = (await s.call('painel', 'GET', null, u.dir)).json;
  assert.deepEqual(d.clientes.map((c) => c.nome).sort(), ['Panna Bread', 'Piauí']); // ex-cliente fora do painel
  assert.equal((await s.call('painel', 'GET')).status, 401);
});

test('Receita não paga fica em "a receber" e não entra no recebido', async () => {
  const s = setup(); const u = await usuarios(s);
  await s.call('financeiro', 'POST', { acao: 'importar', receitas: [{ competencia: '2026-12', cliente: 'Ganash', valor: 6000 }, { competencia: '2026-12', cliente: 'Cerrado', valor: 1000, pago: false }] }, u.dir);
  const p = (await s.call('painel', 'GET', null, u.dir)).json.meses[0];
  assert.equal(p.recebido, 6000); assert.equal(p.areceber, 1000);
  const g = (await s.call('financeiro', 'GET', null, u.dir)).json.receitas.find((r) => r.cliente === 'Cerrado');
  await s.call('financeiro', 'POST', { acao: 'editar', tipo: 'receita', id: g.id, competencia: '2026-12', cliente: 'Cerrado', valor: 1000, pago: true }, u.dir);
  const q = (await s.call('painel', 'GET', null, u.dir)).json.meses[0];
  assert.equal(q.recebido, 7000); assert.equal(q.areceber, 0);
});
