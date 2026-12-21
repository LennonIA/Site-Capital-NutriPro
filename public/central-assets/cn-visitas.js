/* Visitas técnicas: marcar, registrar (relato + evidência) e acompanhar o cumprimento. Texto sempre via textContent. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/visitas', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var msg = document.getElementById('cn-vi-msg'), DATA = null, mes = null, filtro = '';
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  function br(d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—'; }
  function dias(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); }
  function kpi(l, v, s, cls) { var k = el('div', 'cn-kpi ' + (cls || '')); k.appendChild(el('span', 'cn-lbl', l)); k.appendChild(el('span', 'cn-val', v)); if (s) k.appendChild(el('span', 'cn-sub', s)); return k; }
  function situacao(v) {
    if (v.status === 'feito') return ['Realizada', 'ok'];
    if (v.status === 'cancelado') return ['Não realizada', 'bad'];
    return v.data < DATA.hoje ? ['Atrasada', 'warn'] : ['Marcada', 'info'];
  }
  function render() {
    var pref = mes, vs = DATA.visitas.filter(function (v) { return (!filtro || v.responsavelId === filtro); });
    document.getElementById('cn-vi-mes').textContent = MESES[Number(mes.slice(5)) - 1] + ' de ' + mes.slice(0, 4);
    var doMes = vs.filter(function (v) { return v.data.slice(0, 7) === pref; });
    var real = doMes.filter(function (v) { return v.status === 'feito'; }).length, nao = doMes.filter(function (v) { return v.status === 'cancelado'; }).length;
    var atr = doMes.filter(function (v) { return v.status === 'a fazer' && v.data < DATA.hoje; }).length, fut = doMes.filter(function (v) { return v.status === 'a fazer' && v.data >= DATA.hoje; }).length;
    var base = real + nao + atr, pct = base ? Math.round(real / base * 1000) / 10 : null;
    var kp = document.getElementById('cn-vi-kpis'); kp.textContent = '';
    kp.appendChild(kpi('Marcadas no mês', String(doMes.length), fut + ' ainda por vir'));
    kp.appendChild(kpi('Realizadas', String(real), 'com relato e evidência', real ? 'is-good' : ''));
    kp.appendChild(kpi('Não realizadas', String(nao), 'com motivo registrado', nao ? 'is-warn' : ''));
    kp.appendChild(kpi('Atrasadas', String(atr), 'dia passou sem registro', atr ? 'is-warn' : ''));
    kp.appendChild(kpi('Cumprimento', pct == null ? '—' : String(pct).replace('.', ',') + '%', 'meta ' + DATA.meta + '%', pct != null && pct >= DATA.meta ? 'is-good' : pct != null ? 'is-hi' : ''));
    // clientes
    var cb = document.getElementById('cn-vi-cli'); cb.textContent = '';
    if (!DATA.clientes.length) { var r0 = el('tr'), c0 = el('td', null, 'Nenhum cliente ativo para você.'); c0.colSpan = 6; r0.appendChild(c0); cb.appendChild(r0); }
    DATA.clientes.forEach(function (c) {
      var dele = DATA.visitas.filter(function (v) { return v.clienteId === c.id; });
      var feitas = dele.filter(function (v) { return v.status === 'feito'; }).map(function (v) { return v.data; }).sort(), prox = dele.filter(function (v) { return v.status === 'a fazer' && v.data >= DATA.hoje; }).map(function (v) { return v.data; }).sort();
      var ult = feitas[feitas.length - 1], tr = el('tr'); tr.appendChild(el('td', null, c.nome)); tr.appendChild(el('td', null, c.nutricionista || '—')); tr.appendChild(el('td', null, c.combinado || '—'));
      var tu = el('td', null, ult ? br(ult) : 'nenhuma registrada'); if (!ult || dias(ult, DATA.hoje) > 14) { tu.appendChild(document.createTextNode(' ')); tu.appendChild(el('span', 'cn-tag warn', ult ? 'há ' + dias(ult, DATA.hoje) + ' dias' : 'sem visita')); } tr.appendChild(tu);
      tr.appendChild(el('td', null, prox.length ? br(prox[0]) : '—'));
      var m = dele.filter(function (v) { return v.data.slice(0, 7) === pref; }); tr.appendChild(el('td', null, m.filter(function (v) { return v.status === 'feito'; }).length + ' de ' + m.length)); cb.appendChild(tr);
    });
    // lista
    document.getElementById('cn-vi-cnt').textContent = doMes.length + ' visita(s)';
    var lb = document.getElementById('cn-vi-lista'); lb.textContent = '';
    if (!doMes.length) { var r1 = el('tr'), c1 = el('td', null, 'Nenhuma visita neste mês. Use "+ Marcar visita".'); c1.colSpan = 5; r1.appendChild(c1); lb.appendChild(r1); }
    doMes.sort(function (a, b) { return (a.data + a.horaInicio).localeCompare(b.data + b.horaInicio); }).forEach(function (v) {
      var tr = el('tr'), s = situacao(v); tr.appendChild(el('td', null, br(v.data) + (v.horaInicio ? ' · ' + v.horaInicio + (v.horaFim ? '–' + v.horaFim : '') : ''))); tr.appendChild(el('td', null, v.cliente || '—')); tr.appendChild(el('td', null, v.responsavel));
      var ts = el('td'); ts.appendChild(el('span', 'cn-tag ' + s[1], s[0])); tr.appendChild(ts);
      var ta = el('td'); if (v.editavel) { var b = el('button', 'cn-btn', v.status === 'a fazer' ? 'Registrar' : 'Ver'); b.type = 'button'; b.onclick = function () { v.status === 'a fazer' ? registrar(v) : ver(v); }; ta.appendChild(b); } tr.appendChild(ta); lb.appendChild(tr);
    });
  }
  function campo(rot, ctl) { var l = el('label', 'cn-field'); l.appendChild(el('span', null, rot)); l.appendChild(ctl); return l; }
  function inp(type, val, extra) { var n = el('input'); n.type = type; n.value = val || ''; if (extra) Object.keys(extra).forEach(function (k) { n.setAttribute(k, extra[k]); }); return n; }
  function sel(ops, val) { var s = el('select'); ops.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); }); s.value = val || ops[0][0]; return s; }
  function abrir(dlg) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
  function nova() {
    var dlg = document.getElementById('cn-vi-dlg'), f = document.getElementById('cn-vi-form'); f.textContent = ''; f.appendChild(el('h3', null, 'Marcar visita técnica'));
    var cli = sel([['', '— escolha o cliente —']].concat(DATA.clientes.map(function (c) { return [c.id, c.nome]; })), '');
    var data = inp('date', DATA.hoje, { required: 'required' }), hi = inp('time', ''), hf = inp('time', '');
    var resp = sel(DATA.pessoas.map(function (p) { return [p.id, p.nome]; }), DATA.eu); resp.disabled = !DATA.gestor;
    var obs = el('textarea'); obs.rows = 2; obs.maxLength = 1000; obs.placeholder = 'Objetivo da visita (opcional)';
    f.appendChild(campo('Cliente', cli)); f.appendChild(campo('Dia', data)); var hr = el('div', 'cn-ag-horas'); hr.appendChild(campo('Início', hi)); hr.appendChild(campo('Fim', hf)); f.appendChild(hr);
    f.appendChild(campo('Profissional', resp)); f.appendChild(campo('Observação', obs));
    var erro = el('p', 'cn-sub', ''); erro.setAttribute('role', 'alert'); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Marcar'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    ok.onclick = function () {
      ok.disabled = true; erro.textContent = '';
      api('POST', { acao: 'agendar', clienteId: cli.value, data: data.value, horaInicio: hi.value, horaFim: hf.value, responsavelId: resp.value, descricao: obs.value }).then(function (r) {
        ok.disabled = false; if (!r.ok) { erro.textContent = r.error || 'Não foi possível marcar.'; return; }
        dlg.close(); msg.textContent = 'Visita marcada em nome de ' + (resp.options[resp.selectedIndex] || {}).text + '.' + (r.avisos && r.avisos.length ? ' Atenção: ' + r.avisos.join(' ') : ''); mes = data.value.slice(0, 7); load();
      }).catch(function () { ok.disabled = false; erro.textContent = 'Sem conexão.'; });
    };
    bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar); abrir(dlg);
  }
  function registrar(v) {
    var dlg = document.getElementById('cn-vi-dlg'), f = document.getElementById('cn-vi-form'); f.textContent = ''; f.appendChild(el('h3', null, 'Registrar visita — ' + v.cliente));
    f.appendChild(el('p', 'cn-sub', br(v.data) + (v.horaInicio ? ' às ' + v.horaInicio : '') + ' · ' + v.responsavel));
    var res = sel([['realizada', 'Visita realizada'], ['nao_realizada', 'Visita não realizada']], 'realizada');
    var relato = el('textarea'); relato.rows = 4; relato.maxLength = 3000; relato.placeholder = 'O que foi feito, orientações dadas, problemas encontrados e combinados.';
    var evid = el('textarea'); evid.rows = 2; evid.maxLength = 600; evid.placeholder = 'Evidência: fotos no grupo do cliente, caderno de ocorrências assinado, registro com o responsável…';
    var mot = el('textarea'); mot.rows = 2; mot.maxLength = 600; mot.placeholder = 'Por que não foi realizada?';
    var gA = el('div'); gA.appendChild(campo('Relato da visita', relato)); gA.appendChild(campo('Evidência', evid)); var gB = el('div'); gB.appendChild(campo('Motivo', mot)); gB.hidden = true;
    res.onchange = function () { var r = res.value === 'realizada'; gA.hidden = !r; gB.hidden = r; };
    f.appendChild(campo('Resultado', res)); f.appendChild(gA); f.appendChild(gB);
    var erro = el('p', 'cn-sub', ''); erro.setAttribute('role', 'alert'); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Salvar registro'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    ok.onclick = function () {
      ok.disabled = true; erro.textContent = '';
      api('POST', { acao: 'registrar', id: v.id, resultado: res.value, relato: relato.value, evidencia: evid.value, motivo: mot.value }).then(function (r) { ok.disabled = false; if (!r.ok) { erro.textContent = r.error || 'Não foi possível salvar.'; return; } dlg.close(); msg.textContent = 'Registro salvo.'; load(); })
        .catch(function () { ok.disabled = false; erro.textContent = 'Sem conexão.'; });
    };
    bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar); abrir(dlg);
  }
  function ver(v) {
    var dlg = document.getElementById('cn-vi-dlg'), f = document.getElementById('cn-vi-form'); f.textContent = ''; var s = situacao(v);
    f.appendChild(el('h3', null, s[0] + ' — ' + v.cliente)); f.appendChild(el('p', 'cn-sub', br(v.data) + ' · ' + v.responsavel + (v.concluidaEm ? ' · registrada em ' + br(v.concluidaEm.slice(0, 10)) : '')));
    if (v.status === 'feito') { f.appendChild(el('h4', 'cn-pde-h', 'Relato')); f.appendChild(el('p', 'cn-pde-p', v.relato)); f.appendChild(el('h4', 'cn-pde-h', 'Evidência')); f.appendChild(el('p', 'cn-pde-p', v.evidencia)); }
    else { f.appendChild(el('h4', 'cn-pde-h', 'Motivo')); f.appendChild(el('p', 'cn-pde-p', v.motivo)); }
    var erro = el('p', 'cn-sub', ''); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), re = el('button', 'cn-btn', 'Reabrir para corrigir'); re.type = 'button'; var fe = el('button', 'cn-btn primary', 'Fechar'); fe.type = 'button'; fe.onclick = function () { dlg.close(); };
    re.onclick = function () { if (!confirm('Reabrir esta visita? O relato e a evidência atuais serão apagados.')) return; api('POST', { acao: 'reabrir', id: v.id }).then(function (r) { if (!r.ok) { erro.textContent = r.error || 'Não foi possível reabrir.'; return; } dlg.close(); msg.textContent = 'Visita reaberta.'; load(); }); };
    bar.appendChild(fe); bar.appendChild(re); f.appendChild(bar); abrir(dlg);
  }
  function load() {
    api('GET').then(function (j) {
      if (!j.ok) { msg.textContent = j.error || 'Não foi possível carregar.'; return; }
      DATA = j; if (!mes) mes = j.hoje.slice(0, 7);
      var fw = document.getElementById('cn-vi-fwrap'), fs = document.getElementById('cn-vi-filtro');
      if (j.gestor && j.pessoas.length > 1) { fw.hidden = false; var a = fs.value; fs.textContent = ''; var o = el('option', null, 'Toda a equipe'); o.value = ''; fs.appendChild(o); j.pessoas.forEach(function (p) { var q = el('option', null, p.nome); q.value = p.id; fs.appendChild(q); }); fs.value = a; filtro = fs.value; }
      render();
    }).catch(function () { msg.textContent = 'Sem conexão. Atualize a página.'; });
  }
  function deslocar(n) { var a = Number(mes.slice(0, 4)), m = Number(mes.slice(5)) - 1 + n; a += Math.floor(m / 12); m = ((m % 12) + 12) % 12; mes = a + '-' + String(m + 1).padStart(2, '0'); render(); }
  document.getElementById('cn-vi-prev').onclick = function () { if (DATA) deslocar(-1); };
  document.getElementById('cn-vi-next').onclick = function () { if (DATA) deslocar(1); };
  document.getElementById('cn-vi-filtro').onchange = function (e) { filtro = e.target.value; render(); };
  document.getElementById('cn-vi-nova').onclick = function () { if (DATA) nova(); };
  load();
})();
