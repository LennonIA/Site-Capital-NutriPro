(function () {
  'use strict';
  var err = document.getElementById('cn-err');
  document.getElementById('cn-pw').addEventListener('submit', function (e) {
    e.preventDefault(); var f = e.target, b = f.querySelector('button');
    if (f.nova.value !== f.nova2.value) { err.textContent = 'As duas senhas novas não são iguais.'; return; }
    err.textContent = ''; b.disabled = true;
    fetch('/api/central/trocar-senha', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ atual: f.atual.value, nova: f.nova.value }) })
      .then(function (r) { if (r.status === 401 && !f.atual.value) { location.href = '/central/login'; } return r.json(); })
      .then(function (j) { if (j.ok) location.href = '/central'; else { err.textContent = j.error || 'Não foi possível salvar.'; b.disabled = false; } })
      .catch(function () { err.textContent = 'Sem conexão. Tente novamente.'; b.disabled = false; });
  });
})();
