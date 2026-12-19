/* Agenda: semana com compromissos e tarefas, vindos de /api/central/agenda. Texto sempre via textContent. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/agenda', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var msg = document.getElementById('cn-ag-msg'), DATA = null, ini = segunda(new Date()), filtro = '';
  var DIAS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function segunda(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); var w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x; }
  function somar(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function curto(d) { return d.getDate() + ' ' + MESES[d.getMonth()]; }
  function kpi(l, v, s, cls) { var k = el('div', 'cn-kpi ' + (cls || '')); k.appendChild(el('span', 'cn-lbl', l)); k.appendChild(el('span', 'cn-val', v)); if (s) k.appendChild(el('span', 'cn-sub', s)); return k; }

  function render() {
    var fim = somar(ini, 6), hojeIso = iso(new Date());
    document.getElementById('cn-ag-sem').textContent = curto(ini) + ' – ' + curto(fim) + ' ' + fim.getFullYear();
    var da = iso(ini), ate = iso(fim);
    var its = DATA.itens.filter(function (i) { return i.data >= da && i.data <= ate && (!filtro || i.responsavelId === filtro); });
    var feitos = its.filter(function (i) { return i.status === 'feito'; }).length;
    var atras = its.filter(function (i) { return i.status === 'a fazer' && i.data < hojeIso; }).length;
    var pend = its.filter(function (i) { return i.status === 'a fazer'; }).length;
    var kp = document.getElementById('cn-ag-kpis'); kp.textContent = '';
    kp.appendChild(kpi('Na semana', String(its.filter(function (i) { return i.status !== 'cancelado'; }).length), 'compromissos e tarefas'));
    kp.appendChild(kpi('Feitos', String(feitos), 'concluídos', feitos ? 'is-good' : ''));
    kp.appendChild(kpi('A fazer', String(pend), 'ainda pendentes', pend ? 'is-hi' : ''));
    kp.appendChild(kpi('Atrasados', String(atras), 'dias já passados', atras ? 'is-warn' : ''));
    var box = document.getElementById('cn-ag-week'); box.textContent = '';
    for (var k = 0; k < 7; k++) {
      var d = somar(ini, k), di = iso(d), col = el('section', 'cn-card cn-ag-day' + (di === hojeIso ? ' is-today' : '')); col.setAttribute('aria-label', DIAS[k] + ' ' + curto(d));
      var h = el('div', 'cn-ag-dh'); var t = el('b', null, DIAS[k]); h.appendChild(t); h.appendChild(el('span', 'cn-sub', curto(d)));
      var add = el('button', 'cn-ag-add', '+'); add.type = 'button'; add.title = 'Novo compromisso neste dia'; add.setAttribute('aria-label', 'Novo compromisso em ' + DIAS[k]); (function (x) { add.onclick = function () { form(null, x); }; })(di); h.appendChild(add);
      col.appendChild(h);
      var dia = its.filter(function (i) { return i.data === di; }).sort(function (a, b) { return (a.horaInicio || '99:99').localeCompare(b.horaInicio || '99:99'); });
      if (!dia.length) col.appendChild(el('p', 'cn-ag-vazio', 'Nada marcado'));
      else { var lst = el('div', 'cn-ag-list'); dia.forEach(function (i) { lst.appendChild(card(i, hojeIso)); }); col.appendChild(lst); }
      box.appendChild(col);
    }
  }

  // ---- Alertas: Google Agenda e arquivo .ics (calendário do celular). Horário de Brasília (UTC-3, sem horário de verão).
  function pad(n) { return String(n).padStart(2, '0'); }
  function brParaUtc(data, hora) { var d = new Date(data + 'T' + hora + ':00-03:00'); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z'; }
  function fimPadrao(i) { if (i.horaFim) return i.horaFim; var p = i.horaInicio.split(':'); var h = Math.min(23, +p[0] + 1); return pad(h) + ':' + p[1]; }
  function diaSeguinte(data) { var d = new Date(data + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()); }
  function detalhes(i) { return [i.descricao, i.cliente ? 'Cliente: ' + i.cliente : '', 'Responsável: ' + i.responsavel].filter(Boolean).join('\n'); }
  function googleUrl(i) {
    var datas = i.horaInicio ? brParaUtc(i.data, i.horaInicio) + '/' + brParaUtc(i.data, fimPadrao(i)) : i.data.replace(/-/g, '') + '/' + diaSeguinte(i.data);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(i.titulo) + '&dates=' + datas + '&details=' + encodeURIComponent(detalhes(i)) + '&ctz=America%2FSao_Paulo';
  }
  function icsEsc(t) { return String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,'); }
  function icsTexto(i) {
    var quando = i.horaInicio ? 'DTSTART:' + brParaUtc(i.data, i.horaInicio) + '\r\nDTEND:' + brParaUtc(i.data, fimPadrao(i)) : 'DTSTART;VALUE=DATE:' + i.data.replace(/-/g, '') + '\r\nDTEND;VALUE=DATE:' + diaSeguinte(i.data);
    var alarme = i.horaInicio ? '-PT30M' : 'PT9H';
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Capital Nutri//Central//PT', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:agenda-' + i.id + '@capitalnutri.com.br', 'DTSTAMP:' + brParaUtc(iso(new Date()), '00:00'),
      quando, 'SUMMARY:' + icsEsc(i.titulo), 'DESCRIPTION:' + icsEsc(detalhes(i)), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(i.titulo), 'TRIGGER:' + alarme, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
  }
  function baixarIcs(i) {
    var url = URL.createObjectURL(new Blob([icsTexto(i)], { type: 'text/calendar;charset=utf-8' }));
    var a = el('a'); a.href = url; a.download = 'compromisso-' + i.id + '.ics'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function acoesAlerta(i) {
    var w = el('div', 'cn-ag-alert');
    var g = el('a', 'cn-ag-lnk', 'Google Agenda'); g.href = googleUrl(i); g.target = '_blank'; g.rel = 'noopener noreferrer'; g.title = 'Adicionar ao Google Agenda (alerta no celular)';
    var b = el('button', 'cn-ag-lnk', 'Baixar .ics'); b.type = 'button'; b.title = 'Arquivo para o calendário do iPhone ou outro app'; b.onclick = function (e) { e.stopPropagation(); baixarIcs(i); };
    g.onclick = function (e) { e.stopPropagation(); };
    w.appendChild(g); w.appendChild(b); return w;
  }
  function card(i, hojeIso) {
    var c = el('div', 'cn-ag-it st-' + i.status.replace(' ', '-') + (i.status === 'a fazer' && i.data < hojeIso ? ' late' : ''));
    var chk = el('button', 'cn-ag-chk', i.status === 'feito' ? '✓' : ''); chk.type = 'button'; chk.setAttribute('aria-label', i.status === 'feito' ? 'Marcar como a fazer' : 'Marcar como feito'); chk.disabled = !i.editavel;
    chk.onclick = function () { api('POST', { acao: 'status', id: i.id, status: i.status === 'feito' ? 'a fazer' : 'feito' }).then(function (r) { if (!r.ok) { msg.textContent = r.error || 'Não foi possível atualizar.'; return; } load(); }); };
    var corpo = el('div', 'cn-ag-body');
    var topo = el('div', 'cn-ag-top'); if (i.horaInicio) topo.appendChild(el('span', 'cn-ag-hora', i.horaInicio + (i.horaFim ? '–' + i.horaFim : ''))); topo.appendChild(el('span', 'cn-tag info', i.tipo)); corpo.appendChild(topo);
    corpo.appendChild(el('b', 'cn-ag-tit', i.titulo));
    var meta = i.responsavel + (i.cliente ? ' · ' + i.cliente : ''); corpo.appendChild(el('span', 'cn-sub', meta));
    if (i.descricao) corpo.appendChild(el('span', 'cn-ag-desc', i.descricao));
    if (i.status === 'a fazer') corpo.appendChild(acoesAlerta(i));
    c.appendChild(chk); c.appendChild(corpo);
    if (i.editavel) { corpo.tabIndex = 0; corpo.style.cursor = 'pointer'; corpo.onclick = function () { form(i); }; corpo.onkeydown = function (e) { if (e.key === 'Enter') form(i); }; }
    return c;
  }
  function campo(rot, ctl) { var l = el('label', 'cn-field'); l.appendChild(el('span', null, rot)); l.appendChild(ctl); return l; }
  function inp(type, val, extra) { var n = el('input'); n.type = type; n.value = val || ''; if (extra) Object.keys(extra).forEach(function (k) { n.setAttribute(k, extra[k]); }); return n; }
  function sel(opcoes, val) { var s = el('select'); opcoes.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); }); s.value = val || opcoes[0][0]; return s; }

  function form(x, dia) {
    var dlg = document.getElementById('cn-ag-dlg'), f = document.getElementById('cn-ag-form'); f.textContent = ''; var novo = !x; x = x || {};
    f.appendChild(el('h3', null, novo ? 'Novo compromisso' : 'Editar compromisso'));
    var titulo = inp('text', x.titulo, { maxlength: 160, required: 'required' });
    var tipo = sel([['tarefa', 'Tarefa'], ['reunião', 'Reunião'], ['outro', 'Outro']].concat(x.tipo === 'visita' ? [['visita', 'Visita']] : []), x.tipo || 'tarefa');
    var data = inp('date', x.data || dia || iso(new Date()), { required: 'required' });
    var hi = inp('time', x.horaInicio), hf = inp('time', x.horaFim);
    var resp = sel(DATA.pessoas.map(function (p) { return [p.id, p.nome]; }), x.responsavelId || DATA.eu); resp.disabled = !DATA.gestor;
    var cli = sel([['', '— nenhum —']].concat(DATA.clientes.map(function (c) { return [c.id, c.nome]; })), x.clienteId || '');
    var desc = el('textarea'); desc.rows = 3; desc.maxLength = 2000; desc.value = x.descricao || '';
    var st = sel([['a fazer', 'A fazer'], ['feito', 'Feito'], ['cancelado', 'Cancelado']], x.status || 'a fazer');
    f.appendChild(campo('O que fazer', titulo)); f.appendChild(campo('Tipo', tipo)); f.appendChild(campo('Data', data));
    var hr = el('div', 'cn-ag-horas'); hr.appendChild(campo('Início (opcional)', hi)); hr.appendChild(campo('Fim (opcional)', hf)); f.appendChild(hr);
    f.appendChild(campo('Responsável', resp)); f.appendChild(campo('Cliente (opcional)', cli)); f.appendChild(campo('Detalhes', desc)); if (!novo) f.appendChild(campo('Situação', st));
    var erro = el('p', 'cn-sub', ''); erro.setAttribute('role', 'alert'); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Salvar'); ok.type = 'button'; var no = el('button', 'cn-btn', 'Cancelar'); no.type = 'button'; no.onclick = function () { dlg.close(); };
    ok.onclick = function () {
      ok.disabled = true; erro.textContent = '';
      api('POST', { acao: novo ? 'criar' : 'editar', id: x.id, titulo: titulo.value, tipo: tipo.value, data: data.value, horaInicio: hi.value, horaFim: hf.value, responsavelId: resp.value, clienteId: cli.value, descricao: desc.value, status: novo ? undefined : st.value })
        .then(function (r) { ok.disabled = false; if (!r.ok) { erro.textContent = r.error || 'Não foi possível salvar.'; return; } dlg.close(); msg.textContent = 'Salvo.' + (r.avisos && r.avisos.length ? ' Atenção: ' + r.avisos.join(' ') : ''); var d = new Date(data.value + 'T12:00:00'); ini = segunda(d); load(); })
        .catch(function () { ok.disabled = false; erro.textContent = 'Sem conexão.'; });
    };
    bar.appendChild(ok); bar.appendChild(no);
    if (!novo) { var del = el('button', 'cn-btn', 'Excluir'); del.type = 'button'; del.onclick = function () { if (confirm('Excluir este compromisso? Isto não pode ser desfeito.')) { api('POST', { acao: 'excluir', id: x.id }).then(function (r) { if (!r.ok) { erro.textContent = r.error || 'Não foi possível excluir.'; return; } dlg.close(); msg.textContent = 'Excluído.'; load(); }); } }; bar.appendChild(del); }
    f.appendChild(bar); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  function load() {
    api('GET').then(function (j) {
      if (!j.ok) { document.getElementById('cn-ag-week').textContent = j.error || 'Não foi possível carregar.'; return; }
      DATA = j;
      var fw = document.getElementById('cn-ag-fwrap'), fs = document.getElementById('cn-ag-filtro');
      if (j.gestor && j.pessoas.length > 1) { fw.hidden = false; var atual = fs.value; fs.textContent = ''; var o = el('option', null, 'Toda a equipe'); o.value = ''; fs.appendChild(o); j.pessoas.forEach(function (p) { var q = el('option', null, p.nome); q.value = p.id; fs.appendChild(q); }); fs.value = atual; filtro = fs.value; }
      var em = document.getElementById('cn-ag-email'); if (em && document.activeElement !== em) em.value = j.emailContato || '';
      render();
    }).catch(function () { document.getElementById('cn-ag-week').textContent = 'Sem conexão.'; });
  }
  document.getElementById('cn-ag-prev').onclick = function () { ini = somar(ini, -7); render(); };
  document.getElementById('cn-ag-next').onclick = function () { ini = somar(ini, 7); render(); };
  document.getElementById('cn-ag-hoje').onclick = function () { ini = segunda(new Date()); render(); };
  document.getElementById('cn-ag-filtro').onchange = function (e) { filtro = e.target.value; render(); };
  document.getElementById('cn-ag-novo').onclick = function () { if (DATA) form(null); };
  document.getElementById('cn-ag-email-salvar').onclick = function () {
    var v = document.getElementById('cn-ag-email').value, m = document.getElementById('cn-ag-email-msg'); m.textContent = '';
    fetch('/api/central/meu-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ email: v }) })
      .then(function (r) { return r.json(); }).then(function (r) { m.textContent = r.ok ? (r.emailContato ? 'Salvo. Você receberá o resumo da agenda por e-mail.' : 'Aviso por e-mail desligado.') : (r.error || 'Não foi possível salvar.'); })
      .catch(function () { m.textContent = 'Sem conexão.'; });
  };
  load();
})();
