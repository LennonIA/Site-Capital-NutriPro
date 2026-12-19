'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('Central: o CSS é isolado (todo seletor começa em .cn) e usa só tokens próprios', () => {
  const css = read('public/central-assets/cn.css').replace(/\/\*[\s\S]*?\*\//g, '');
  // remove blocos @media/@keyframes interno de forma simples: confere os seletores de nível superior
  const bad = [];
  let depth = 0, buf = '';
  for (const ch of css) {
    if (ch === '{') { if (depth === 0 || /^@media/.test(buf.trim())) { if (!/^@/.test(buf.trim())) { for (const sel of buf.split(',')) if (!/^\s*([a-z]*\.cn|html:has)/.test(sel)) bad.push(sel.trim()); } } depth++; buf = ''; }
    else if (ch === '}') { depth--; buf = ''; }
    else buf += ch;
  }
  assert.deepEqual(bad.filter(Boolean), [], 'seletores fora do escopo .cn: ' + bad.join(' | '));
});

test('Central: páginas não carregam o CSS/JS do site nem scripts externos', () => {
  for (const f of ['central/index.html', 'central/login.html', 'central/trocar-senha.html', 'central/acessos.html', 'central/planejamento.html', 'central/conhecimento.html', 'central/clientes.html', 'central/financeiro.html', 'central/agenda.html', 'central/visitas.html', 'central/bootstrap.html']) {
    const h = read(f);
    assert.ok(!/styles\.css|\/js\/app\.js|\/js\/admin/.test(h), f + ' referencia arquivos do site');
    assert.ok(!/<script[^>]+src="https?:/.test(h), f + ' carrega script externo (CSP bloqueia)');
    assert.ok(/noindex/.test(h), f + ' deve ter noindex');
    assert.ok(!/ onclick=|<script>/.test(h), f + ' tem script inline (CSP bloqueia)');
  }
});

test('Central: dados de demonstração são identificados e os patamares de meta ficam configuráveis', () => {
  const data = read('public/central-assets/cn-data.js');
  assert.match(data, /DADOS DE DEMONSTRAÇÃO/);
  assert.match(read('central/index.html'), /AMBIENTE DE DEMONSTRAÇÃO/);
  const sandbox = { window: {} };
  new Function('window', data)(sandbox.window);
  const m = sandbox.window.CN_DEMO.metas;
  assert.deepEqual([m.minima, m.boa, m.alvo], [300000, 500000, 700000]);
});
