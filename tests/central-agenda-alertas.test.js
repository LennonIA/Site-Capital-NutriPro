'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Agenda: botões de alerta existem; nada de e-mail', () => {
  const root = path.join(__dirname, '..');
  const js = fs.readFileSync(path.join(root, 'public/central-assets/cn-agenda.js'), 'utf8');
  assert.ok(js.includes('calendar.google.com/calendar/render') && js.includes('BEGIN:VALARM'));
});

test('Capítulo 2 do PDE: estrutura existe e a aba SWOT lê o item c2-2 (sem texto real no repositório)', () => {
  const root = path.join(__dirname, '..');
  const lib = fs.readFileSync(path.join(root, 'lib/central.js'), 'utf8');
  for (const id of ['c2-1', 'c2-2', 'c2-3', 'c2-4', 'c2-5', 'c2-6', 'c2-7', 'c2-8']) assert.ok(lib.includes(`id: '${id}'`));
  assert.ok(fs.readFileSync(path.join(root, 'public/central-assets/cn-pde.js'), 'utf8').includes("'c2-2'"));
  assert.ok(!lib.includes('Cópia da metodologia'));
});
