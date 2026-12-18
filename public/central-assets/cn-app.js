/* Central de Gestão — painel executivo (ambiente de demonstração). Interações reais sobre os dados de CN_DEMO. */
(function () {
  'use strict';
  var D = window.CN_DEMO, $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  var pct = function (n) { return Math.round(n) + '%'; };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmtDate = function (iso) { var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; };
  var refISO = D.ref.getFullYear() + '-' + String(D.ref.getMonth() + 1).padStart(2, '0') + '-' + String(D.ref.getDate()).padStart(2, '0');
  var cliById = {}; function reindex() { cliById = {}; D.clientes.forEach(function (c) { cliById[c.id] = c; }); } reindex();
  var state = { periodo: 'mes', meta: 'alvo', sort: { k: 'nome', dir: 1 }, q: '', st: '', resolved: {} };
  var PERIODOS = { mes: 'Mês atual', tri: 'Trimestre', ano: 'Ano' };


  /* ---------- dados reais (Direção/Financeiro veem valores; os demais, só clientes) ---------- */
  var j0 = {};
  var MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  function buildReal(j) { j0 = j;
    var now = new Date(), y = now.getFullYear(), iso = now.toISOString().slice(0, 10);
    D.real = true; D.ref = now; D.nome = (j.nome || '').split(' ')[0]; D.veValores = j.veValores;
    D.fin = MESES.map(function (n, i) {
      var key = y + '-' + String(i + 1).padStart(2, '0'), m = (j.meses || []).filter(function (x) { return x.competencia === key; })[0] || { recebido: 0, saidas: 0 };
      return { m: i, nome: n, contratado: 0, faturado: m.recebido, recebido: m.recebido, saidas: m.saidas, areceber: m.areceber || 0 };
    });
    D.parcelas = []; D.capital = [];
    D.clientes = j.clientes.map(function (c) {
      var k = c.contrato, st = 'bad';
      if (c.status === 'a iniciar') st = 'info'; else if (k && k.vigenciaFim) st = k.vigenciaFim < iso ? 'warn' : 'ok';
      return { id: c.id, nome: c.nome, seg: c.cidade || '—', resp: c.resp, contrato: (k && k.valor) || 0, evo: null, status: st, visita: null, situacao: c.status, inicio: c.inicio, vigFim: k ? k.vigenciaFim : null, renov: k ? k.renovacao : '' };
    });
    var al = [], dias = function (d) { return Math.round((Date.parse(d) - Date.parse(iso)) / 86400000); };
    D.clientes.forEach(function (c) {
      if (c.situacao === 'a iniciar') al.push({ id: 'i' + c.id, p: 3, t: 'Cliente começa em ' + (c.inicio ? fmtDate(c.inicio) : 'breve'), cli: c.id, d: c.nome + ' ainda não iniciou. Confirme contrato e nutricionista antes da data.', tag: 'Clientes' });
      if (c.situacao === 'ativo' && !c.vigFim) al.push({ id: 'c' + c.id, p: 2, t: 'Contrato não cadastrado', cli: c.id, d: c.nome + ' está ativo, mas ainda não tem contrato cadastrado. Envie o contrato para registrarmos.', tag: 'Contratos' });
      else if (c.vigFim && c.vigFim < iso) al.push({ id: 'v' + c.id, p: 2, t: /autom/i.test(c.renov) ? 'Renovação automática: confirmar' : 'Vigência do contrato venceu', cli: c.id, d: c.nome + ': vigência terminou em ' + fmtDate(c.vigFim) + '. ' + (c.renov ? 'Condição de renovação: ' + c.renov + '.' : '') + ' Confirme se foi renovado.', tag: 'Contratos' });
      else if (c.vigFim && dias(c.vigFim) <= 90) al.push({ id: 'e' + c.id, p: 2, t: 'Contrato vence em ' + dias(c.vigFim) + ' dias', cli: c.id, d: c.nome + ': vigência até ' + fmtDate(c.vigFim) + '. Renovação não é receita garantida.', tag: 'Contratos' });
      if (c.situacao !== 'a iniciar' && c.resp === 'a definir') al.push({ id: 'n' + c.id, p: 3, t: 'Sem nutricionista definida', cli: c.id, d: c.nome + ' ainda não tem nutricionista responsável.', tag: 'Equipe' });
    });
    D.alertas = al; reindex();
    var b = document.querySelector('.cn-demo'); if (b) b.hidden = true;
    var lg = document.querySelector('.cn-legend'); if (lg) lg.innerHTML = '<span><i style="background:#20B486"></i>Recebido</span><span><i style="background:#2086D8"></i>Saídas</span>';
    var nt = document.querySelector('#cn-fin .cn-note'); if (nt) nt.textContent = 'Valores lançados são tratados como pagos. Saídas incluem só despesas da empresa lançadas no Financeiro.';
    if (!j0.veValores) { var f = document.getElementById('cn-fin'); if (f) f.hidden = true; }
  }
  function loadReal(done) {
    fetch('/api/central/painel', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && j.ok) buildReal(j); done(); }).catch(function () { done(); });
  }

  /* ---------- cálculos ---------- */
  function range() { var m = D.ref.getMonth(); return state.periodo === 'mes' ? [m, m] : state.periodo === 'tri' ? [m - (m % 3), m - (m % 3) + 2] : [0, 11]; }
  function sumFin(k, r) { return D.fin.filter(function (f) { return f.m >= r[0] && f.m <= r[1]; }).reduce(function (s, f) { return s + f[k]; }, 0); }
  function endOfPeriod(r) { return new Date(D.ref.getFullYear(), r[1] + 1, 0).toISOString().slice(0, 10); }
  function openParcelas() { return D.parcelas.filter(function (p) { return !p.pago; }); }
  function overdue() { return openParcelas().filter(function (p) { return p.venc < refISO; }); }
  function receivable(r) { var e = endOfPeriod(r); return openParcelas().filter(function (p) { return p.venc >= refISO && p.venc <= e; }); }
  function ytd() { return D.fin.reduce(function (s, f) { return s + f.recebido; }, 0); }
  function elapsedMonths() { var m = D.ref.getMonth(); return m + D.ref.getDate() / new Date(D.ref.getFullYear(), m + 1, 0).getDate(); }
  function goalInfo() {
    var meta = D.metas[state.meta], got = ytd(), el = elapsedMonths(), proj = got / el * 12, left = Math.max(0, meta - got), mLeft = Math.max(1, 12 - D.ref.getMonth());
    return { meta: meta, got: got, pct: got / meta * 100, left: left, proj: proj, needM: left / mLeft, contratosEst: Math.ceil(left / 2000) };
  }
  function capitalTotals() { return D.capital.reduce(function (a, c) { a.c += c.comprovada; a.e += c.estimada; return a; }, { c: 0, e: 0 }); }

  /* ---------- ícones e util ---------- */
  var IC = {
    home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>', money: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9a2.5 2.5 0 0 0-2.5-1.5c-1.4 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2A2.7 2.7 0 0 1 9.5 15M12 6v1.5M12 16.5V18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.5a3.3 3.3 0 0 1 0 6.3M18 14.8c2 .6 3.3 2.3 3.5 5.2"/>',
    doc: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>', task: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 9l2 2 4-4M8 16h8"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>', bag: '<path d="M6 8h12l-1 12H7zM9 8V6a3 3 0 0 1 6 0v2"/>', book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5zM6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5"/>', alert: '<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>', bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>', menu: '<path d="M3 6h18M3 12h18M3 18h18"/>', motion: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  var svg = function (n, cls) { return '<svg class="' + (cls || 'cn-ico') + '" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + '</svg>'; };
  var motionOn = function () { return !(window.CnBg && CnBg.motionOff()); };
  function toast(msg) { var t = $('#cn-toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('is-on'); }, 2200); }
  function countTo(el, to, fmt) {
    if (!motionOn()) { el.textContent = fmt(to); return; }
    var t0 = performance.now(), from = Number(el.dataset.v || 0); el.dataset.v = to;
    (function step(t) { var k = Math.min(1, (t - t0) / 650), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); })(t0);
  }

  /* ---------- gaveta ---------- */
  var drawerOpener = null;
  function openDrawer(title, sub, html, fromSearch) {
    $('#cn-dtitle').textContent = title; $('#cn-dsub').textContent = sub || ''; $('#cn-dbody').innerHTML = html;
    $('#cn-drawer').classList.add('is-on'); $('#cn-scrim').classList.add('is-on'); $('#cn-drawer').setAttribute('aria-hidden', 'false');
    if (!fromSearch) { drawerOpener = document.activeElement; $('#cn-dclose').focus(); }
  }
  function closeDrawer() { $('#cn-drawer').classList.remove('is-on'); $('#cn-scrim').classList.remove('is-on'); $('#cn-drawer').setAttribute('aria-hidden', 'true'); if (drawerOpener && drawerOpener.focus) drawerOpener.focus(); drawerOpener = null; }
  var row = function (a, b, tag) { return '<div class="cn-row"><div>' + a + '</div><div style="text-align:right">' + b + (tag || '') + '</div></div>'; };
  var tag = function (t, k) { return ' <span class="cn-tag ' + k + '">' + esc(t) + '</span>'; };

  function parcelaRows(list) {
    if (!list.length) return '<div class="cn-empty">Nenhum item neste filtro.</div>';
    return list.slice().sort(function (a, b) { return a.venc < b.venc ? -1 : 1; }).map(function (p) {
      var late = p.venc < refISO && !p.pago;
      return row('<b>' + esc(cliById[p.cli].nome) + '</b><small>' + esc(p.contrato) + ' · vence ' + fmtDate(p.venc) + '</small>', '<b class="cn-num">' + brl.format(p.valor) + '</b>', p.pago ? tag('pago', 'ok') : late ? tag('vencida', 'bad') : tag('a vencer', 'info'));
    }).join('');
  }
  function drawerKpi(k) {
    var r = range(), G = goalInfo(), C = capitalTotals();
    if (D.real && (k === 'recebido' || k === 'saidas' || k === 'sobra')) return openDrawer(k === 'recebido' ? 'Receita recebida' : k === 'saidas' ? 'Saídas da empresa' : 'Sobra', PERIODOS[state.periodo], D.fin.filter(function (f) { return f.m >= r[0] && f.m <= r[1]; }).map(function (f) { return row('<b>' + f.nome + '</b><small>Recebido ' + brl.format(f.recebido) + ' · Saídas ' + brl.format(f.saidas) + '</small>', '<b class="cn-num">' + brl.format(k === 'saidas' ? f.saidas : k === 'sobra' ? f.recebido - f.saidas : f.recebido) + '</b>'); }).join('') + '<p class="cn-note">Todo valor lançado é tratado como pago. Para corrigir um valor, use Financeiro.</p>');
    if (D.real && k === 'contratada') return openDrawer('Receita mensal contratada', 'Contratos ativos cadastrados', D.clientes.filter(function (c) { return c.situacao === 'ativo'; }).map(function (c) { return row('<b>' + esc(c.nome) + '</b>', '<b class="cn-num">' + (c.contrato ? brl.format(c.contrato) : '—') + '</b>'); }).join('') + '<p class="cn-note">Só entram contratos já cadastrados. Clientes sem contrato cadastrado aparecem como “—”.</p>');
    if (k === 'recebido') return openDrawer('Receita recebida', PERIODOS[state.periodo], D.fin.filter(function (f) { return f.m >= r[0] && f.m <= r[1]; }).map(function (f) { return row('<b>' + f.nome + '</b><small>Contratado ' + brl.format(f.contratado) + ' · Faturado ' + brl.format(f.faturado) + '</small>', '<b class="cn-num">' + brl.format(f.recebido) + '</b>'); }).join('') + '<p class="cn-note">Recebido, faturado e contratado são coisas diferentes. Recebido não é lucro.</p>');
    if (k === 'receber') return openDrawer('A receber', 'Até ' + fmtDate(endOfPeriod(r)), parcelaRows(receivable(r)));
    if (k === 'vencido') return openDrawer('Valores vencidos', 'Acumulado até ' + fmtDate(refISO), parcelaRows(overdue()));
    if (k === 'meta') return openDrawer('Metas do ano', 'Recebido no ano: ' + brl.format(G.got), Object.keys(D.metas).map(function (n) { return row('<b>Meta ' + n + '</b><small>' + pct(G.got / D.metas[n] * 100) + ' alcançado</small>', '<b class="cn-num">' + brl.format(D.metas[n]) + '</b>'); }).join('') + '<p class="cn-note">São três patamares de desempenho anual, não metas de anos consecutivos. A projeção é linear e não garante receita.</p>');
    if (k === 'capital') return openDrawer('Capital Recuperado', 'Dinheiro devolvido aos clientes', D.capital.map(function (c) { return row('<b>' + esc(cliById[c.cli].nome) + '</b><small>' + esc(c.desc) + '</small>', '<b class="cn-num">' + brl.format(c.comprovada) + '</b>', c.estimada ? '<small>+ ' + brl.format(c.estimada) + ' estimada</small>' : ''); }).join('') + '<p class="cn-note">Comprovado: ' + brl.format(C.c) + ' · Estimado (ainda sem evidência): ' + brl.format(C.e) + '. Os dois não são somados.</p>');
    if (k === 'clientes') return openDrawer('Clientes', D.clientes.length + (D.real ? ' (ativos e a iniciar)' : ' na demonstração'), D.clientes.map(function (c) { return row('<b>' + esc(c.nome) + '</b><small>' + esc(c.seg) + ' · ' + esc(c.resp) + '</small>', '<b class="cn-num">' + brl.format(c.contrato) + '/mês</b>'); }).join(''));
  }
  function drawerClient(id) {
    var c = cliById[id];
    if (D.real) return openDrawer(c.nome, c.seg + ' · nutricionista: ' + c.resp, row('<b>Situação</b>', c.situacao) + (D.veValores ? row('<b>Mensalidade</b>', '<b class="cn-num">' + (c.contrato ? brl.format(c.contrato) : '—') + '</b>') : '') + row('<b>Vigência até</b>', c.vigFim ? fmtDate(c.vigFim) : '—') + '<a class="cn-btn" href="/central/clientes">Abrir em Clientes</a>');
    var ps = D.parcelas.filter(function (p) { return p.cli === id; }), cap = D.capital.filter(function (x) { return x.cli === id; });
    openDrawer(c.nome, c.seg + ' · responsável: ' + c.resp,
      row('<b>Contrato</b><small>valor mensal</small>', '<b class="cn-num">' + brl.format(c.contrato) + '</b>') + row('<b>Evolução</b><small>meta do trimestre: 60%</small>', '<b>' + c.evo + '%</b>') + row('<b>Última visita</b>', fmtDate(c.visita)) +
      '<h4 style="margin:6px 0 0">Parcelas</h4>' + parcelaRows(ps) + (cap.length ? '<h4 style="margin:6px 0 0">Capital Recuperado</h4>' + cap.map(function (x) { return row(esc(x.desc), '<b class="cn-num">' + brl.format(x.comprovada || x.estimada) + '</b>', x.comprovada ? tag('comprovada', 'ok') : tag('estimada', 'warn')); }).join('') : ''));
  }
  function drawerMonth(m) {
    var f = D.fin[m]; if (D.real) return openDrawer(f.nome + ' / ' + D.ref.getFullYear(), 'Detalhe do mês', row('Recebido', '<b class="cn-num">' + brl.format(f.recebido) + '</b>') + row('Saídas', '<b class="cn-num">' + brl.format(f.saidas) + '</b>') + row('Sobra', '<b class="cn-num">' + brl.format(f.recebido - f.saidas) + '</b>'));
    openDrawer(f.nome + ' / ' + D.ref.getFullYear(), 'Detalhe do mês', row('Contratado', '<b class="cn-num">' + brl.format(f.contratado) + '</b>') + row('Faturado', '<b class="cn-num">' + brl.format(f.faturado) + '</b>') + row('Recebido', '<b class="cn-num">' + brl.format(f.recebido) + '</b>') + row('Diferença faturado − recebido', '<b class="cn-num">' + brl.format(f.faturado - f.recebido) + '</b>'));
  }
  function drawerAlert(id) {
    var a = D.alertas.filter(function (x) { return x.id === id; })[0], done = state.resolved[id];
    openDrawer(a.t, a.tag + ' · prioridade ' + a.p, '<p>' + esc(a.d) + '</p>' + (a.cli ? '<button class="cn-btn" data-open-client="' + a.cli + '">Abrir cliente</button>' : '') + '<button class="cn-btn primary" data-resolve="' + id + '">' + (done ? 'Reabrir' : 'Marcar como resolvido') + '</button>' + (D.real ? '<p class="cn-note">A marcação vale só nesta tela. O alerta some de vez quando o dado for corrigido.</p>' : '<p class="cn-note">Demonstração: a resolução vale só nesta tela e não é gravada.</p>'));
  }

  /* ---------- render ---------- */
  function renderHero() {
    var h = new Date().getHours(), g = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite', r = range(), G = goalInfo(), open = D.alertas.filter(function (a) { return !state.resolved[a.id]; });
    $('#cn-greet').textContent = g + (D.real ? (D.nome ? ', ' + D.nome : '') : ', Lennon');
    if (D.real && !D.veValores) { $('#cn-sum').innerHTML = 'Você acompanha <b>' + D.clientes.length + ' cliente(s)</b>. Há <b>' + open.length + ' ponto(s)</b> de atenção.'; }
    else $('#cn-sum').innerHTML = 'Em <b>' + PERIODOS[state.periodo].toLowerCase() + '</b> foram recebidos <b>' + brl.format(sumFin('recebido', r)) + '</b>. No ano, <b>' + pct(G.pct) + '</b> da meta ' + state.meta + ' (' + brl.format(G.meta) + '). Há <b>' + open.length + ' decisão(ões)</b> aguardando você.';
    $('#cn-date').textContent = 'Referência: ' + D.ref.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
    $$('[data-periodo]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.periodo === state.periodo)); });
  }
  function realItems(r, G) {
    var rec = sumFin('recebido', r), sai = sumFin('saidas', r), arc = sumFin('areceber', r), ativos = D.clientes.filter(function (c) { return c.situacao === 'ativo'; }), mrr = ativos.reduce(function (s, c) { return s + c.contrato; }, 0);
    var it = [];
    if (D.veValores) {
      it.push({ k: 'recebido', l: 'Receita recebida', v: rec, f: brl.format, s: PERIODOS[state.periodo], c: 'is-good' });
      if (arc) it.push({ k: 'recebido', l: 'A receber', v: arc, f: brl.format, s: 'lançado e ainda não recebido', c: 'is-warn' });
      it.push({ k: 'saidas', l: 'Saídas da empresa', v: sai, f: brl.format, s: sai ? 'despesas lançadas' : 'nenhuma lançada no período', c: '' });
      it.push({ k: 'sobra', l: 'Sobra', v: rec - sai, f: brl.format, s: 'recebido menos saídas', c: rec - sai >= 0 ? 'is-hi' : 'is-bad' });
      it.push({ k: 'meta', l: 'Meta anual (' + state.meta + ')', v: G.pct, f: pct, s: brl.format(G.got) + ' de ' + brl.format(G.meta), c: G.pct >= 100 ? 'is-good' : 'is-warn' });
      it.push({ k: 'contratada', l: 'Receita mensal contratada', v: mrr, f: brl.format, s: 'soma dos contratos cadastrados', c: 'is-hi' });
    }
    it.push({ k: 'clientes', l: 'Clientes ativos', v: ativos.length, f: String, s: D.clientes.length - ativos.length ? (D.clientes.length - ativos.length) + ' a iniciar' : '', c: '' });
    return it;
  }
  function renderKpis() {
    var r = range(), G = goalInfo(), C = capitalTotals(), od = overdue(), rc = receivable(r);
    var items = D.real ? realItems(r, G) : [
      { k: 'recebido', l: 'Receita recebida', v: sumFin('recebido', r), f: brl.format, s: 'Faturado ' + brl.format(sumFin('faturado', r)), c: 'is-good' },
      { k: 'receber', l: 'A receber', v: rc.reduce(function (s, p) { return s + p.valor; }, 0), f: brl.format, s: rc.length + ' parcela(s) até ' + fmtDate(endOfPeriod(r)).slice(0, 5), c: 'is-hi' },
      { k: 'vencido', l: 'Vencido', v: od.reduce(function (s, p) { return s + p.valor; }, 0), f: brl.format, s: od.length + ' parcela(s) em atraso', c: od.length ? 'is-bad' : 'is-good' },
      { k: 'meta', l: 'Meta anual (' + state.meta + ')', v: G.pct, f: pct, s: brl.format(G.got) + ' de ' + brl.format(G.meta), c: G.pct >= 100 ? 'is-good' : 'is-warn' },
      { k: 'capital', l: 'Capital Recuperado', v: C.c, f: brl.format, s: '+ ' + brl.format(C.e) + ' estimado (separado)', c: 'is-hi' },
      { k: 'clientes', l: 'Clientes ativos', v: D.clientes.length, f: String, s: 'Ticket médio ' + brl.format(D.clientes.reduce(function (s, c) { return s + c.contrato; }, 0) / D.clientes.length), c: '' }
    ];
    $('#cn-kpis').innerHTML = items.map(function (i) { return '<button class="cn-card cn-kpi ' + i.c + '" data-kpi="' + i.k + '"><span class="cn-lbl">' + i.l + '</span><span class="cn-val cn-num" data-to="' + i.v + '">…</span><span class="cn-sub">' + i.s + '</span></button>'; }).join('');
    $$('#cn-kpis .cn-val').forEach(function (el, i) { countTo(el, items[i].v, items[i].f); });
  }
  function renderChart() {
    var W = 640, H = 260, L = 46, B = 26, T = 14, n = 12, gw = (W - L - 10) / n, maxV = D.real ? Math.max(8000, Math.ceil(Math.max.apply(null, D.fin.map(function (f) { return Math.max(f.recebido, f.saidas); })) * 1.1 / 4000) * 4000) : 32000, y = function (v) { return T + (H - T - B) * (1 - v / maxV); };
    var out = '<svg class="cn-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Contratado, faturado e recebido por mês, com a linha acumulada da meta">';
    [0, 1, 2, 3, 4].map(function (q) { return maxV / 4 * q; }).forEach(function (v) { out += '<line x1="' + L + '" x2="' + (W - 6) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#25495E" stroke-opacity=".55"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (v / 1000) + 'k</text>'; });
    D.fin.forEach(function (f, i) {
      var x0 = L + i * gw + gw * .14, bw = gw * .24, dim = i > D.ref.getMonth() ? .35 : 1;
      (D.real ? [['recebido', '#20B486'], ['saidas', '#2086D8']] : [['contratado', '#2086D8'], ['faturado', '#19C5AA'], ['recebido', '#20B486']]).forEach(function (s, j) { var v = f[s[0]]; out += '<rect class="cn-bar" data-month="' + i + '" x="' + (x0 + j * bw) + '" y="' + y(v) + '" width="' + (bw - 2) + '" height="' + (y(0) - y(v)) + '" rx="3" fill="' + s[1] + '" opacity="' + dim + '"><title>' + f.nome + ' · ' + s[0] + ': ' + brl.format(v) + '</title></rect>'; });
      out += '<text x="' + (L + i * gw + gw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + f.nome + '</text>';
    });
    out += '</svg>'; $('#cn-chart').innerHTML = out;
  }
  function renderGoal() {
    var G = goalInfo(), R = 58, C = 2 * Math.PI * R, p = Math.min(100, G.pct);
    $('#cn-goal').innerHTML = '<svg class="cn-ring" viewBox="0 0 150 150" role="img" aria-label="' + pct(G.pct) + ' da meta"><defs><linearGradient id="cnG" x1="0" x2="1"><stop offset="0" stop-color="#2086D8"/><stop offset="1" stop-color="#19C5AA"/></linearGradient></defs><circle cx="75" cy="75" r="' + R + '" fill="none" stroke="#123B55" stroke-width="13"/><circle cx="75" cy="75" r="' + R + '" fill="none" stroke="url(#cnG)" stroke-width="13" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - p / 100)) + '" transform="rotate(-90 75 75)" style="transition:stroke-dashoffset .8s ease"/><text x="75" y="80" text-anchor="middle" style="font-size:26px;font-weight:800;fill:#F2F7FA">' + pct(G.pct) + '</text></svg>' +
      '<dl><div><dt>Realizado no ano</dt><dd class="cn-num">' + brl.format(G.got) + '</dd></div><div><dt>Falta para a meta</dt><dd class="cn-num">' + brl.format(G.left) + '</dd></div><div><dt>Necessário por mês restante</dt><dd class="cn-num">' + brl.format(G.needM) + '</dd></div><div><dt>Projeção linear de fechamento</dt><dd class="cn-num">' + brl.format(G.proj) + '</dd></div><div><dt>Novos contratos de R$ 2.000/mês necessários agora</dt><dd class="cn-num">≈ ' + G.contratosEst + '</dd></div></dl>';
  }
  function renderAlerts() {
    var ls = D.alertas.slice().sort(function (a, b) { return a.p - b.p; });
    $('#cn-alerts').innerHTML = ls.map(function (a) { return '<li><button class="cn-alert p' + a.p + (state.resolved[a.id] ? ' done' : '') + '" data-alert="' + a.id + '"><div><b>' + esc(a.t) + '</b><span>' + esc(a.tag) + (a.cli ? ' · ' + esc(cliById[a.cli].nome) : '') + (state.resolved[a.id] ? ' · resolvido' : '') + '</span></div></button></li>'; }).join('');
    var open = D.alertas.filter(function (a) { return !state.resolved[a.id]; }).length;
    $$('[data-badge]').forEach(function (b) { b.textContent = open; b.hidden = !open; });
  }
  function renderClients() {
    var q = state.q.toLowerCase(), s = state.sort, list = D.clientes.filter(function (c) { return (!q || (c.nome + c.seg + c.resp).toLowerCase().indexOf(q) > -1) && (!state.st || c.status === state.st); });
    list.sort(function (a, b) { var x = a[s.k], y = b[s.k]; return (x > y ? 1 : x < y ? -1 : 0) * s.dir; });
    var lab = D.real ? { ok: ['contrato vigente', 'ok'], warn: ['confirmar contrato', 'warn'], bad: ['sem contrato', 'bad'], info: ['a iniciar', 'info'] } : { ok: ['em dia', 'ok'], warn: ['atenção', 'warn'], bad: ['crítico', 'bad'] };
    $('#cn-ctable').innerHTML = list.length ? list.map(function (c) { return '<tr data-id="' + c.id + '"><td><b>' + esc(c.nome) + '</b></td><td>' + esc(c.seg) + '</td><td class="cn-hide-m">' + esc(c.resp) + '</td><td class="cn-num">' + (D.real && !c.contrato ? '—' : brl.format(c.contrato)) + '</td><td>' + (c.evo == null ? '—' : '<span class="cn-meter"><i style="width:' + c.evo + '%"></i></span>' + c.evo + '%') + '</td><td><span class="cn-tag ' + lab[c.status][1] + '">' + lab[c.status][0] + '</span></td></tr>'; }).join('') : '<tr><td colspan="6"><div class="cn-empty">Nenhum cliente encontrado.</div></td></tr>';
    $$('#cn-cthead button').forEach(function (b) { var on = b.dataset.sort === s.k; b.setAttribute('aria-label', 'Ordenar por ' + b.textContent); b.textContent = b.dataset.label + (on ? (s.dir > 0 ? ' ▲' : ' ▼') : ''); });
  }
  function renderAll() { renderHero(); renderKpis(); renderChart(); renderGoal(); renderAlerts(); renderClients(); }

  /* ---------- busca global ---------- */
  function globalSearch(q) {
    q = q.trim().toLowerCase(); if (q.length < 2) return;
    var cs = D.clientes.filter(function (c) { return (c.nome + c.seg + c.resp).toLowerCase().indexOf(q) > -1; }), as = D.alertas.filter(function (a) { return (a.t + a.d + a.tag).toLowerCase().indexOf(q) > -1; }), ps = D.parcelas.filter(function (p) { return p.contrato.toLowerCase().indexOf(q) > -1; });
    var h = '';
    if (cs.length) h += '<h4 style="margin:0">Clientes</h4>' + cs.map(function (c) { return '<button class="cn-row" style="width:100%;text-align:left" data-open-client="' + c.id + '"><div><b>' + esc(c.nome) + '</b><small>' + esc(c.seg) + '</small></div></button>'; }).join('');
    if (as.length) h += '<h4 style="margin:8px 0 0">Alertas</h4>' + as.map(function (a) { return '<button class="cn-row" style="width:100%;text-align:left" data-alert="' + a.id + '"><div><b>' + esc(a.t) + '</b></div></button>'; }).join('');
    if (ps.length) h += '<h4 style="margin:8px 0 0">Contratos</h4>' + parcelaRows(ps);
    openDrawer('Resultados para “' + q + '”', cs.length + as.length + ps.length + ' item(ns)', h || '<div class="cn-empty">Nada encontrado.</div>', true);
  }

  /* ---------- eventos ---------- */
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-kpi],[data-periodo],[data-month],[data-alert],[data-open-client],[data-resolve],[data-meta],[data-sort],#cn-dclose,#cn-scrim,#cn-collapse,#cn-motion,[data-goto],[data-more],tr[data-id]');
      if (!t) return;
      if (t.dataset.kpi) return drawerKpi(t.dataset.kpi);
      if (t.dataset.periodo) { state.periodo = t.dataset.periodo; return renderAll(); }
      if (t.dataset.month != null && t.dataset.month !== '') return drawerMonth(+t.dataset.month);
      if (t.dataset.alert) return drawerAlert(t.dataset.alert);
      if (t.dataset.openClient) return drawerClient(t.dataset.openClient);
      if (t.dataset.resolve) { var id = t.dataset.resolve; state.resolved[id] = !state.resolved[id]; renderAll(); drawerAlert(id); return toast(state.resolved[id] ? 'Marcado como resolvido' + (D.real ? '' : ' (demonstração)') : 'Reaberto'); }
      if (t.dataset.meta) { state.meta = t.dataset.meta; $$('[data-meta]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); }); return renderAll(); }
      if (t.dataset.sort) { state.sort = { k: t.dataset.sort, dir: state.sort.k === t.dataset.sort ? -state.sort.dir : 1 }; return renderClients(); }
      if (t.id === 'cn-dclose' || t.id === 'cn-scrim') return closeDrawer();
      if (t.id === 'cn-collapse') { var app = $('#cn-app'); app.classList.toggle('is-collapsed'); try { localStorage.setItem('cn-collapsed', app.classList.contains('is-collapsed') ? '1' : '0'); } catch (x) { /* ok */ } return; }
      if (t.id === 'cn-motion') { var off = motionOn(); try { localStorage.setItem('cn-motion', off ? 'off' : 'on'); } catch (x) { /* ok */ } document.body.classList.toggle('cn-still', off); if (window.__cnBg) __cnBg.forEach(function (b) { b && b.restart(); }); return toast(off ? 'Animações reduzidas' : 'Animações ativadas'); }
      if (t.dataset.goto) { var el = document.getElementById(t.dataset.goto); closeDrawer(); if (el) el.scrollIntoView({ behavior: motionOn() ? 'smooth' : 'auto', block: 'start' }); return; }
      if (t.dataset.more != null) return openDrawer('Mais opções', 'Módulos em desenvolvimento', $$('.cn-nav .cn-soon').map(function (n) { return '<div class="cn-row"><div>' + esc(n.firstElementChild.nextElementSibling.textContent) + '</div><div>' + tag('em breve', 'info') + '</div></div>'; }).join('') + '<button class="cn-btn" id="cn-motion">Alternar animações</button>');
      if (t.matches('tr[data-id]')) return drawerClient(t.dataset.id);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
    $('#cn-cq').addEventListener('input', function (e) { state.q = e.target.value; renderClients(); });
    $('#cn-cst').addEventListener('change', function (e) { state.st = e.target.value; renderClients(); });
    var gt; $('#cn-gsearch').addEventListener('input', function (e) { clearTimeout(gt); var v = e.target.value; gt = setTimeout(function () { globalSearch(v); }, 250); });
    $('#cn-gsearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') globalSearch(e.target.value); });
  }

  function init() {
    try { if (localStorage.getItem('cn-collapsed') === '1') $('#cn-app').classList.add('is-collapsed'); } catch (e) { /* ok */ }
    if (!motionOn()) document.body.classList.add('cn-still');
    $('#cn-kpis').innerHTML = '<div class="cn-skel"></div><div class="cn-skel"></div><div class="cn-skel"></div>';
    bind(); loadReal(function () { setTimeout(renderAll, 120); });
    window.__cnBg = [CnBg.make($('#cn-bg'), { density: 20000 }), CnBg.make($('#cn-herobg'), { map: true, density: 26000, mx: .86, mapScale: .94 })];
  }
  document.addEventListener('DOMContentLoaded', init);
})();
