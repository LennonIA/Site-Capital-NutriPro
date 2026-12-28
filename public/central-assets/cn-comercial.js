/* Gestão comercial (fase 1): visão geral, funil, leads, tarefas e ficha do lead. Texto sempre via textContent. */
(function () {
  'use strict';
  CnBg.make(document.getElementById('cn-bg'), { map: false, density: 26000 });
  function el(t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }
  function api(method, body) {
    return fetch('/api/central/comercial', { method: method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { if (r.status === 401) { location.href = '/central/login'; } return r.json(); });
  }
  var msg = document.getElementById('cn-co-msg'), DATA = null, tab = 'geral', F = { q: '', etapa: '', resp: '', origem: '' };
  var ABERTAS = ['novo', 'conversa', 'reuniao', 'proposta', 'negociacao'];
  var TABS = [['geral', 'Visão geral'], ['funil', 'Funil'], ['leads', 'Leads'], ['tarefas', 'Tarefas'], ['sdr', 'SDR com IA']];
  var brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  function br(d) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—'; }
  function brTs(ts) { if (!ts) return '—'; var d = new Date(new Date(ts).getTime() - 3 * 3600e3).toISOString(); return br(d.slice(0, 10)) + ' ' + d.slice(11, 16); }
  function dias(a, b) { return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); }
  function etapaNome(id) { var e = DATA.etapas.filter(function (x) { return x[0] === id; })[0]; return e ? e[1] : id; }
  function titulo(l) { return l.empresa || l.nome || 'Sem nome'; }
  function kpi(l, v, s, cls) { var k = el('div', 'cn-kpi ' + (cls || '')); k.appendChild(el('span', 'cn-lbl', l)); k.appendChild(el('span', 'cn-val', v)); if (s) k.appendChild(el('span', 'cn-sub', s)); return k; }
  function tag(t, c) { return el('span', 'cn-tag ' + (c || ''), t); }
  function th(cols) { var tr = el('tr'); cols.forEach(function (c) { tr.appendChild(el('th', null, c)); }); var h = el('thead'); h.appendChild(tr); return h; }
  function vazio(tb, n, t) { var r = el('tr'), c = el('td', null, t); c.colSpan = n; r.appendChild(c); tb.appendChild(r); }
  function campo(rot, ctl) { var l = el('label', 'cn-field'); l.appendChild(el('span', null, rot)); l.appendChild(ctl); return l; }
  function inp(type, val, extra) { var n = el('input'); n.type = type; n.value = val == null ? '' : val; if (extra) Object.keys(extra).forEach(function (k) { n.setAttribute(k, extra[k]); }); return n; }
  function sel(ops, val) { var s = el('select'); ops.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; s.appendChild(op); }); s.value = val == null ? ops[0][0] : val; return s; }
  function area(val, max, rows) { var t = el('textarea'); t.rows = rows || 3; t.maxLength = max; t.value = val || ''; return t; }
  function wa(l) { var d = String(l.telefone || '').replace(/\D/g, ''); if (d.length < 10) return null; var a = el('a', 'cn-lnk', 'Abrir conversa no WhatsApp'); a.href = 'https://wa.me/' + (d.length <= 11 ? '55' + d : d); a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }

  /* ---------- abas ---------- */
  function montarAbas() {
    var box = document.getElementById('cn-co-tabs'); box.textContent = '';
    TABS.forEach(function (t) {
      var b = el('button', 'cn-tab', t[1]); b.type = 'button'; b.id = 't-' + t[0]; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'p-' + t[0]); b.setAttribute('aria-selected', t[0] === tab ? 'true' : 'false');
      b.onclick = function () { tab = t[0]; mostrar(); }; box.appendChild(b);
    });
  }
  function mostrar() {
    TABS.forEach(function (t) { document.getElementById('p-' + t[0]).hidden = t[0] !== tab; document.getElementById('t-' + t[0]).setAttribute('aria-selected', t[0] === tab ? 'true' : 'false'); });
    ({ geral: geral, funil: funil, leads: leads, tarefas: tarefas, sdr: sdr })[tab]();
  }

  /* ---------- visão geral ---------- */
  function geral() {
    var p = document.getElementById('p-geral'); p.textContent = '';
    var L = DATA.leads, hoje = DATA.hoje, n = function (e) { return L.filter(function (l) { return l.etapa === e; }).length; };
    var novos30 = L.filter(function (l) { return dias(l.criadoEm.slice(0, 10), hoje) <= 30; }).length;
    var abertos = L.filter(function (l) { return ABERTAS.indexOf(l.etapa) > -1; });
    var estim = abertos.reduce(function (s, l) { return s + (l.valorEstimado || 0); }, 0), fech = L.filter(function (l) { return l.etapa === 'fechado'; }).reduce(function (s, l) { return s + (l.valorEstimado || 0); }, 0);
    var venc = DATA.tarefas.filter(function (t) { return t.prazo && t.prazo < hoje; }).length;
    var ret = L.filter(function (l) { return ABERTAS.concat(['retomar']).indexOf(l.etapa) > -1 && l.proximoRetorno && l.proximoRetorno <= hoje; });
    var g = el('div', 'cn-grid cn-kpis'); p.appendChild(g);
    g.appendChild(kpi('Leads novos (30 dias)', String(novos30), 'cadastrados no período'));
    g.appendChild(kpi('Aguardando 1º atendimento', String(n('novo')), 'etapa "Novo"', n('novo') ? 'is-warn' : ''));
    g.appendChild(kpi('Em conversa', String(n('conversa')), 'atendimento em andamento'));
    g.appendChild(kpi('Reuniões marcadas', String(n('reuniao')), 'etapa "Reunião marcada"'));
    g.appendChild(kpi('Propostas enviadas', String(n('proposta')), 'aguardando resposta'));
    g.appendChild(kpi('Em negociação', String(n('negociacao')), 'conduzidas por pessoa'));
    g.appendChild(kpi('Contratos fechados', String(n('fechado')), 'total na etapa "Fechado"', n('fechado') ? 'is-good' : ''));
    g.appendChild(kpi('Perdidos', String(n('perdido')), n('retomar') + ' para retomar depois'));
    g.appendChild(kpi('Estimativa em aberto', brl.format(estim), 'soma dos valores ESTIMADOS informados — não é contrato'));
    g.appendChild(kpi('Valor informado nos fechados', brl.format(fech), 'conferir contrato e financeiro'));
    g.appendChild(kpi('Tarefas vencidas', String(venc), 'prazo já passou', venc ? 'is-warn' : ''));
    g.appendChild(kpi('Retornos para hoje ou atrasados', String(ret.length), 'próxima data de retorno', ret.length ? 'is-warn' : ''));
    var c = el('section', 'cn-card'); var h = el('div', 'cn-h'); h.appendChild(el('h2', null, 'Precisa de atenção')); h.appendChild(el('small', null, 'o que fazer primeiro')); c.appendChild(h);
    var ul = el('ul', 'cn-co-lista'); var itens = 0;
    function add(txt, l, cls) { var li = el('li'); li.appendChild(tag(cls[0], cls[1])); var b = el('button', 'cn-lnk', ' ' + txt); b.type = 'button'; b.onclick = function () { ficha(l.id); }; li.appendChild(b); ul.appendChild(li); itens++; }
    L.filter(function (l) { return l.etapa === 'novo'; }).forEach(function (l) { add(titulo(l) + ' — ainda sem primeiro atendimento (entrou em ' + br(l.criadoEm.slice(0, 10)) + ')', l, ['Novo', 'warn']); });
    ret.forEach(function (l) { add(titulo(l) + ' — retorno ' + (l.proximoRetorno < hoje ? 'atrasado desde ' : 'marcado para ') + br(l.proximoRetorno) + (l.proximoPasso ? ': ' + l.proximoPasso : ''), l, ['Retorno', l.proximoRetorno < hoje ? 'bad' : 'warn']); });
    DATA.tarefas.filter(function (t) { return t.prazo && t.prazo < hoje; }).forEach(function (t) { add(t.titulo + ' (' + t.lead + ') — venceu em ' + br(t.prazo), { id: t.leadId }, ['Tarefa', 'bad']); });
    if (!itens) ul.appendChild(el('li', null, L.length ? 'Nada pendente agora.' : 'Nenhum lead cadastrado ainda. Use "+ Novo lead" para começar.'));
    c.appendChild(ul); p.appendChild(c);
    // por origem
    var c2 = el('section', 'cn-card'); c2.style.marginTop = '16px'; var h2 = el('div', 'cn-h'); h2.appendChild(el('h2', null, 'Leads por origem')); h2.appendChild(el('small', null, 'origem informada no cadastro')); c2.appendChild(h2);
    var w = el('div', 'cn-tablewrap'), t = el('table', 'cn-table'); t.appendChild(th(['Origem', 'Leads', 'Fechados', 'Perdidos'])); var tb = el('tbody'); t.appendChild(tb); w.appendChild(t); c2.appendChild(w); p.appendChild(c2);
    var map = {}; L.forEach(function (l) { var o = map[l.origem] = map[l.origem] || [0, 0, 0]; o[0]++; if (l.etapa === 'fechado') o[1]++; if (l.etapa === 'perdido') o[2]++; });
    var chaves = Object.keys(map).sort(function (a, b) { return map[b][0] - map[a][0]; });
    if (!chaves.length) vazio(tb, 4, 'Sem dados ainda.');
    chaves.forEach(function (k) { var tr = el('tr'); tr.appendChild(el('td', null, k)); map[k].forEach(function (x) { tr.appendChild(el('td', null, String(x))); }); tb.appendChild(tr); });
  }

  /* ---------- funil ---------- */
  function funil() {
    var p = document.getElementById('p-funil'); p.textContent = '';
    p.appendChild(el('p', 'cn-sub', 'Toque num cartão para abrir a ficha. Para mover de etapa, use o seletor do cartão.'));
    var f = el('div', 'cn-fun'); p.appendChild(f);
    DATA.etapas.forEach(function (e) {
      var ls = DATA.leads.filter(function (l) { return l.etapa === e[0]; });
      var col = el('div', 'cn-col'); var cab = el('div', 'cn-colh'); cab.appendChild(el('b', null, e[1])); cab.appendChild(el('span', 'cn-tag', String(ls.length))); col.appendChild(cab);
      ls.forEach(function (l) {
        var c = el('div', 'cn-lcard'); var b = el('button', 'cn-lcard-t', titulo(l)); b.type = 'button'; b.onclick = function () { ficha(l.id); }; c.appendChild(b);
        if (l.nome && l.empresa) c.appendChild(el('span', 'cn-sub', l.nome));
        c.appendChild(el('span', 'cn-sub', l.responsavel + (l.valorEstimado != null ? ' · est. ' + brl.format(l.valorEstimado) : '')));
        if (l.proximoRetorno) c.appendChild(tag('retorno ' + br(l.proximoRetorno), l.proximoRetorno < DATA.hoje && ABERTAS.indexOf(l.etapa) > -1 ? 'bad' : ''));
        var s = sel(DATA.etapas.map(function (x) { return [x[0], x[1]]; }), l.etapa); s.setAttribute('aria-label', 'Mover ' + titulo(l)); s.onchange = function () { mover(l, s.value, function () { s.value = l.etapa; }); }; c.appendChild(s);
        col.appendChild(c);
      });
      if (!ls.length) col.appendChild(el('span', 'cn-sub', '—'));
      f.appendChild(col);
    });
  }

  function perguntar(tit, rot, type, cb, cancel) {
    var d = document.getElementById('cn-co-ask'), f = document.getElementById('cn-co-askf'); f.textContent = ''; f.appendChild(el('h3', null, tit));
    var i = type === 'text' ? area('', 400, 3) : inp('date', ''); f.appendChild(campo(rot, i));
    var erro = el('p', 'cn-sub'); erro.setAttribute('role', 'alert'); f.appendChild(erro);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Confirmar'), no = el('button', 'cn-btn', 'Cancelar'); ok.type = no.type = 'button';
    ok.onclick = function () { if (!i.value.trim()) { erro.textContent = 'Preencha este campo.'; return; } d.close(); cb(i.value.trim()); };
    no.onclick = function () { d.close(); if (cancel) cancel(); };
    d.oncancel = function () { if (cancel) cancel(); };
    bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar); d.showModal ? d.showModal() : d.setAttribute('open', '');
  }
  function mover(l, etapa, cancel, depois) {
    if (etapa === l.etapa) return;
    function enviar(extra) {
      var b = { acao: 'mover', id: l.id, etapa: etapa }; Object.keys(extra || {}).forEach(function (k) { b[k] = extra[k]; });
      api('POST', b).then(function (r) { if (!r.ok) { msg.textContent = r.error || 'Não foi possível mover.'; if (cancel) cancel(); return; } msg.textContent = 'Movido para "' + etapaNome(etapa) + '".'; carregar(depois); }).catch(function () { msg.textContent = 'Sem conexão.'; if (cancel) cancel(); });
    }
    if (etapa === 'perdido') perguntar('Marcar como perdido', 'Motivo da perda', 'text', function (v) { enviar({ motivo: v }); }, cancel);
    else if (etapa === 'retomar') perguntar('Retomar depois', 'Quando retomar o contato?', 'date', function (v) { enviar({ retorno: v }); }, cancel);
    else enviar();
  }

  /* ---------- leads ---------- */
  function leads() {
    var p = document.getElementById('p-leads'); p.textContent = '';
    var bar = el('div', 'cn-ag-bar'), tools = el('div', 'cn-co-filtros');
    var q = inp('search', F.q, { placeholder: 'Buscar por nome, empresa ou telefone', 'aria-label': 'Buscar lead' });
    var se = sel([['', 'Todas as etapas']].concat(DATA.etapas), F.etapa), so = sel([['', 'Todas as origens']].concat(DATA.origens.map(function (o) { return [o, o]; })), F.origem);
    tools.appendChild(q); tools.appendChild(se); tools.appendChild(so);
    var sr = null; if (DATA.gestor && DATA.pessoas.length > 1) { sr = sel([['', 'Toda a equipe']].concat(DATA.pessoas.map(function (x) { return [x.id, x.nome]; })), F.resp); tools.appendChild(sr); }
    bar.appendChild(tools); p.appendChild(bar);
    var c = el('section', 'cn-card'), w = el('div', 'cn-tablewrap'), t = el('table', 'cn-table'); t.appendChild(th(['Lead', 'Contato', 'Etapa', 'Responsável', 'Próximo passo', 'Último contato', 'Estimativa'])); var tb = el('tbody'); t.appendChild(tb); w.appendChild(t); c.appendChild(w); p.appendChild(c);
    function desenhar() {
      F.q = q.value; F.etapa = se.value; F.origem = so.value; F.resp = sr ? sr.value : '';
      var termo = F.q.toLowerCase().replace(/\s+/g, ' ').trim(), dg = F.q.replace(/\D/g, '');
      var ls = DATA.leads.filter(function (l) { return (!F.etapa || l.etapa === F.etapa) && (!F.origem || l.origem === F.origem) && (!F.resp || l.responsavelId === F.resp) && (!termo || (l.nome + ' ' + l.empresa).toLowerCase().indexOf(termo) > -1 || (dg.length >= 4 && l.telefone.replace(/\D/g, '').indexOf(dg) > -1)); });
      tb.textContent = ''; if (!ls.length) vazio(tb, 7, DATA.leads.length ? 'Nenhum lead com esses filtros.' : 'Nenhum lead ainda. Use "+ Novo lead".');
      ls.forEach(function (l) {
        var tr = el('tr'); tr.setAttribute('data-id', l.id); tr.tabIndex = 0; tr.onclick = function () { ficha(l.id); }; tr.onkeydown = function (e) { if (e.key === 'Enter') ficha(l.id); };
        var a = el('td'); a.appendChild(el('b', null, titulo(l))); if (l.nome && l.empresa) a.appendChild(el('div', 'cn-sub', l.nome)); tr.appendChild(a);
        tr.appendChild(el('td', null, l.telefone || l.email || '—')); var e = el('td'); e.appendChild(tag(etapaNome(l.etapa), l.etapa === 'fechado' ? 'ok' : l.etapa === 'perdido' ? 'bad' : '')); tr.appendChild(e);
        tr.appendChild(el('td', null, l.responsavel));
        var pp = el('td', null, (l.proximoPasso || '—') + (l.proximoRetorno ? ' · ' + br(l.proximoRetorno) : '')); tr.appendChild(pp);
        tr.appendChild(el('td', null, l.ultimoContatoEm ? brTs(l.ultimoContatoEm) : 'nenhum')); tr.appendChild(el('td', null, l.valorEstimado != null ? brl.format(l.valorEstimado) : '—')); tb.appendChild(tr);
      });
    }
    [q, se, so, sr].forEach(function (x) { if (x) x.oninput = x.onchange = desenhar; }); desenhar();
  }

  /* ---------- tarefas ---------- */
  function tarefas() {
    var p = document.getElementById('p-tarefas'); p.textContent = '';
    var c = el('section', 'cn-card'), h = el('div', 'cn-h'); h.appendChild(el('h2', null, 'Tarefas em aberto')); h.appendChild(el('small', null, 'criadas na ficha de cada lead')); c.appendChild(h);
    var w = el('div', 'cn-tablewrap'), t = el('table', 'cn-table'); t.appendChild(th(['', 'Tarefa', 'Lead', 'Responsável', 'Prazo'])); var tb = el('tbody'); t.appendChild(tb); w.appendChild(t); c.appendChild(w); p.appendChild(c);
    var ts = DATA.tarefas.slice().sort(function (a, b) { return (a.prazo || '9999').localeCompare(b.prazo || '9999'); });
    if (!ts.length) vazio(tb, 5, 'Nenhuma tarefa em aberto.');
    ts.forEach(function (x) {
      var tr = el('tr'), k = el('td'), cb = inp('checkbox', ''); cb.setAttribute('aria-label', 'Concluir: ' + x.titulo); cb.onchange = function () { api('POST', { acao: 'tarefa_feita', leadId: x.leadId, tarefaId: x.id, feito: true }).then(function (r) { if (!r.ok) { msg.textContent = r.error || 'Erro.'; cb.checked = false; return; } carregar(); }); }; k.appendChild(cb); tr.appendChild(k);
      tr.appendChild(el('td', null, x.titulo)); var lk = el('td'), b = el('button', 'cn-lnk', x.lead); b.type = 'button'; b.onclick = function () { ficha(x.leadId); }; lk.appendChild(b); tr.appendChild(lk);
      tr.appendChild(el('td', null, x.responsavel)); var pz = el('td', null, x.prazo ? br(x.prazo) : 'sem prazo'); if (x.prazo && x.prazo < DATA.hoje) { pz.appendChild(document.createTextNode(' ')); pz.appendChild(tag('vencida', 'bad')); } tr.appendChild(pz); tb.appendChild(tr);
    });
  }

  /* ---------- SDR com IA: estado real, sem simulação ---------- */
  function sdr() {
    var p = document.getElementById('p-sdr'); p.textContent = '';
    var c = el('section', 'cn-card'), h = el('div', 'cn-h'); h.appendChild(el('h2', null, 'SDR com inteligência artificial')); h.appendChild(el('small', null, 'ainda não conectado')); c.appendChild(h);
    c.appendChild(el('p', null, 'Esta aba está reservada para o assistente de atendimento. Hoje nada aqui envia ou recebe mensagem: o atendimento é 100% manual, registrado nas fichas dos leads.'));
    var w = el('div', 'cn-tablewrap'), t = el('table', 'cn-table'); t.appendChild(th(['Item', 'Situação'])); var tb = el('tbody'); t.appendChild(tb); w.appendChild(t); c.appendChild(w);
    [['Modo de atendimento', 'Manual (único disponível agora)'], ['WhatsApp conectado', 'Não — depende de provedor e número autorizados'], ['Provedor de IA', 'Não configurado — depende de chave e aprovação de custo'], ['Regras de preço', 'Não cadastradas — serão definidas em conversa com a Direção'], ['Agenda de reuniões', 'Próxima etapa: vincular reunião ao lead na Agenda existente']].forEach(function (r) { var tr = el('tr'); tr.appendChild(el('td', null, r[0])); var s = el('td'); s.appendChild(tag(r[1], '')); tr.appendChild(s); tb.appendChild(tr); });
    p.appendChild(c);
    p.appendChild(el('p', 'cn-sub', 'Ordem prevista: 1) agenda comercial, 2) serviços e regras de preço, 3) IA sugerindo respostas com aprovação humana, 4) atendimento automático só depois de testes. Nada disso liga sem a sua autorização.'));
  }

  /* ---------- formulário do lead ---------- */
  function formLead(x) {
    x = x || {}; var g = el('div', 'cn-fgrid'), C = {};
    function add(k, rot, ctl, largo) { C[k] = ctl; var l = campo(rot, ctl); if (largo) l.className += ' cn-wide'; g.appendChild(l); }
    add('nome', 'Nome do contato', inp('text', x.nome, { maxlength: 120 })); add('empresa', 'Empresa / estabelecimento', inp('text', x.empresa, { maxlength: 160 }));
    add('telefone', 'Telefone / WhatsApp (com DDD)', inp('tel', x.telefone, { maxlength: 30, inputmode: 'tel' })); add('email', 'E-mail (se houver)', inp('email', x.email, { maxlength: 160 }));
    add('cidade', 'Cidade / região', inp('text', x.cidade, { maxlength: 80 })); add('segmento', 'Segmento (padaria, restaurante…)', inp('text', x.segmento, { maxlength: 80 }));
    add('unidades', 'Unidades', inp('text', x.unidades, { maxlength: 40 })); add('funcionarios', 'Funcionários (número ou faixa)', inp('text', x.funcionarios, { maxlength: 40 }));
    add('faturamento', 'Faturamento (se informado)', inp('text', x.faturamento, { maxlength: 60 })); add('servicoInteresse', 'Serviço de interesse', inp('text', x.servicoInteresse, { maxlength: 200 }));
    add('temAssessoria', 'Já tem nutricionista/assessoria?', sel([['', 'Não informado'], ['sim', 'Sim'], ['nao', 'Não']], x.temAssessoria || '')); add('urgencia', 'Urgência', sel([['', 'Não informada'], ['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']], x.urgencia || ''));
    add('papelDecisao', 'Papel na decisão (dono, gerente…)', inp('text', x.papelDecisao, { maxlength: 80 })); add('canal', 'Canal do contato', sel([['', '—']].concat(DATA.canais.map(function (o) { return [o, o]; })), x.canal || ''));
    add('origem', 'Origem (como nos conheceu)', sel(DATA.origens.map(function (o) { return [o, o]; }), x.origem || 'Origem não identificada')); add('campanha', 'Campanha (se houver)', inp('text', x.campanha, { maxlength: 120 }));
    add('autorizacaoContato', 'Autorização de contato', sel(DATA.autorizacoes.map(function (o) { return [o, o]; }), x.autorizacaoContato || 'não informada'));
    add('responsavelId', 'Responsável', sel(DATA.pessoas.map(function (q) { return [q.id, q.nome]; }), x.responsavelId || DATA.eu)); C.responsavelId.disabled = !DATA.gestor;
    add('valorEstimado', 'Valor estimado (R$) — só estimativa', inp('text', x.valorEstimado != null ? String(x.valorEstimado).replace('.', ',') : '', { inputmode: 'decimal' })); add('proximoRetorno', 'Data do próximo retorno', inp('date', x.proximoRetorno));
    add('proximoPasso', 'Próximo passo', inp('text', x.proximoPasso, { maxlength: 300 }), true); add('necessidade', 'Principal necessidade relatada', area(x.necessidade, 2000, 3), true); add('observacoes', 'Observações', area(x.observacoes, 3000, 3), true);
    return { el: g, coletar: function () { var o = {}; Object.keys(C).forEach(function (k) { o[k] = C[k].value; }); return o; } };
  }
  function abrir(dlg) { if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', ''); }
  function novo() {
    var dlg = document.getElementById('cn-co-dlg'), f = document.getElementById('cn-co-form'); f.textContent = ''; f.appendChild(el('h3', null, 'Novo lead'));
    f.appendChild(el('p', 'cn-sub', 'Só é obrigatório o nome do contato ou da empresa. O resto pode ser preenchido depois.'));
    var fl = formLead(null); f.appendChild(fl.el); var erro = el('p', 'cn-sub'); erro.setAttribute('role', 'alert'); f.appendChild(erro); var dup = el('div'); f.appendChild(dup);
    var bar = el('div', 'cn-ubtns'), ok = el('button', 'cn-btn primary', 'Cadastrar'), no = el('button', 'cn-btn', 'Cancelar'); ok.type = no.type = 'button'; no.onclick = function () { dlg.close(); };
    function enviar(conf) {
      ok.disabled = true; erro.textContent = ''; var b = fl.coletar(); b.acao = 'criar'; if (conf) b.confirmarDuplicado = true;
      api('POST', b).then(function (r) {
        ok.disabled = false;
        if (r.duplicado) { dup.textContent = ''; dup.appendChild(el('p', 'cn-sub', 'Atenção: já existe lead parecido (mesmo telefone ou empresa). Nada foi mesclado nem alterado:')); r.similares.forEach(function (s) { dup.appendChild(el('p', 'cn-sub', '• ' + (s.empresa || s.nome) + ' — ' + s.etapa)); }); var m = el('button', 'cn-btn', 'Cadastrar mesmo assim'); m.type = 'button'; m.onclick = function () { enviar(true); }; dup.appendChild(m); return; }
        if (!r.ok) { erro.textContent = r.error || 'Não foi possível salvar.'; return; }
        dlg.close(); msg.textContent = 'Lead cadastrado.'; carregar(function () { tab = 'funil'; mostrar(); });
      }).catch(function () { ok.disabled = false; erro.textContent = 'Sem conexão.'; });
    }
    ok.onclick = function () { enviar(false); }; bar.appendChild(ok); bar.appendChild(no); f.appendChild(bar); abrir(dlg);
  }

  /* ---------- ficha do lead ---------- */
  function ficha(id) {
    api('POST', { acao: 'ficha', id: id }).then(function (r) {
      if (!r.ok) { msg.textContent = r.error || 'Não foi possível abrir o lead.'; return; }
      var dlg = document.getElementById('cn-co-dlg'), f = document.getElementById('cn-co-form'), l = r.lead; f.textContent = '';
      var topo = el('div', 'cn-fich-topo'); topo.appendChild(el('h3', null, titulo(l))); var se = sel(DATA.etapas.map(function (x) { return [x[0], x[1]]; }), l.etapa); se.setAttribute('aria-label', 'Etapa do funil');
      se.onchange = function () { mover(l, se.value, function () { se.value = l.etapa; }, function () { ficha(id); }); }; topo.appendChild(se); f.appendChild(topo);
      var sub = el('p', 'cn-sub', 'Responsável: ' + l.responsavel + ' · cadastrado em ' + brTs(l.criadoEm) + (l.motivoPerda ? ' · motivo da perda: ' + l.motivoPerda : '') + (l.clienteId ? ' · já é cliente' : '')); f.appendChild(sub);
      var w = wa(l); if (w) { var pw = el('p', 'cn-sub'); pw.appendChild(w); pw.appendChild(document.createTextNode(' (abre o WhatsApp com a conversa; nenhuma mensagem é enviada pela Central)')); f.appendChild(pw); }
      // dados
      f.appendChild(el('h3', null, 'Dados do lead')); var fl = formLead(l); f.appendChild(fl.el);
      var erro = el('p', 'cn-sub'); erro.setAttribute('role', 'alert'); f.appendChild(erro);
      var bar = el('div', 'cn-ubtns'), sv = el('button', 'cn-btn primary', 'Salvar dados'), fc = el('button', 'cn-btn', 'Fechar'); sv.type = fc.type = 'button'; fc.onclick = function () { dlg.close(); };
      sv.onclick = function () { sv.disabled = true; var b = fl.coletar(); b.acao = 'editar'; b.id = id; api('POST', b).then(function (x) { sv.disabled = false; if (!x.ok) { erro.textContent = x.error || 'Não foi possível salvar.'; return; } msg.textContent = 'Dados salvos.'; carregar(function () { ficha(id); }); }); };
      bar.appendChild(sv); bar.appendChild(fc);
      if (DATA.podeExcluir) {
        if (l.etapa === 'fechado' && !l.clienteId) { var cv = el('button', 'cn-btn', 'Converter em cliente'); cv.type = 'button'; cv.onclick = function () { if (confirm('Criar o cliente "' + titulo(l) + '" na área Clientes (situação "a iniciar")? Contrato e financeiro não são criados automaticamente.')) api('POST', { acao: 'converter', id: id, confirmar: true }).then(function (x) { if (!x.ok) { erro.textContent = x.error || 'Não foi possível converter.'; return; } msg.textContent = 'Cliente criado em Clientes.'; carregar(function () { ficha(id); }); }); }; bar.appendChild(cv); }
        var ex = el('button', 'cn-btn', 'Excluir lead'); ex.type = 'button'; ex.onclick = function () { if (confirm('Excluir este lead e todo o histórico, tarefas e propostas dele? Não pode ser desfeito.')) api('POST', { acao: 'excluir', id: id }).then(function (x) { if (!x.ok) { erro.textContent = x.error || 'Erro.'; return; } dlg.close(); msg.textContent = 'Lead excluído.'; carregar(); }); }; bar.appendChild(ex);
      }
      f.appendChild(bar);
      // registrar contato/nota
      f.appendChild(el('h3', null, 'Registrar contato ou anotação'));
      var tp = sel([['contato', 'Contato feito (ligação, conversa, reunião)'], ['nota', 'Anotação interna']], 'contato'), cn = sel([['', 'Canal…']].concat(DATA.canais.map(function (o) { return [o, o]; })), ''), tx = area('', 3000, 3);
      var lin = el('div', 'cn-co-filtros'); lin.appendChild(tp); lin.appendChild(cn); f.appendChild(lin); f.appendChild(tx);
      var rg = el('button', 'cn-btn', 'Registrar'); rg.type = 'button'; rg.onclick = function () { api('POST', { acao: 'nota', id: id, tipo: tp.value, canal: cn.value, texto: tx.value }).then(function (x) { if (!x.ok) { erro.textContent = x.error || 'Erro.'; return; } msg.textContent = 'Registrado.'; carregar(function () { ficha(id); }); }); }; f.appendChild(rg);
      // tarefas
      f.appendChild(el('h3', null, 'Tarefas'));
      r.tarefas.forEach(function (t) {
        var li = el('div', 'cn-co-linha'), cb = inp('checkbox', ''); cb.checked = t.feito; cb.setAttribute('aria-label', 'Concluir: ' + t.titulo); cb.onchange = function () { api('POST', { acao: 'tarefa_feita', leadId: id, tarefaId: t.id, feito: cb.checked }).then(function () { carregar(function () { ficha(id); }); }); };
        li.appendChild(cb); li.appendChild(el('span', t.feito ? 'cn-feito' : null, ' ' + t.titulo + ' — ' + t.responsavel + (t.prazo ? ' · prazo ' + br(t.prazo) : ''))); if (!t.feito && t.prazo && t.prazo < DATA.hoje) li.appendChild(tag('vencida', 'bad'));
        var d = el('button', 'cn-lnk', 'excluir'); d.type = 'button'; d.onclick = function () { api('POST', { acao: 'tarefa_excluir', leadId: id, tarefaId: t.id }).then(function () { carregar(function () { ficha(id); }); }); }; li.appendChild(d); f.appendChild(li);
      });
      var nt = inp('text', '', { maxlength: 200, placeholder: 'Nova tarefa (ex.: ligar para confirmar reunião)' }), np = inp('date', ''), lt = el('div', 'cn-co-filtros'); lt.appendChild(nt); lt.appendChild(np);
      var ntr = null; if (DATA.gestor && DATA.pessoas.length > 1) { ntr = sel(DATA.pessoas.map(function (q) { return [q.id, q.nome]; }), l.responsavelId); lt.appendChild(ntr); }
      var at = el('button', 'cn-btn', 'Adicionar tarefa'); at.type = 'button'; at.onclick = function () { api('POST', { acao: 'tarefa_criar', leadId: id, titulo: nt.value, prazo: np.value, responsavelId: ntr ? ntr.value : undefined }).then(function (x) { if (!x.ok) { erro.textContent = x.error || 'Erro.'; return; } carregar(function () { ficha(id); }); }); };
      f.appendChild(lt); f.appendChild(at);
      // propostas
      f.appendChild(el('h3', null, 'Propostas'));
      r.propostas.forEach(function (p) { var li = el('div', 'cn-co-linha'); li.appendChild(tag(p.status, p.status === 'aceita' ? 'ok' : p.status === 'recusada' ? 'bad' : '')); li.appendChild(el('span', null, ' ' + p.servico + (p.valor != null ? ' · ' + brl.format(p.valor) : '') + (p.faixa ? ' · ' + p.faixa : '') + (p.periodicidade ? ' · ' + p.periodicidade : '') + (p.enviadaEm ? ' · enviada ' + br(p.enviadaEm) : '') + (p.retornoEm ? ' · retorno ' + br(p.retornoEm) : ''))); if (p.condicoes) li.appendChild(el('div', 'cn-sub', p.condicoes)); f.appendChild(li); });
      var ps = inp('text', '', { maxlength: 200, placeholder: 'Serviço proposto' }), pv = inp('text', '', { inputmode: 'decimal', placeholder: 'Valor (R$)' }), pf = inp('text', '', { maxlength: 200, placeholder: 'Faixa/observação do valor' }), pper = inp('text', '', { maxlength: 80, placeholder: 'Periodicidade (mensal, avulso…)' });
      var pst = sel([['rascunho', 'Rascunho'], ['enviada', 'Enviada'], ['em negociação', 'Em negociação'], ['aceita', 'Aceita'], ['recusada', 'Recusada']], 'rascunho'), pe = inp('date', '', { 'aria-label': 'Data de envio' }), pr = inp('date', '', { 'aria-label': 'Retorno' }), pc = area('', 2000, 2); pc.placeholder = 'Condições relevantes';
      var l1 = el('div', 'cn-co-filtros'); [ps, pv, pf, pper].forEach(function (x) { l1.appendChild(x); }); var l2 = el('div', 'cn-co-filtros'); l2.appendChild(pst); l2.appendChild(campo('Enviada em', pe)); l2.appendChild(campo('Retorno em', pr));
      var sp = el('button', 'cn-btn', 'Registrar proposta'); sp.type = 'button'; sp.onclick = function () { api('POST', { acao: 'proposta_salvar', leadId: id, servico: ps.value, valor: pv.value, faixa: pf.value, periodicidade: pper.value, condicoes: pc.value, status: pst.value, enviadaEm: pe.value, retornoEm: pr.value }).then(function (x) { if (!x.ok) { erro.textContent = x.error || 'Erro.'; return; } msg.textContent = 'Proposta registrada. A etapa do funil não muda sozinha: mova o lead se for o caso.'; carregar(function () { ficha(id); }); }); };
      f.appendChild(l1); f.appendChild(l2); f.appendChild(pc); f.appendChild(sp);
      // histórico
      f.appendChild(el('h3', null, 'Histórico'));
      r.historico.forEach(function (h) { var li = el('div', 'cn-co-linha'); li.appendChild(el('b', null, brTs(h.em) + ' · ' + h.por + ' · ')); li.appendChild(document.createTextNode(h.tipo === 'etapa' ? 'Etapa: ' + h.de + ' → ' + h.para + (h.texto ? ' (' + h.texto + ')' : '') : (h.tipo === 'contato' ? 'Contato — ' : h.tipo === 'nota' ? 'Anotação — ' : '') + h.texto)); f.appendChild(li); });
      abrir(dlg);
    }).catch(function () { msg.textContent = 'Sem conexão.'; });
  }

  function carregar(depois) {
    return api('GET').then(function (j) {
      if (!j.ok) { document.getElementById('p-geral').textContent = j.error || 'Não foi possível carregar.'; return; }
      DATA = j; mostrar(); if (typeof depois === 'function') depois();
    }).catch(function () { document.getElementById('p-geral').textContent = 'Sem conexão. Tente de novo.'; });
  }
  montarAbas();
  document.getElementById('cn-co-novo').onclick = function () { if (DATA) novo(); };
  carregar();
})();
