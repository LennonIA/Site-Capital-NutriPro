/* Tela de entrada da Central: envia usuário e senha para /api/central/login (cookie HttpOnly de sessão). */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-loginbg'), { map: true, density: 18000, mx: .6, my: .3, mapScale: .62 });
  var err = document.getElementById('cn-err');
  document.getElementById('cn-login').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, btn = f.querySelector('button[type=submit]');
    if (!f.usuario.value.trim() || !f.senha.value) { err.textContent = 'Informe usuário e senha.'; return; }
    err.textContent = ''; btn.disabled = true;
    fetch('/api/central/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ usuario: f.usuario.value, senha: f.senha.value }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Resposta inesperada.' }; }); })
      .then(function (j) { if (j.ok) { location.href = j.destino || '/central'; } else { err.textContent = j.error || 'Não foi possível entrar.'; btn.disabled = false; } })
      .catch(function () { err.textContent = 'Sem conexão. Tente novamente.'; btn.disabled = false; });
  });
  document.getElementById('cn-forgot').addEventListener('click', function (e) {
    e.preventDefault(); err.textContent = 'Peça à Direção para gerar uma nova senha provisória para você.';
  });
})();
