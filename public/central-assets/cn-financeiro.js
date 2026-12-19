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
  var DATA = null;
  function render(j) {
    DATA = j;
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
    var por = {}; j.receitas.forEach(function (r) { if (!r.pago || r.competencia.slice(0, 4) !== anoRef) return; var p = por[r.cliente] || (por[r.cliente] = { t: 0, ms: {}, ult: '', uv: 0 }); p.t += r.valor; p.ms[r.competencia] = (p.ms[r.competencia] || 0) + r.valor; });
    Object.keys(por).forEach(function (n) { var p = por[n], ks2 = Object.keys(p.ms).sort(); p.ult = ks2[ks2.length - 1]; p.uv = p.ms[p.ult]; });
    var fb = document.getElementById('cn-fc-body'); fb.textContent = '';
    Object.keys(por).sort(function (a, b) { return por[b].t - por[a].t; }).forEach(function (n) {
      var p = por[n], nm = Object.keys(p.ms).length, tr = el('tr'); tr.appendChild(el('td', null, n)); tr.appendChild(el('td', null, brl(p.t))); tr.appendChild(el('td', null, String(nm))); tr.appendChild(el('td', null, brl(p.t / nm))); tr.appendChild(el('td', null, brl(p.uv)));
      var a = el('td'); if (j.podeEditar) { var b = el('button', 'cn-btn', 'Ajustar'); b.type = 'button'; b.title = 'Corrigir valores mês a mês ou aplicar reajuste'; b.onclick = function () { ajustar(n, anoRef); }; a.appendChild(b); } tr.appendChild(a); fb.appendChild(tr);
    });
    document.getElementById('cn-fi-tools').hidden = !j.podeEditar;
    lancamentos();
  }

  /* ---------- lançamentos manuais (Direção) ---------- */
  var mesSel = null;
  function lancamentos() {
    var j = DATA, sel = document.getElementById('cn-lc-mes');
    var set = {}; j.receitas.concat(j.despesas).forEach(function (x) { set[x.competencia] = 1; });
    var hoje = new Date().toISOString().slice(0, 7); set[hoje] = 1;
    var chaves = Object.keys(set).sort().reverse();
    if (!mesSel || !set[mesSel]) mesSel = chaves.indexOf(hoje) > -1 ? hoje : chaves[0];
    sel.textContent = ''; chaves.forEach(function (c) { var o = el('option', null, nomeMes(c)); o.value = c; sel.appendChild(o); }); sel.value = mesSel;
    document.getElementById('cn-lc-nova-r').hidden = !j.podeEditar; document.getElementById('cn-lc-nova-d').hidden = !j.podeEditar;
    function tabela(body, tot, itens, tipo) {
      body.textContent = ''; var soma = 0;
      if (!itens.length) { var r0 = el('tr'), c0 = el('td', null, 'Nenhum lançamento neste mês.'); c0.colSpan = 4; r0.appendChild(c0); body.appendChild(r0); }
      itens.forEach(function (x) {
        soma += x.valor; var tr = el('tr'); tr.appendChild(el('td', null, tipo === 'receita' ? x.cliente : (x.categoria || '—'))); var dc = el('td', null, x.descricao || '—'); if (tipo === 'receita' && x.pago === false) { dc.appendChild(document.createTextNode(' ')); dc.appendChild(el('span', 'cn-tag warn', 'a receber')); } tr.appendChild(dc); tr.appendChild(el('td', null, brl(x.valor)));
        var a = el('td'); if (j.podeEditar) { var e = el('button', 'cn-btn', 'Editar'); e.type = 'button'; e.onclick = function () { form(tipo, x); }; a.appendChild(e); } tr.appendChild(a); body.appendChild(tr);
      });
      tot.textContent = 'Total ' + brl(soma);
    }
    tabela(document.getElementById('cn-lc-rb'), document.getElementById('cn-lc-tr'), j.receitas.filter(function (x) { return x.competencia === mesSel; }), 'receita');
    tabela(document.getElementById('cn-lc-db'), document.getElementById('cn-lc-td'), j.despesas.filter(function (x) { return x.competencia === mesSel; }), 'despesa');
  }

  /* ---------- Ajustar cliente: corrigir o recebido mês a mês e aplicar reajuste (Direção) ---------- */
  function ajustar(cliente, ano) {
    var dlg = document.getElementById('cn-lc-dlg'), f = document.getElementById('cn-lc-form'); f.textContent = '';
    f.appendChild(el('h3', null, 'Ajustar ' + cliente + ' — ' + ano));
    f.appendChild(el('p', 'cn-sub', 'Corrija o valor de cada mês. Deixe em branco para excluir o lançamento do mês. Mês com mais de um lançamento só pode ser alterado na aba Lançamentos.'));
    var linhas = [], cid = null;
    for (var mm = 1; mm <= 12; mm++) {
      var comp = ano + '-' + String(mm).padStart(2, '0');
      var ex = DATA.receitas.filter(function (r) { return r.cliente === cliente && r.competencia === comp; });
      ex.forEach(function (r) { if (r.clienteId) cid = r.clienteId; });
      linhas.push({ comp: comp, ex: ex });
    }
    var grade = el('div', 'cn-aj-grade');
    linhas.forEach(function (l) {
      var multi = l.ex.length > 1, u = l.ex[0];
      var rot = el('span', 'cn-aj-mes', MES[Number(l.comp.slice(5)) - 1]);
      var i = el('input'); i.type = 'number'; i.step = '0.01'; i.min = '0'; i.setAttribute('aria-label', 'Valor de ' + nomeMes(l.comp));
      var soma = l.ex.reduce(function (s, r) { return s + r.valor; }, 0); i.value = l.ex.length ? String(soma) : ''; i.disabled = multi;
      var c = el('input'); c.type = 'checkbox'; c.checked = u ? u.pago !== false : true; c.disabled = multi; c.setAttribute('aria-label', 'Recebido em ' + nomeMes(l.comp));
      var cl = el('label', 'cn-aj-ck'); cl.appendChild(c); cl.appendChild(document.createTextNode(multi ? 'vários' : 'recebido'));
      l.i = i; l.c = c; l.multi = multi; l.v0 = i.value; l.p0 = c.checked;
      grade.appendChild(rot); grade.appendChild(i); grade.appendChild(cl);
    });
    f.appendChild(grade);
    var rj = el('div', 'cn-aj-rj'); rj.appendChild(el('b', null, 'Reajuste'));
    var mesRj = el('select'); linhas.forEach(function (l) { var o = el('option', null, MES[Number(l.comp.slice(5)) - 1]); o.value = l.comp; mesRj.appendChild(o); });
    var novo = el('input'); novo.type = 'number'; novo.step = '0.01'; novo.min = '0'; novo.placeholder = 'Novo valor mensal'; novo.setAttribute('aria-label', 'Novo valor mensal');
    var ap = el('button', 'cn-btn', 'Aplicar a partir do mês'); ap.type = 'button';
    ap.onclick = function () { if (novo.value === '') return; linhas.forEach(function (l) { if (l.comp >= mesRj.value && l.ex.length && !l.multi) l.i.value = novo.value; }); };
    var lbl = el('span', 'cn-sub', 'Altera só os meses que já têm lançamento, daquele mês em diante. Revise e clique em Salvar.');
    [mesRj, novo, ap, lbl].forEach(function (n) { rj.appendChild(n); }); f.appendChild(rj);
    var erro = el('p', 'cn-sub', ''); erro.setAttribute('role', 'alert'); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Salvar'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    ok.onclick = function () {
      var ops = [];
      linhas.forEach(function (l) {
        if (l.multi || (l.i.value === l.v0 && l.c.checked === l.p0)) return;
        var u = l.ex[0];
        if (l.i.value === '') { if (u) ops.push({ acao: 'excluir', tipo: 'receita', id: u.id }); return; }
        if (!(Number(l.i.value) >= 0)) { ops.push(null); return; }
        var b = { tipo: 'receita', competencia: l.comp, valor: l.i.value, cliente: cliente, clienteId: (u && u.clienteId) || cid || undefined, pago: l.c.checked, descricao: u ? u.descricao : '' };
        if (u) { b.acao = 'editar'; b.id = u.id; } else b.acao = 'lancar';
        ops.push(b);
      });
      if (ops.indexOf(null) > -1) { erro.textContent = 'Há um valor inválido.'; return; }
      if (!ops.length) { dlg.close(); return; }
      ok.disabled = true; erro.textContent = '';
      var seq = Promise.resolve(); ops.forEach(function (b) { seq = seq.then(function () { return api('POST', b).then(function (r) { if (!r.ok) throw new Error(r.error || 'Falha ao salvar.'); }); }); });
      seq.then(function () { dlg.close(); msg.textContent = 'Valores de ' + cliente + ' atualizados (' + ops.length + ' mês(es)).'; load(); })
        .catch(function (e) { ok.disabled = false; erro.textContent = e.message + ' Alguns meses podem já ter sido salvos; confira em Lançamentos.'; load(); });
    };
    bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function campo(label, tipo, valor) { var w = el('label', 'cn-field'); w.appendChild(el('span', null, label)); var i = el('input'); i.type = tipo; if (tipo === 'number') i.step = '0.01'; i.value = valor == null ? '' : valor; w.appendChild(i); w._i = i; return w; }
  function form(tipo, x) {
    var dlg = document.getElementById('cn-lc-dlg'), f = document.getElementById('cn-lc-form'); f.textContent = ''; var novo = !x; x = x || {};
    f.appendChild(el('h3', null, (novo ? 'Nova ' : 'Editar ') + tipo));
    var F = { mes: campo('Mês (AAAA-MM)', 'month', x.competencia || mesSel), valor: campo('Valor (R$)', 'number', x.valor), desc: campo('Descrição', 'text', x.descricao) };
    f.appendChild(F.mes);
    if (tipo === 'receita') { F.cli = campo('Cliente', 'text', x.cliente); f.appendChild(F.cli); F.pago = el('label', 'cn-field'); var pc = el('input'); pc.type = 'checkbox'; pc.checked = x.pago !== false; pc.style.width = 'auto'; F.pago.appendChild(el('span', null, 'Já recebido (pago)')); F.pago.appendChild(pc); F.pago._i = pc; } else { F.cat = campo('Categoria', 'text', x.categoria); f.appendChild(F.cat); }
    f.appendChild(F.valor); f.appendChild(F.desc); if (F.pago) f.appendChild(F.pago);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Salvar'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    function enviar(body) { ok.disabled = true; api('POST', body).then(function (r) { ok.disabled = false; if (!r.ok) { msg.textContent = r.error || 'Não foi possível salvar.'; return; } dlg.close(); msg.textContent = 'Salvo.'; mesSel = body.competencia || mesSel; load(); }).catch(function () { ok.disabled = false; msg.textContent = 'Sem conexão.'; }); }
    ok.onclick = function () {
      var b = { acao: novo ? 'lancar' : 'editar', tipo: tipo, id: x.id, competencia: F.mes._i.value, valor: F.valor._i.value, descricao: F.desc._i.value };
      if (tipo === 'receita') { b.cliente = F.cli._i.value; b.clienteId = x.clienteId || undefined; b.pago = F.pago._i.checked; } else b.categoria = F.cat._i.value;
      enviar(b);
    };
    bar.appendChild(ok); bar.appendChild(no);
    if (!novo) { var del = el('button', 'cn-btn', 'Excluir'); del.type = 'button'; del.onclick = function () { if (confirm('Excluir este lançamento? Isto não pode ser desfeito.')) { ok.disabled = true; api('POST', { acao: 'excluir', tipo: tipo, id: x.id }).then(function (r) { ok.disabled = false; if (!r.ok) { msg.textContent = r.error || 'Não foi possível excluir.'; return; } dlg.close(); msg.textContent = 'Excluído.'; load(); }); } }; bar.appendChild(del); }
    f.appendChild(bar); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  document.getElementById('cn-lc-mes').addEventListener('change', function (e) { mesSel = e.target.value; lancamentos(); });
  document.getElementById('cn-lc-nova-r').addEventListener('click', function () { form('receita'); });
  document.getElementById('cn-lc-nova-d').addEventListener('click', function () { form('despesa'); });
  function load() { api('GET').then(function (j) { if (!j.ok) { msg.textContent = j.error || 'Sem permissão.'; return; } render(j); }).catch(function () { msg.textContent = 'Sem conexão. Atualize a página.'; }); }
  document.getElementById('cn-fi-file').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return; var rd = new FileReader();
    rd.onload = function () {
      var d; try { d = JSON.parse(rd.result); } catch (x) { msg.textContent = 'Arquivo inválido: não é um JSON.'; return; }
      if (!d || (!Array.isArray(d.receitas) && !Array.isArray(d.despesas))) { msg.textContent = 'Arquivo inválido: faltam receitas ou despesas.'; return; }
      if (!confirm('Importar ' + (d.receitas || []).length + ' receita(s) e ' + (d.despesas || []).length + ' despesa(s)? Isto substitui o que veio de importação anterior. ATENÇÃO: se você já corrigiu algum valor à mão, importar de novo traz de volta o valor antigo ao lado do corrigido. Só reimporte se for necessário.')) return;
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
