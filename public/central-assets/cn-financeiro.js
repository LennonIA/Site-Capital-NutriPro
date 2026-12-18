/* Financeiro: entradas e saídas por mês, a partir de /api/central/financeiro (Direção e Financeiro). Texto sempre via textContent. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/financeiro', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var msg = document.getElementById('cn-fi-msg');
  var brl = function (n) { return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); };
  var MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var nomeMes = function (c) { return MES[Number(c.slice(5)) - 1] + '/' + c.slice(0, 4); };
  function kpi(l, v, s, cls) { var k = el('div', 'cn-kpi ' + (cls || '')); k.appendChild(el('span', 'cn-lbl', l)); k.appendChild(el('span', 'cn-val', v)); if (s) k.appendChild(el('span', 'cn-sub', s)); return k; }
  function render(j) {
    var ano = String(new Date().getFullYear());
    var meses = {}; function m(c) { return meses[c] || (meses[c] = { e: 0, s: 0 }); }
    j.receitas.forEach(function (r) { if (r.pago) m(r.competencia).e += r.valor; });
    j.despesas.forEach(function (d) { m(d.competencia).s += d.valor; });
    var chaves = Object.keys(meses).sort(), tb = document.getElementById('cn-fi-body'); tb.textContent = '';
    if (!chaves.length) { var r0 = el('tr'), c0 = el('td', null, 'Nenhum lançamento ainda. ' + (j.podeEditar ? 'Use "Importar lançamentos".' : '')); c0.colSpan = 4; r0.appendChild(c0); tb.appendChild(r0); }
    chaves.forEach(function (c) { var x = meses[c], tr = el('tr'); tr.appendChild(el('td', null, nomeMes(c))); tr.appendChild(el('td', null, brl(x.e))); tr.appendChild(el('td', null, x.s ? brl(x.s) : '—')); tr.appendChild(el('td', null, x.s ? brl(x.e - x.s) : '—')); tb.appendChild(tr); });
    var doAno = chaves.filter(function (c) { return c.slice(0, 4) === ano; });
    var anoRef = doAno.length ? ano : (chaves.length ? chaves[chaves.length - 1].slice(0, 4) : ano);
    var ks = chaves.filter(function (c) { return c.slice(0, 4) === anoRef; });
    var E = ks.reduce(function (s, c) { return s + meses[c].e; }, 0), S = ks.reduce(function (s, c) { return s + meses[c].s; }, 0);
    var kp = document.getElementById('cn-fi-kpis'); kp.textContent = '';
    kp.appendChild(kpi('Entradas ' + anoRef, brl(E), 'soma dos meses lançados', 'is-good'));
    kp.appendChild(kpi('Saídas ' + anoRef, brl(S), 'só despesas da empresa'));
    kp.appendChild(kpi('Sobra ' + anoRef, brl(E - S), 'entradas menos saídas', 'is-hi'));
    kp.appendChild(kpi('Média mensal de entradas', ks.length ? brl(E / ks.length) : '—', ks.length + ' mês(es)'));
    if (chaves.length) { var tot = el('tr'); [ 'TOTAL ' + anoRef, brl(E), brl(S), brl(E - S) ].forEach(function (t) { var td = el('td'); var b = el('b', null, t); td.appendChild(b); tot.appendChild(td); }); tb.appendChild(tot); }
    // por cliente
    document.getElementById('cn-fi-ano').textContent = anoRef;
    var por = {}; j.receitas.forEach(function (r) { if (!r.pago || r.competencia.slice(0, 4) !== anoRef) return; var p = por[r.cliente] || (por[r.cliente] = { t: 0, ms: {} }); p.t += r.valor; p.ms[r.competencia] = 1; });
    var fb = document.getElementById('cn-fc-body'); fb.textContent = '';
    Object.keys(por).sort(function (a, b) { return por[b].t - por[a].t; }).forEach(function (n) { var p = por[n], nm = Object.keys(p.ms).length, tr = el('tr'); tr.appendChild(el('td', null, n)); tr.appendChild(el('td', null, brl(p.t))); tr.appendChild(el('td', null, String(nm))); tr.appendChild(el('td', null, brl(p.t / nm))); fb.appendChild(tr); });
    document.getElementById('cn-fi-tools').hidden = !j.podeEditar;
  }
  function load() { api('GET').then(function (j) { if (!j.ok) { msg.textContent = j.error || 'Sem permissão.'; return; } render(j); }).catch(function () { msg.textContent = 'Sem conexão. Atualize a página.'; }); }
  document.getElementById('cn-fi-file').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return; var rd = new FileReader();
    rd.onload = function () {
      var d; try { d = JSON.parse(rd.result); } catch (x) { msg.textContent = 'Arquivo inválido: não é um JSON.'; return; }
      if (!d || (!Array.isArray(d.receitas) && !Array.isArray(d.despesas))) { msg.textContent = 'Arquivo inválido: faltam receitas ou despesas.'; return; }
      if (!confirm('Importar ' + (d.receitas || []).length + ' receita(s) e ' + (d.despesas || []).length + ' despesa(s)? Isto substitui o que veio de importação anterior.')) return;
      api('POST', { acao: 'importar', receitas: d.receitas || [], despesas: d.despesas || [] }).then(function (j) { msg.textContent = j.ok ? 'Importado: ' + j.receitas + ' receita(s) e ' + j.despesas + ' despesa(s).' : (j.error || 'Não foi possível importar.'); if (j.ok) load(); });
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
