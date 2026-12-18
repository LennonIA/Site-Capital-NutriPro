/* Aba Planejamento estratégico: capítulos do Plano Diretor (lista expansível) e abas. Textos sempre como texto. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  var root = document.getElementById('cn-pde-body');
  (window.CN_PDE || []).forEach(function (cap) {
    var ok = cap.itens.filter(function (i) { return i.s === 'aprovado'; }).length, p = Math.round(ok / cap.itens.length * 100);
    var head = el('div', 'cn-pde-head'); head.appendChild(el('b', null, cap.titulo));
    var bar = el('div', 'cn-pbar'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', p + '% concluído');
    var fill = el('i'); fill.style.width = p + '%'; bar.appendChild(fill); head.appendChild(bar); head.appendChild(el('b', 'cn-num', p + '%'));
    root.appendChild(head);
    var ul = el('ul', 'cn-pde-list');
    cap.itens.forEach(function (it) {
      var li = el('li'), d = el('details', 'cn-pde-det'), s = el('summary', 'cn-pde-item');
      s.appendChild(el('span', null, it.t)); s.appendChild(el('span', 'cn-tag ok', it.s));
      d.appendChild(s); d.appendChild(el('p', 'cn-pde-more', 'O texto deste item ainda não foi cadastrado na Central. Nada foi inventado aqui; a direção poderá inserir, revisar e aprovar o conteúdo na próxima etapa.'));
      li.appendChild(d); ul.appendChild(li);
    });
    root.appendChild(ul);
  });
  root.appendChild(el('div', 'cn-pde-more', 'Os próximos capítulos serão cadastrados pela direção. Esta aba acompanha o avanço de cada capítulo e item do plano.'));
  var tabs = [].slice.call(document.querySelectorAll('.cn-tab'));
  function show(t) { tabs.forEach(function (x) { var on = x === t; x.setAttribute('aria-selected', on); document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); });
    t.addEventListener('keydown', function (e) { var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { var x = tabs[(i + n + tabs.length) % tabs.length]; x.focus(); show(x); } });
  });
})();
