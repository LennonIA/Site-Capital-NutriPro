/* Sessão da Central: preenche o usuário logado, mostra "Acessos" só para a Direção e trata o botão Sair. */
(function () {
  'use strict';
  function go() { location.href = '/central/login'; }
  fetch('/api/central/me', { credentials: 'same-origin' }).then(function (r) { if (r.status === 401) { go(); return null; } return r.json(); }).then(function (j) {
    if (!j || !j.ok) return;
    var p = j.perfil, $ = function (id) { return document.getElementById(id); };
    $('cn-uname').textContent = p.nome.split(' ')[0];
    $('cn-urole').textContent = p.cargo || p.papelNome;
    $('cn-uav').textContent = p.nome.charAt(0).toUpperCase();
    if (p.papel === 'direcao') $('cn-acessos').hidden = false;
    if (p.papel !== 'direcao' && p.papel !== 'financeiro') { var fi = document.querySelector('a[href="/central/financeiro"]'); if (fi) fi.hidden = true; }
    if (p.papel !== 'direcao') { var pl = document.querySelector('a[href="/central/planejamento"]'); if (pl) pl.hidden = true; }
  }).catch(function () {});
  document.getElementById('cn-logout').addEventListener('click', function () {
    fetch('/api/central/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: '{}' }).then(go, go);
  });
})();
