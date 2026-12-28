/* Sessão da Central: preenche o usuário logado, mostra "Acessos" só para a Direção e trata o botão Sair. */
(function () {
  'use strict';
  function go() { location.href = '/central/login'; }
  /* Modo privacidade: borra os valores em R$ (para apresentar o sistema ou deixar a tela aberta). Lembrado só neste navegador. */
  (function () {
    var KEY = 'cn_priv', ON = false;
    try { ON = localStorage.getItem(KEY) === '1'; } catch (e) {}
    var OLHO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    var OLHO_X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.4 4.5-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
    var RE = /R\$\s?-?[\d.]+(?:,\d+)?/g, busy = false;
    function marcar(raiz) {
      if (busy) return; busy = true;
      try {
        var w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, null), nos = [], n;
        while ((n = w.nextNode())) { if (n.nodeValue.indexOf('R$') > -1 && !(n.parentNode.closest && n.parentNode.closest('.cn-money,script,style,textarea,option'))) nos.push(n); }
        nos.forEach(function (t) {
          var pai = t.parentNode;
          if (pai.closest && pai.closest('svg')) { pai.classList.add('cn-money'); return; }
          var txt = t.nodeValue, ult = 0, m, frag = document.createDocumentFragment(); RE.lastIndex = 0;
          while ((m = RE.exec(txt))) { if (m.index > ult) frag.appendChild(document.createTextNode(txt.slice(ult, m.index))); var sp = document.createElement('span'); sp.className = 'cn-money'; sp.textContent = m[0]; frag.appendChild(sp); ult = m.index + m[0].length; }
          if (ult === 0) return; if (ult < txt.length) frag.appendChild(document.createTextNode(txt.slice(ult))); pai.replaceChild(frag, t);
        });
      } finally { busy = false; }
    }
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'cn-iconbtn cn-privbtn';
    function aplicar() { document.body.classList.toggle('cn-priv', ON); btn.innerHTML = (ON ? OLHO_X : OLHO) + '<span>' + (ON ? 'Mostrar' : 'Ocultar valores') + '</span>'; btn.title = ON ? 'Valores ocultos — clique para mostrar' : 'Ocultar valores (apresentação)'; btn.setAttribute('aria-label', btn.title); btn.setAttribute('aria-pressed', ON ? 'true' : 'false'); }
    btn.addEventListener('click', function () { ON = !ON; try { localStorage.setItem(KEY, ON ? '1' : '0'); } catch (e) {} if (ON) marcar(document.body); aplicar(); });
    var u = document.querySelector('.cn-user'); if (u) u.insertBefore(btn, u.firstChild);
    aplicar(); marcar(document.body);
    var main = document.querySelector('.cn-main') || document.body, timer = null;
    new MutationObserver(function () { if (busy) return; clearTimeout(timer); timer = setTimeout(function () { marcar(main); }, 60); }).observe(main, { childList: true, subtree: true, characterData: true });
  })();

  fetch('/api/central/me', { credentials: 'same-origin' }).then(function (r) { if (r.status === 401) { go(); return null; } return r.json(); }).then(function (j) {
    if (!j || !j.ok) return;
    var p = j.perfil, $ = function (id) { return document.getElementById(id); };
    $('cn-uname').textContent = p.nome.split(' ')[0];
    $('cn-urole').textContent = p.cargo || p.papelNome;
    $('cn-uav').textContent = p.nome.charAt(0).toUpperCase();
    if (p.papel === 'direcao') $('cn-acessos').hidden = false;
    if (p.papel !== 'direcao' && p.papel !== 'financeiro') { var fi = document.querySelector('a[href="/central/financeiro"]'); if (fi) fi.hidden = true; }
    if (['direcao', 'coordenacao', 'comercial'].indexOf(p.papel) < 0) { var cm = document.getElementById('cn-nav-com'); if (cm) cm.hidden = true; }
    if (p.papel !== 'direcao') { var pl = document.querySelector('a[href="/central/planejamento"]'); if (pl) pl.hidden = true; }
  }).catch(function () {});
  document.getElementById('cn-logout').addEventListener('click', function () {
    fetch('/api/central/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: '{}' }).then(go, go);
  });
})();
