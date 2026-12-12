'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const cv = require('../lib/curriculos');
const { fileStore } = require('../lib/cv-store');
const h = require('../lib/cv-handlers');

const pdf = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n${extra}\ntrailer<<>>\n%%EOF\n`, 'latin1');
const b64 = (b) => b.toString('base64');
const base = (o = {}) => ({ nome: 'Maria da Silva', whatsapp: '(61) 99863-4119', cidade: 'Taguatinga', uf: 'df', cargos: ['padeira'], anos: '4', empresas: 'Padaria Pão Quente', imediato: true, consentimento: true, maiorIdade: true, arquivo: { dados: b64(pdf()) }, ...o });

test('canonRole: feminino, plural, alias e fora do catálogo', () => {
  assert.equal(cv.canonRole('padeira'), 'Padeiro');
  assert.equal(cv.canonRole('  PADEIROS '), 'Padeiro');
  assert.equal(cv.canonRole('garçonete'), 'Garçom');
  assert.equal(cv.canonRole('astronauta'), 'Astronauta');
});

test('validação: obrigatórios e telefone', () => {
  const { errors } = cv.validateCandidate({});
  for (const k of ['nome', 'whatsapp', 'cidade', 'cargos', 'consentimento']) assert.ok(errors[k], k);
  assert.ok(cv.validateCandidate(base({ whatsapp: '123' })).errors.whatsapp);
  assert.ok(cv.validateCandidate(base({ consentimento: false })).errors.consentimento);
  assert.ok(cv.validateCandidate(base({ maiorIdade: false })).errors.maiorIdade);
  const ok = cv.validateCandidate(base({ whatsapp: '+55 61 99863-4119' }));
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.cand.whatsapp, '61998634119');
  assert.equal(ok.cand.uf, 'DF');
});

test('arquivo: aceita PDF limpo, recusa PDF com JavaScript, executável e grande', () => {
  assert.equal(cv.checkFile(pdf()).ext, 'pdf');
  assert.ok(cv.checkFile(pdf('/JavaScript (app.alert(1))')).error);
  assert.ok(cv.checkFile(pdf('/OpenAction')).error);
  assert.ok(cv.checkFile(Buffer.from('MZ\x90\x00 exe')).error);
  assert.ok(cv.checkFile(Buffer.alloc(cv.MAX_FILE + 1, 0x25)).error);
  assert.ok(cv.checkFile(Buffer.from('%PDF-1.4 sem fim')).error);
  assert.equal(cv.checkFile(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50), Buffer.from([0xff, 0xd9])])).ext, 'jpg');
});

function zipOf(names) {
  const parts = []; const cds = []; let off = 0;
  for (const n of names) {
    const nb = Buffer.from(n); const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(nb.length, 26);
    parts.push(lh, nb); const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(off, 42); cds.push(cd, nb); off += 30 + nb.length;
  }
  return Buffer.concat([...parts, ...cds, Buffer.alloc(22)]);
}
test('arquivo: DOCX válido e DOCX com macro', () => {
  assert.equal(cv.checkFile(zipOf(['[Content_Types].xml', 'word/document.xml'])).ext, 'docx');
  assert.ok(cv.checkFile(zipOf(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin'])).error);
  assert.ok(cv.checkFile(zipOf(['a.txt'])).error);
});

test('envio: salva, guarda arquivo, limita por IP e exige currículo ou resumo', async () => {
  const store = fileStore(null);
  const r = await h.submit(store, base(), '1.1.1.1', 's');
  assert.equal(r.status, 201);
  const row = (await store.list())[0];
  assert.deepEqual(row.cargos, ['Padeiro']);
  assert.ok(await store.getFile(row.arquivo_path));
  assert.equal((await h.submit(store, base({ arquivo: undefined, resumo: '', empresas: '' }), '2.2.2.2', 's')).status, 422);
  assert.equal((await h.submit(store, base({ website: 'robo' }), '3.3.3.3', 's')).status, 400);
  for (let i = 0; i < 4; i++) await h.submit(store, base(), '1.1.1.1', 's');
  assert.equal((await h.submit(store, base(), '1.1.1.1', 's')).status, 429);
});

test('busca em linguagem natural', async () => {
  const store = fileStore(null);
  const mk = (o, ip) => h.submit(store, base(o), ip, 's');
  await mk({ nome: 'Ana Souza', cargos: ['Padeiro'], anos: '5', cidade: 'Taguatinga', imediato: true }, 'a');
  await mk({ nome: 'Bia Lima', cargos: ['Confeiteiro'], anos: '1', cidade: 'Ceilândia', imediato: false, empresas: 'Restaurante Sabor' }, 'b');
  await mk({ nome: 'Caio Rocha', cargos: ['Chapeiro'], anos: '3', cidade: 'Taguatinga', temporario: true, imediato: false, empresas: 'Hamburgueria Top' }, 'c');
  const rows = await store.list();
  const names = (q) => cv.search(rows, q).results.map((r) => r.nome);
  assert.deepEqual(names('padeiros'), ['Ana Souza']);
  assert.deepEqual(names('padeiro ou confeiteiro'), ['Ana Souza', 'Bia Lima'].sort((a, b) => names('padeiro ou confeiteiro').indexOf(a) - names('padeiro ou confeiteiro').indexOf(b)));
  assert.deepEqual(names('mais de 2 anos em Taguatinga'), ['Ana Souza', 'Caio Rocha']);
  assert.deepEqual(names('disponível imediato'), ['Ana Souza']);
  assert.deepEqual(names('aceita temporário'), ['Caio Rocha']);
  assert.deepEqual(names('trabalhou em hamburgueria'), ['Caio Rocha']);
  const s = cv.search(rows, 'padeiro jovem mulher solteira');
  assert.deepEqual(s.results.map((r) => r.nome), ['Ana Souza']);
  assert.ok(s.ignorados.length >= 2);
  assert.equal(cv.search(rows, '').results.length, 3);
});

test('painel: lista, status, notas, arquivo, csv seguro, exclusão e expiração', async () => {
  const store = fileStore(null);
  await h.submit(store, base({ nome: '=cmd Perigo', arquivo: { dados: b64(pdf()) } }), 'x', 's');
  const l = await h.admin(store, 'cv_list', { method: 'GET', query: {} });
  const c = l.json.candidatos[0];
  assert.equal(c.ip_hash, undefined);
  assert.equal(c.tem_arquivo, true);
  assert.equal((await h.admin(store, 'cv_item', { method: 'PATCH', id: c.id, body: { status: 'entrevista', notas: 'ótima' } })).json.candidato.status, 'entrevista');
  assert.equal((await h.admin(store, 'cv_item', { method: 'PATCH', id: c.id, body: { status: 'xx' } })).status, 422);
  assert.equal((await h.admin(store, 'cv_item', { method: 'PATCH', id: '../etc', body: {} })).status, 400);
  const f = await h.admin(store, 'cv_file', { method: 'GET', id: c.id });
  assert.equal(f.headers['Content-Type'], 'application/pdf');
  const csv = (await h.admin(store, 'cv_csv', { method: 'GET', query: {} })).body;
  assert.ok(csv.includes('"\'=cmd Perigo"'));
  await store.update(c.id, { expira_em: '2000-01-01T00:00:00Z' });
  assert.equal((await h.admin(store, 'cv_purge', { method: 'POST' })).json.removidos, 1);
  assert.equal((await store.list()).length, 0);
  assert.equal(await store.getFile(c.id + '.pdf'), null);
});

test('busca: "em <cidade>" desconhecida não devolve candidatos de outras cidades', async () => {
  const store = fileStore(null);
  await h.submit(store, base({ cidade: 'Taguatinga' }), 'q', 's');
  const rows = await store.list();
  assert.equal(cv.search(rows, 'padeiro em Ceilândia').results.length, 0);
  assert.equal(cv.search(rows, 'padeiro em Taguatinga').results.length, 1);
  assert.equal(cv.search(rows, 'trabalhou em padaria').results.length, 1);
});

test('consentimento: grava versão do termo e data; purga automática só apaga vencidos', async () => {
  const store = fileStore(null);
  await h.submit(store, base(), 'k1', 's');
  await h.submit(store, base({ nome: 'Pedro Alves Lima' }), 'k2', 's');
  const [a, b] = await store.list();
  assert.equal(a.termo_versao, cv.TERMO_VERSAO);
  assert.ok(a.consentimento_em);
  await store.update(b.id, { expira_em: '2000-01-01T00:00:00Z' });
  assert.equal(await h.purgeExpired(store), 1);
  assert.equal((await store.list()).length, 1);
});

test('aviso: mensagem mínima, canais configurados e falha não derruba o envio', async () => {
  const { buildMessage, notifyNewCandidate } = require('../lib/cv-notify');
  const store = fileStore(null);
  await h.submit(store, base({ email: 'maria@x.com' }), 'n1', 's');
  const row = (await store.list())[0];
  const msg = buildMessage(row);
  assert.ok(msg.includes('Maria (Taguatinga/DF)') && msg.includes(row.id) && msg.includes('Padeiro'));
  assert.ok(!msg.includes('99863') && !msg.includes('maria@x.com') && !msg.includes('da Silva'));
  const calls = [];
  const ok = async (url, opt) => { calls.push(url); return { ok: true }; };
  assert.deepEqual(await notifyNewCandidate(row, {}, ok), {});
  const both = { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '-100', CALLMEBOT_PHONE: '5561998634119', CALLMEBOT_APIKEY: 'k' };
  assert.deepEqual(await notifyNewCandidate(row, both, ok), { telegram: 'ok', whatsapp: 'ok' });
  assert.ok(calls[0].startsWith('https://api.telegram.org/bott/sendMessage'));
  const bad = async () => { throw new Error('rede'); };
  assert.deepEqual(await notifyNewCandidate(row, both, bad), { telegram: 'falhou', whatsapp: 'falhou' });
  const r = await h.submit(fileStore(null), base(), 'n2', 's', async () => { throw new Error('x'); });
  assert.equal(r.status, 201);
});

test('região administrativa: DF exige RA válida, aceita apelidos e fora do DF segue livre', () => {
  const fs = require('node:fs');
  assert.equal(cv.validateCandidate(base({ cidade: 'Brasília', uf: 'DF' })).cand.cidade, 'Plano Piloto');
  assert.equal(cv.validateCandidate(base({ cidade: 'taguatinga', uf: 'df' })).cand.cidade, 'Taguatinga');
  assert.ok(cv.validateCandidate(base({ cidade: 'Bairro Inventado', uf: 'DF' })).errors.cidade);
  assert.equal(cv.validateCandidate(base({ cidade: 'Valparaíso de Goiás', uf: 'GO' })).errors.cidade, undefined);
  const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'curriculo.html'), 'utf8');
  const r = require('../lib/regioes.json');
  for (const n of [...r.df, ...r.entorno]) assert.ok(html.includes(`value="${n}"`), `falta no formulário: ${n}`);
});
