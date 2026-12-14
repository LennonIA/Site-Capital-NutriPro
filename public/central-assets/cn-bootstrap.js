(function () {
  'use strict';
  var err = document.getElementById('cn-err');
  document.getElementById('cn-boot').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target, b = f.querySelector('button'); err.textContent = ''; b.disabled = true;
    fetch('/api/central/bootstrap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ nome: f.nome.value, cargo: f.cargo.value, usuario: f.usuario.value, senha: f.senha.value }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j.ok) location.href = '/central/login'; else { err.textContent = j.error || 'Não foi possível criar.'; b.disabled = false; } })
      .catch(function () { err.textContent = 'Sem conexão.'; b.disabled = false; });
  });
})();
