/* Clientes e contratos. Dados vêm de /api/central/clientes conforme o perfil. Todo texto entra como texto (nunca HTML). */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/clientes', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var msg = document.getElementById('cn-cl-msg'), state = { lista: [], nutris: [], edit: false, valores: false };
  var brl = function (n) { return n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); };
  var dt = function (s) { return s ? s.split('-').reverse().join('/') : '—'; };
  function tag(st) { return el('span', 'cn-tag ' + (st === 'ativo' ? 'ok' : st === 'a iniciar' ? 'info' : 'warn'), st); }
  var HOJE = new Date().toISOString().slice(0, 10);
  function sitContrato(c) {
    if (c.status === 'ex-cliente') return ['encerrado', 'warn'];
    if (!c.contrato || !c.contrato.vigenciaFim) return ['sem contrato cadastrado', 'bad'];
    var f = c.contrato.vigenciaFim;
    if (f < HOJE) return [/renova/i.test(c.contrato.renovacao) && /autom|igual|sucessiv|mesmo/i.test(c.contrato.renovacao) ? 'renovação automática (confirmar)' : 'vencido — confirmar renovação', 'bad'];
    var dias = Math.round((Date.parse(f) - Date.parse(HOJE)) / 86400000);
    return [dias <= 90 ? 'vence em ' + dias + ' dias' : 'vigente', dias <= 90 ? 'warn' : 'ok'];
  }
  function kpi(l, v, s, cls) { var k = el('div', 'cn-kpi ' + (cls || '')); k.appendChild(el('span', 'cn-lbl', l)); k.appendChild(el('span', 'cn-val', v)); if (s) k.appendChild(el('span', 'cn-sub', s)); return k; }

  function render() {
    var ativos = state.lista.filter(function (c) { return c.status === 'ativo'; });
    var kp = document.getElementById('cn-cl-kpis'); kp.textContent = '';
    kp.appendChild(kpi('Clientes ativos', String(ativos.length), '', 'is-hi'));
    kp.appendChild(kpi('A iniciar', String(state.lista.filter(function (c) { return c.status === 'a iniciar'; }).length)));
    kp.appendChild(kpi('Ex-clientes', String(state.lista.filter(function (c) { return c.status === 'ex-cliente'; }).length)));
    if (state.valores) { var mrr = ativos.reduce(function (s, c) { return s + ((c.contrato && c.contrato.valorMensal) || 0); }, 0); kp.appendChild(kpi('Receita mensal contratada', brl(mrr), 'soma dos contratos ativos', 'is-good')); }
    var tb = document.getElementById('cn-cl-body'); tb.textContent = '';
    if (!state.lista.length) { var r0 = el('tr'); var c0 = el('td', null, state.edit ? 'Nenhum cliente cadastrado. Use "Importar clientes e contratos".' : 'Nenhum cliente atribuído a você.'); c0.colSpan = 5; r0.appendChild(c0); tb.appendChild(r0); }
    state.lista.forEach(function (c) {
      var tr = el('tr'); tr.appendChild(el('td', null, c.nome)); var s = el('td'); s.appendChild(tag(c.status)); tr.appendChild(s);
      tr.appendChild(el('td', null, c.nutricionista)); tr.appendChild(el('td', null, c.cidade || '—'));
      var a = el('td'); if (state.edit) { var b = el('button', 'cn-btn', 'Editar'); b.type = 'button'; b.onclick = function () { editar(c); }; a.appendChild(b); } tr.appendChild(a); tb.appendChild(tr);
    });
    var ct = document.getElementById('cn-ct-body'); ct.textContent = '';
    document.getElementById('cn-ct-sub').textContent = state.valores ? '' : 'Valores ocultos para o seu perfil';
    state.lista.forEach(function (c) {
      var tr = el('tr'), k = c.contrato, sc = sitContrato(c);
      tr.appendChild(el('td', null, c.nome)); tr.appendChild(el('td', null, state.valores ? brl(k && k.valorMensal) : '—'));
      tr.appendChild(el('td', null, state.valores && k && k.diaPagamento ? 'todo dia ' + String(k.diaPagamento).padStart(2, '0') : '—'));
      tr.appendChild(el('td', null, k ? dt(k.vigenciaInicio) + ' a ' + dt(k.vigenciaFim) : '—'));
      var s = el('td'); s.appendChild(el('span', 'cn-tag ' + sc[1], sc[0])); tr.appendChild(s); ct.appendChild(tr);
    });
  }

  function campo(label, tipo, valor, ph) {
    var w = el('label', 'cn-field'); w.appendChild(el('span', null, label)); var i = el(tipo === 'textarea' ? 'textarea' : 'input'); if (tipo !== 'textarea') i.type = tipo;
    i.value = valor == null ? '' : valor; if (ph) i.placeholder = ph; w.appendChild(i); w._i = i; return w;
  }
  function editar(c) {
    var dlg = document.getElementById('cn-cl-dlg'), f = document.getElementById('cn-cl-form'); f.textContent = '';
    var k = c.contrato || {};
    var F = { nome: campo('Nome', 'text', c.nome), razao: campo('Razão social', 'text', c.razaoSocial), cnpj: campo('CNPJ', 'text', c.cnpj), cidade: campo('Cidade', 'text', c.cidade), obs: campo('Observações', 'textarea', c.observacoes),
      contratante: campo('Contratante (quem presta o serviço)', 'text', k.contratante), valor: campo('Mensalidade (R$)', 'number', k.valorMensal), dia: campo('Dia de pagamento', 'number', k.diaPagamento),
      vi: campo('Vigência — início', 'date', k.vigenciaInicio), vf: campo('Vigência — fim', 'date', k.vigenciaFim), ren: campo('Renovação', 'text', k.renovacao), vis: campo('Visitas', 'text', k.visitas),
      aviso: campo('Aviso prévio (dias)', 'number', k.avisoDias), multa: campo('Multa / rescisão', 'text', k.multa), foro: campo('Foro', 'text', k.foro) };
    f.appendChild(el('h3', null, 'Cliente'));
    ['nome', 'razao', 'cnpj', 'cidade'].forEach(function (x) { f.appendChild(F[x]); });
    var sw = el('label', 'cn-field'); sw.appendChild(el('span', null, 'Situação')); var ss = el('select'); ['ativo', 'a iniciar', 'ex-cliente'].forEach(function (x) { var o = el('option', null, x); o.value = x; ss.appendChild(o); }); ss.value = c.status; sw.appendChild(ss); f.appendChild(sw);
    var nw = el('label', 'cn-field'); nw.appendChild(el('span', null, 'Nutricionista responsável')); var ns = el('select'); var o0 = el('option', null, 'a definir'); o0.value = ''; ns.appendChild(o0);
    state.nutris.forEach(function (n) { var o = el('option', null, n.nome); o.value = n.id; ns.appendChild(o); }); ns.value = c.nutricionistaId || ''; nw.appendChild(ns); f.appendChild(nw);
    f.appendChild(F.obs);
    if (state.valores) { f.appendChild(el('h3', null, 'Contrato')); ['contratante', 'valor', 'dia', 'vi', 'vf', 'ren', 'vis', 'aviso', 'multa', 'foro'].forEach(function (x) { f.appendChild(F[x]); }); }
    var bar = el('div', 'cn-ubtns'); var ok = el('button', 'cn-btn primary', 'Salvar'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    ok.onclick = function () {
      var n = function (w) { return w._i.value === '' ? null : Number(w._i.value); }, v = function (w) { return w._i.value; };
      var body = { acao: 'salvar', id: c.id, nome: v(F.nome), razaoSocial: v(F.razao), cnpj: v(F.cnpj), cidade: v(F.cidade), status: ss.value, nutricionistaId: ns.value || null, observacoes: v(F.obs), inicio: c.inicio, fim: c.fim,
        contrato: { contratante: v(F.contratante), valorMensal: n(F.valor), diaPagamento: n(F.dia), vigenciaInicio: v(F.vi) || null, vigenciaFim: v(F.vf) || null, renovacao: v(F.ren), visitas: v(F.vis), avisoDias: n(F.aviso), multa: v(F.multa), foro: v(F.foro), observacoes: (c.contrato && c.contrato.observacoes) || '' } };
      if (!state.valores) delete body.contrato;
      ok.disabled = true;
      api('POST', body).then(function (j) { ok.disabled = false; if (!j.ok) { msg.textContent = j.error || 'Não foi possível salvar.'; return; } dlg.close(); msg.textContent = 'Salvo.'; load(); });
    };
    bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function load() {
    api('GET').then(function (j) {
      if (!j.ok) { msg.textContent = j.error || 'Sem permissão.'; return; }
      state.lista = j.clientes; state.nutris = j.nutricionistas; state.edit = j.podeEditar; state.valores = j.veValores;
      document.getElementById('cn-cl-tools').hidden = !j.podeEditar; render();
    }).catch(function () { msg.textContent = 'Sem conexão. Atualize a página.'; });
  }
  document.getElementById('cn-cl-file').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return; var rd = new FileReader();
    rd.onload = function () {
      var d; try { d = JSON.parse(rd.result); } catch (x) { msg.textContent = 'Arquivo inválido: não é um JSON.'; return; }
      var itens = Array.isArray(d) ? d : d && d.clientes; if (!Array.isArray(itens)) { msg.textContent = 'Arquivo inválido: faltam os clientes.'; return; }
      if (!confirm('Importar ' + itens.length + ' cliente(s)? Os dados desses clientes serão atualizados.')) return;
      api('POST', { acao: 'importar', clientes: itens }).then(function (j) { msg.textContent = j.ok ? 'Importado: ' + j.salvos + ' cliente(s).' : (j.error || 'Não foi possível importar.'); if (j.ok) load(); });
    };
    rd.readAsText(f); e.target.value = '';
  });
  var tabs = [].slice.call(document.querySelectorAll('.cn-tab'));
  function show(t) { tabs.forEach(function (x) { var on = x === t; x.setAttribute('aria-selected', on); document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { show(t); history.replaceState(null, '', '#' + t.id.slice(2)); });
    t.addEventListener('keydown', function (e) { var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { var x = tabs[(i + n + tabs.length) % tabs.length]; x.focus(); show(x); } });
  });
  var h0 = document.getElementById('t-' + location.hash.slice(1)); if (h0) show(h0);
  load();
})();
