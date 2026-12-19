/* Botão "olho" nos campos de senha: mostra/oculta o que foi digitado. */
(function () {
  'use strict';
  var OLHO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var OLHO_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.4 4.5-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  [].forEach.call(document.querySelectorAll('input[type="password"]'), function (inp) {
    var w = document.createElement('span'); w.className = 'cn-eyewrap';
    inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    var b = document.createElement('button'); b.type = 'button'; b.className = 'cn-eyebtn'; b.innerHTML = OLHO;
    function estado(mostrar) { inp.type = mostrar ? 'text' : 'password'; b.innerHTML = mostrar ? OLHO_X : OLHO; b.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha'); b.setAttribute('aria-pressed', mostrar ? 'true' : 'false'); }
    estado(false);
    b.addEventListener('click', function () { estado(inp.type === 'password'); inp.focus(); });
    w.appendChild(b);
  });
})();
