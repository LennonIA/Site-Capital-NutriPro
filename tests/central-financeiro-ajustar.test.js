'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('Financeiro: aba Por cliente tem Ajustar (correção mês a mês e reajuste)', () => {
  const root = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(root, 'public/central-assets/cn-financeiro.js'), 'utf8');
  assert.ok(js.includes('function ajustar') && js.includes('Aplicar a partir do mês'));
  assert.ok(fs.readFileSync(path.join(root, 'central/financeiro.html'), 'utf8').includes('Valor do último mês'));
});
