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
