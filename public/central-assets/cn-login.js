/* Tela de entrada da Central. A autenticação real (Supabase Auth) ainda NÃO está conectada nesta etapa:
   por isso o formulário não finge validar senha. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-loginbg'), { map: true, density: 18000, mx: .6, my: .3, mapScale: .62 });
  var err = document.getElementById('cn-err');
  document.getElementById('cn-login').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    if (!f.email.value.trim() || !f.senha.value) { err.textContent = 'Informe e-mail e senha.'; return; }
    err.textContent = 'O login ainda não está conectado nesta etapa. Use “Ver demonstração” para conhecer a interface.';
  });
  document.getElementById('cn-forgot').addEventListener('click', function (e) {
    e.preventDefault(); err.textContent = 'A recuperação de senha será ativada junto com o login individual.';
  });
})();
