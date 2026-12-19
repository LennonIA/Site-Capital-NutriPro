/* Aba Planejamento estratégico. O conteúdo do PDE vem do servidor (/api/central/pde), só para a Direção.
   Todo texto entra na página como texto (nunca como HTML). */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/pde', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var root = document.getElementById('cn-pde-body'), msg = document.getElementById('cn-pde-msg');
  var STATUS = ['aprovado', 'em revisão', 'rascunho', 'sem texto'];

  /* Formato simples do texto: parágrafos separados por linha em branco; "## " = subtítulo; "- " = item de lista. */
  function renderTexto(box, texto) {
    var list = null;
    texto.split('\n').forEach(function (ln) {
      if (/^- /.test(ln)) { if (!list) { list = el('ul', 'cn-pde-ul'); box.appendChild(list); } list.appendChild(el('li', null, ln.slice(2))); return; }
      list = null;
      if (/^## /.test(ln)) box.appendChild(el('h4', 'cn-pde-h', ln.slice(3)));
      else if (ln.trim()) box.appendChild(el('p', 'cn-pde-p', ln));
    });
  }
  function tagFor(st) { return st === 'aprovado' ? 'ok' : st === 'sem texto' ? 'bad' : 'warn'; }

  function item(it) {
    var li = el('li'), d = el('details', 'cn-pde-det'), s = el('summary', 'cn-pde-item');
    s.appendChild(el('span', null, it.titulo)); s.appendChild(el('span', 'cn-tag ' + tagFor(it.status), it.status));
    d.appendChild(s);
    var body = el('div', 'cn-pde-body'); d.appendChild(body);
    function view() {
      body.textContent = '';
      if (it.texto) renderTexto(body, it.texto); else body.appendChild(el('p', 'cn-pde-more', 'Este item ainda não tem texto na Central. Use "Importar arquivo do PDE" ou "Editar".'));
      var b = el('button', 'cn-btn', 'Editar'); b.type = 'button'; b.onclick = edit; body.appendChild(b);
      if (it.atualizadoEm) body.appendChild(el('small', 'cn-sub', ' Atualizado em ' + new Date(it.atualizadoEm).toLocaleString('pt-BR')));
    }
    function edit() {
      body.textContent = '';
      var ta = el('textarea', 'cn-pde-ta'); ta.value = it.texto; ta.rows = 14; ta.setAttribute('aria-label', 'Texto de ' + it.titulo);
      var sel = el('select', 'cn-pde-sel'); STATUS.forEach(function (x) { var o = el('option', null, x); o.value = x; sel.appendChild(o); }); sel.value = it.status === 'sem texto' ? 'rascunho' : it.status;
      var save = el('button', 'cn-btn primary', 'Salvar'); save.type = 'button';
      var cancel = el('button', 'cn-btn', 'Cancelar'); cancel.type = 'button'; cancel.onclick = view;
      var hint = el('small', 'cn-sub', 'Parágrafos separados por linha em branco · "## " cria subtítulo · "- " cria item de lista.');
      save.onclick = function () {
        save.disabled = true;
        api('POST', { acao: 'salvar', id: it.id, texto: ta.value, status: sel.value }).then(function (j) {
          if (!j.ok) { msg.textContent = j.error || 'Não foi possível salvar.'; save.disabled = false; return; }
          msg.textContent = 'Salvo.'; load();
        });
      };
      [hint, ta, sel, save, cancel].forEach(function (n) { body.appendChild(n); });
    }
    view(); li.appendChild(d); return li;
  }

  /* Matriz SWOT: lida do item c2-2 do PDE (seções "## Forças", "## Fraquezas", "## Oportunidades", "## Ameaças"). */
  function fillSwot(itens) {
    var it = itens.filter(function (i) { return i.id === 'c2-2'; })[0];
    if (!it || !it.texto) return;
    var sec = {}, cur = null;
    it.texto.split('\n').forEach(function (ln) {
      if (/^## /.test(ln)) { cur = ln.slice(3).trim().toLowerCase(); sec[cur] = []; }
      else if (cur && /^- /.test(ln)) sec[cur].push(ln.slice(2));
    });
    var map = { f: 'forças', w: 'fraquezas', o: 'oportunidades', t: 'ameaças' }, algum = false;
    Object.keys(map).forEach(function (k) {
      var box = document.querySelector('.cn-sw.' + k), l = sec[map[k]];
      if (!box || !l || !l.length) return;
      algum = true;
      var em = box.querySelector('em'); if (em) em.remove();
      var old = box.querySelector('ul'); if (old) old.remove();
      var ul = el('ul', 'cn-pde-ul'); l.forEach(function (x) { ul.appendChild(el('li', null, x)); }); box.appendChild(ul);
    });
    if (algum) document.getElementById('cn-swot-st').textContent = it.status === 'aprovado' ? 'Aprovada' : 'Em ' + it.status;
  }
  function load() {
    api('GET').then(function (j) {
      if (j.ok) fillSwot(j.itens);
      if (!j.ok) { root.textContent = j.error || 'Sem permissão.'; return; }
      root.textContent = '';
      Object.keys(j.caps).forEach(function (cap) {
        var its = j.itens.filter(function (i) { return String(i.cap) === cap; });
        var ok = its.filter(function (i) { return i.status === 'aprovado'; }).length, p = Math.round(ok / its.length * 100);
        var head = el('div', 'cn-pde-head'); head.appendChild(el('b', null, j.caps[cap]));
        var bar = el('div', 'cn-pbar'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', p + '% aprovado');
        var fill = el('i'); fill.style.width = p + '%'; bar.appendChild(fill); head.appendChild(bar); head.appendChild(el('b', 'cn-num', p + '%'));
        root.appendChild(head);
        var ul = el('ul', 'cn-pde-list'); its.forEach(function (i) { ul.appendChild(item(i)); }); root.appendChild(ul);
      });
      root.appendChild(el('div', 'cn-pde-more', 'Os próximos capítulos serão cadastrados pela direção. Esta aba acompanha o avanço de cada capítulo e item do plano.'));
    }).catch(function () { root.textContent = 'Sem conexão. Atualize a página.'; });
  }

  document.getElementById('cn-pde-file').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var data; try { data = JSON.parse(rd.result); } catch (x) { msg.textContent = 'Arquivo inválido: não é um JSON.'; return; }
      var itens = Array.isArray(data) ? data : data && data.itens;
      if (!Array.isArray(itens)) { msg.textContent = 'Arquivo inválido: faltam os itens.'; return; }
      if (!confirm('Importar ' + itens.length + ' item(ns)? O texto atual desses itens será substituído.')) return;
      api('POST', { acao: 'importar', itens: itens }).then(function (j) { msg.textContent = j.ok ? 'Importado: ' + j.salvos + ' item(ns).' : (j.error || 'Não foi possível importar.'); if (j.ok) load(); });
    };
    rd.readAsText(f); e.target.value = '';
  });

  var tabs = [].slice.call(document.querySelectorAll('.cn-tab'));
  function show(t) { tabs.forEach(function (x) { var on = x === t; x.setAttribute('aria-selected', on); document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); });
    t.addEventListener('keydown', function (e) { var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { var x = tabs[(i + n + tabs.length) % tabs.length]; x.focus(); show(x); } });
  });
  load();
})();
