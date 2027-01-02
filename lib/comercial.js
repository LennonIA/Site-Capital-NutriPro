/** Gestão comercial da Central: leads, funil único, prospecção presencial, histórico, tarefas, propostas, saídas e reunião na Agenda. Sem integração externa e sem IA. */
'use strict';

/** Funil. A lista fica só aqui: para mudar as etapas depois, é neste ponto. */
const ETAPAS = [
  ['novo', 'Novo'], ['visitado', 'Visitado, sem decisor'], ['conversa', 'Conversa com decisor'], ['interessado', 'Interessado, aguardando proposta'],
  ['reuniao', 'Reunião marcada'], ['proposta', 'Proposta enviada'], ['negociacao', 'Em negociação'], ['fechado', 'Contrato fechado'],
  ['retomar', 'Sem interesse no momento'], ['perdido', 'Perdido'],
];
const ETAPA_IDS = ETAPAS.map((e) => e[0]);
const ETAPA_NOME = Object.fromEntries(ETAPAS);
const CANAIS = ['WhatsApp', 'Telefone', 'Presencial', 'E-mail', 'Instagram', 'Formulário do site', 'Outro'];
const ORIGENS = ['Site', 'Formulário do site', 'WhatsApp', 'Instagram orgânico', 'Anúncio pago', 'Indicação', 'Prospecção presencial', 'Redes sociais', 'Parceria', 'Telefone', 'Outro', 'Origem não identificada'];
const SEGMENTOS = ['Padaria', 'Restaurante', 'Mercado', 'Indústria', 'Outro'];
const SERVICOS = ['Assessoria / BPF', 'Gerenciamento de produção', 'Abertura de loja', 'Outro', 'Ainda não identificado'];
const TIPOS_CONTATO = { contato: 'Contato', nota: 'Nota', visita: 'Visita presencial', ligacao: 'Ligação', mensagem: 'Mensagem', retorno: 'Retorno' };
const PROSP = 'Prospecção presencial';
/** Referência aprovada: 3 dias por semana x 3 horas = 9 horas semanais. */
const REF_SEMANAL_MIN = 540;
/** Disponibilidade da reunião comercial (BRT, segunda a sexta): Direção 08–16h; demais 08–18h. Reunião = 30 min. */
const REUNIAO_MIN = 30;
const JANELA = { direcao: ['08:00', '16:00'], outros: ['08:00', '18:00'] };
const AUTORIZACOES = ['não informada', 'pediu contato', 'autorizou contato', 'não quer contato'];
const STATUS_PROPOSTA = ['rascunho', 'enviada', 'em negociação', 'aceita', 'recusada'];
const PAPEIS_COMERCIAL = ['direcao', 'coordenacao', 'comercial'];
const URGENCIAS = ['', 'alta', 'media', 'baixa'];

const digitos = (s) => String(s || '').replace(/\D/g, '');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Tabelas no Supabase (REST). */
function comercialSupabase(sb) {
  const first = (r) => (r && r[0]) || null, n = (x) => Number(x);
  return {
    listLeads: async () => sb.rest('central_leads?select=*&order=criado_em.desc,id.desc&limit=5000'),
    getLead: async (id) => first(await sb.rest(`central_leads?select=*&id=eq.${n(id)}&limit=1`)),
    insertLead: async (row) => first(await sb.rest('central_leads', { method: 'POST', body: row, prefer: 'return=representation' })),
    updateLead: async (id, row) => sb.rest(`central_leads?id=eq.${n(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    deleteLead: async (id) => sb.rest(`central_leads?id=eq.${n(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
    listHist: async (leadId) => sb.rest(`central_lead_hist?select=*&lead_id=eq.${n(leadId)}&order=criado_em.desc,id.desc&limit=500`),
    insertHist: async (row) => sb.rest('central_lead_hist', { method: 'POST', body: row, prefer: 'return=minimal' }),
    listTarefas: async () => sb.rest('central_lead_tarefas?select=*&order=prazo.asc.nullslast&limit=5000'),
    listTarefasLead: async (leadId) => sb.rest(`central_lead_tarefas?select=*&lead_id=eq.${n(leadId)}&order=criado_em.desc&limit=200`),
    getTarefa: async (id) => first(await sb.rest(`central_lead_tarefas?select=*&id=eq.${n(id)}&limit=1`)),
    insertTarefa: async (row) => sb.rest('central_lead_tarefas', { method: 'POST', body: row, prefer: 'return=minimal' }),
    updateTarefa: async (id, row) => sb.rest(`central_lead_tarefas?id=eq.${n(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    deleteTarefa: async (id) => sb.rest(`central_lead_tarefas?id=eq.${n(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
    listPropostas: async (leadId) => sb.rest(`central_lead_propostas?select=*&lead_id=eq.${n(leadId)}&order=criado_em.desc&limit=100`),
    getProposta: async (id) => first(await sb.rest(`central_lead_propostas?select=*&id=eq.${n(id)}&limit=1`)),
    insertProposta: async (row) => sb.rest('central_lead_propostas', { method: 'POST', body: row, prefer: 'return=minimal' }),
    updateProposta: async (id, row) => sb.rest(`central_lead_propostas?id=eq.${n(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    listPropostasTodas: async () => sb.rest('central_lead_propostas?select=*&limit=5000'),
    listHistTodos: async (de, ate) => sb.rest(`central_lead_hist?select=*&data_contato=gte.${de}&data_contato=lte.${ate}&limit=10000`),
    listSaidas: async (de, ate) => sb.rest(`central_prospeccao_saidas?select=*&data=gte.${de}&data=lte.${ate}&order=data.desc,hora_inicio.desc&limit=2000`),
    getSaida: async (id) => first(await sb.rest(`central_prospeccao_saidas?select=*&id=eq.${n(id)}&limit=1`)),
    insertSaida: async (row) => sb.rest('central_prospeccao_saidas', { method: 'POST', body: row, prefer: 'return=minimal' }),
    deleteSaida: async (id) => sb.rest(`central_prospeccao_saidas?id=eq.${n(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
  };
}

/** Versão em memória: SOMENTE testes e pré-visualização local. */
function comercialMem() {
  let leads = [], hist = [], tarefas = [], propostas = [], saidas = [], seq = 0;
  const c = (x) => (x ? { ...x } : null);
  return {
    listLeads: async () => leads.map(c).sort((a, b) => b.criado_em.localeCompare(a.criado_em)),
    getLead: async (id) => c(leads.find((l) => l.id === Number(id))),
    insertLead: async (row) => { const r = { ...row, id: ++seq }; leads.push(r); return c(r); },
    updateLead: async (id, row) => { const i = leads.findIndex((l) => l.id === Number(id)); if (i > -1) leads[i] = { ...leads[i], ...row }; },
    deleteLead: async (id) => { id = Number(id); leads = leads.filter((l) => l.id !== id); hist = hist.filter((h) => h.lead_id !== id); tarefas = tarefas.filter((t) => t.lead_id !== id); propostas = propostas.filter((p) => p.lead_id !== id); },
    listHist: async (id) => hist.filter((h) => h.lead_id === Number(id)).map(c).sort((a, b) => b.criado_em.localeCompare(a.criado_em) || b.id - a.id),
    insertHist: async (row) => { hist.push({ ...row, id: ++seq }); },
    listTarefas: async () => tarefas.map(c),
    listTarefasLead: async (id) => tarefas.filter((t) => t.lead_id === Number(id)).map(c),
    getTarefa: async (id) => c(tarefas.find((t) => t.id === Number(id))),
    insertTarefa: async (row) => { tarefas.push({ ...row, id: ++seq }); },
    updateTarefa: async (id, row) => { const i = tarefas.findIndex((t) => t.id === Number(id)); if (i > -1) tarefas[i] = { ...tarefas[i], ...row }; },
    deleteTarefa: async (id) => { tarefas = tarefas.filter((t) => t.id !== Number(id)); },
    listPropostas: async (id) => propostas.filter((p) => p.lead_id === Number(id)).map(c),
    getProposta: async (id) => c(propostas.find((p) => p.id === Number(id))),
    insertProposta: async (row) => { propostas.push({ ...row, id: ++seq }); },
    updateProposta: async (id, row) => { const i = propostas.findIndex((p) => p.id === Number(id)); if (i > -1) propostas[i] = { ...propostas[i], ...row }; },
    listPropostasTodas: async () => propostas.map(c),
    listHistTodos: async (de, ate) => hist.filter((h) => h.data_contato && h.data_contato >= de && h.data_contato <= ate).map(c),
    listSaidas: async (de, ate) => saidas.filter((x) => x.data >= de && x.data <= ate).map(c).sort((a, b) => (b.data + b.hora_inicio).localeCompare(a.data + a.hora_inicio)),
    getSaida: async (id) => c(saidas.find((x) => x.id === Number(id))),
    insertSaida: async (row) => { saidas.push({ ...row, id: ++seq }); },
    deleteSaida: async (id) => { saidas = saidas.filter((x) => x.id !== Number(id)); },
  };
}

/** Lead do formulário do site -> funil da Central (etapa "Novo", responsável = primeira pessoa ativa da Direção).
 *  Idempotente pelo protocolo (origem_ref). Quem chama deve capturar erros: o envio do visitante nunca pode falhar por causa disto. */
async function leadDoSiteParaCentral(sb, rec) {
  if (!rec || !rec.id) return { ok: false, motivo: 'sem registro' };
  const ja = await sb.rest(`central_leads?select=id&origem_ref=eq.${encodeURIComponent(rec.id)}&limit=1`);
  if (ja && ja[0]) return { ok: true, repetido: true };
  const perfis = await sb.rest('central_perfis?select=user_id,papel,ativo&ativo=eq.true&papel=eq.direcao&order=criado_em.asc&limit=1');
  if (!perfis || !perfis[0]) return { ok: false, motivo: 'sem responsável (Direção) cadastrado' };
  const t = new Date().toISOString();
  const txt = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const wa = String(rec.whatsapp || '').replace(/\D/g, '');
  const necess = [Array.isArray(rec.necessidades) ? rec.necessidades.join(', ') : '', rec.desafio ? `Desafio: ${rec.desafio}` : ''].filter(Boolean).join(' — ');
  const row = {
    nome: txt(rec.nome, 120), empresa: txt(rec.empresa, 160), telefone: wa, email: txt(rec.email, 160), cidade: [txt(rec.cidade, 70), txt(rec.uf, 2)].filter(Boolean).join('/'),
    segmento: txt(rec.segmento, 80), unidades: txt(rec.unidades, 40), funcionarios: txt(rec.colaboradores, 40), necessidade: txt(necess, 2000),
    urgencia: ['alta', 'media', 'baixa'].includes(rec.classificacao && rec.classificacao.urgencia) ? rec.classificacao.urgencia : '', canal: 'Formulário do site', origem: 'Formulário do site',
    autorizacao_contato: rec.consentimento ? 'pediu contato' : 'não informada', etapa: 'novo', responsavel_id: perfis[0].user_id, proximo_passo: 'Responder o contato do formulário',
    observacoes: `Protocolo ${rec.id}${rec.periodo ? ` — melhor período: ${txt(rec.periodo, 40)}` : ''}`, origem_ref: rec.id, criado_em: t, atualizado_em: t,
  };
  const novo = await sb.rest('central_leads', { method: 'POST', body: row, prefer: 'return=representation' });
  const id = novo && novo[0] && novo[0].id;
  if (id) await sb.rest('central_lead_hist', { method: 'POST', body: { lead_id: id, tipo: 'sistema', texto: `Lead recebido pelo formulário do site (protocolo ${rec.id}).`, por: perfis[0].user_id, criado_em: t }, prefer: 'return=minimal' });
  return { ok: true, id };
}

function makeComercial({ store, out, fail, clean, ipHash, now, dataOk, slug }) {
  const pode = (p) => PAPEIS_COMERCIAL.includes(p.papel);
  const gestor = (p) => p.papel === 'direcao' || p.papel === 'coordenacao';
  const meu = (p, l) => gestor(p) || l.responsavel_id === p.user_id;
  const agora = () => new Date(now()).toISOString();
  const hojeBR = () => new Date(now() - 3 * 3600e3).toISOString().slice(0, 10);
  const valorOk = (v) => { if (v === '' || v == null) return null; const x = Number(String(v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) && x >= 0 && x < 1e9 ? Math.round(x * 100) / 100 : undefined; };
  const num = (v) => (v == null ? null : Number(v));

  const leadOut = (l, nomes, abertas) => ({
    id: l.id, nome: l.nome, empresa: l.empresa, telefone: l.telefone, email: l.email, cidade: l.cidade, segmento: l.segmento, unidades: l.unidades,
    funcionarios: l.funcionarios, faturamento: l.faturamento, servicoInteresse: l.servico_interesse, necessidade: l.necessidade, temAssessoria: l.tem_assessoria,
    urgencia: l.urgencia, papelDecisao: l.papel_decisao, canal: l.canal, origem: l.origem, campanha: l.campanha, autorizacaoContato: l.autorizacao_contato,
    etapa: l.etapa, responsavelId: l.responsavel_id, responsavel: nomes.get(l.responsavel_id) || '—', proximoPasso: l.proximo_passo, proximoRetorno: l.proximo_retorno || null,
    valorEstimado: num(l.valor_estimado), motivoPerda: l.motivo_perda, observacoes: l.observacoes, ultimoContatoEm: l.ultimo_contato_em || null, criadoEm: l.criado_em,
    atualizadoEm: l.atualizado_em, fechadoEm: l.fechado_em || null, clienteId: l.cliente_id || null, tarefasAbertas: abertas || 0,
    bairro: l.bairro || '', primeiraVisita: l.primeira_visita || null, falouDecisor: l.falou_decisor || '', falouDecisorEm: l.falou_decisor_em || null,
    decisorNome: l.decisor_nome || '', decisorFuncao: l.decisor_funcao || '', objecao: l.objecao || '',
  });

  async function nomesMap() { const perfis = await store.listPerfis(); return { perfis, nomes: new Map(perfis.map((x) => [x.user_id, x.nome])) }; }
  async function hist(perfil, leadId, tipo, texto, de, para, extra) {
    await store.insertHist({ lead_id: leadId, tipo, texto: clean(texto, 3000), de: de || null, para: para || null, por: perfil.user_id, criado_em: agora(), ...(extra || {}) });
  }
  async function aud(perfil, acao, detalhe, ip) { await store.audit({ user_id: perfil.user_id, acao: `comercial.${acao}`, detalhe, ip_hash: ipHash(ip) }); }

  /** Campos editáveis do lead, já validados. Retorna { row } ou { erro }. */
  function campos(b, perfil, perfis, atual) {
    const nome = clean(b.nome, 120), empresa = clean(b.empresa, 160);
    if (!nome && !empresa) return { erro: 'Informe o nome do contato ou da empresa.' };
    const tel = clean(b.telefone, 30);
    if (tel && digitos(tel).length < 10) return { erro: 'Telefone com DDD incompleto (ex.: 61 99999-9999).' };
    const email = clean(b.email, 160);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'E-mail inválido.' };
    const valor = valorOk(b.valorEstimado);
    if (valor === undefined) return { erro: 'Valor estimado inválido.' };
    const retorno = b.proximoRetorno ? dataOk(b.proximoRetorno) : null;
    if (b.proximoRetorno && !retorno) return { erro: 'Data de retorno inválida.' };
    let resp = atual ? atual.responsavel_id : perfil.user_id;
    if (gestor(perfil) && b.responsavelId) {
      const alvo = perfis.find((x) => x.user_id === b.responsavelId && x.ativo && PAPEIS_COMERCIAL.includes(x.papel));
      if (!alvo) return { erro: 'Responsável não encontrado.' };
      resp = alvo.user_id;
    }
    const urg = URGENCIAS.includes(b.urgencia) ? b.urgencia : '';
    const pv = b.primeiraVisita ? dataOk(b.primeiraVisita) : null;
    if (b.primeiraVisita && !pv) return { erro: 'Data da primeira visita inválida.' };
    const fd = ['sim', 'nao'].includes(b.falouDecisor) ? b.falouDecisor : '';
    const fdEm = b.falouDecisorEm ? dataOk(b.falouDecisorEm) : null;
    if (b.falouDecisorEm && !fdEm) return { erro: 'Data da conversa com o decisor inválida.' };
    return {
      row: {
        nome, empresa, telefone: tel, email, cidade: clean(b.cidade, 80), segmento: clean(b.segmento, 80), unidades: clean(b.unidades, 40), funcionarios: clean(b.funcionarios, 40),
        faturamento: clean(b.faturamento, 60), servico_interesse: clean(b.servicoInteresse, 200), necessidade: clean(b.necessidade, 2000), tem_assessoria: ['sim', 'nao'].includes(b.temAssessoria) ? b.temAssessoria : '',
        urgencia: urg, papel_decisao: clean(b.papelDecisao, 80), canal: CANAIS.includes(b.canal) ? b.canal : '', origem: ORIGENS.includes(b.origem) ? b.origem : 'Origem não identificada',
        campanha: clean(b.campanha, 120), autorizacao_contato: AUTORIZACOES.includes(b.autorizacaoContato) ? b.autorizacaoContato : 'não informada', responsavel_id: resp,
        proximo_passo: clean(b.proximoPasso, 300), proximo_retorno: retorno, valor_estimado: valor, observacoes: clean(b.observacoes, 3000),
        bairro: clean(b.bairro, 80), primeira_visita: pv, falou_decisor: fd, falou_decisor_em: fd === 'sim' ? (fdEm || (atual && atual.falou_decisor_em) || pv || null) : null,
        decisor_nome: clean(b.decisorNome, 120), decisor_funcao: clean(b.decisorFuncao, 80), objecao: clean(b.objecao, 500),
      },
    };
  }

  async function ficha(perfil, id) {
    const l = id ? await store.getLead(id) : null;
    if (!l || !meu(perfil, l)) return fail(404, 'Lead não encontrado.');
    const { nomes } = await nomesMap();
    const [h, t, p] = await Promise.all([store.listHist(l.id), store.listTarefasLead(l.id), store.listPropostas(l.id)]);
    return out(200, {
      ok: true, lead: leadOut(l, nomes, t.filter((x) => !x.feito).length),
      historico: h.map((x) => ({ id: x.id, tipo: x.tipo, texto: x.texto, de: x.de, para: x.para, por: nomes.get(x.por) || '—', em: x.criado_em, dataContato: x.data_contato || null, proximaAcao: x.proxima_acao || '', proximaData: x.proxima_data || null })),
      tarefas: t.map((x) => ({ id: x.id, titulo: x.titulo, prazo: x.prazo || null, feito: !!x.feito, responsavelId: x.responsavel_id, responsavel: nomes.get(x.responsavel_id) || '—' })),
      propostas: p.map((x) => ({ id: x.id, servico: x.servico, valor: num(x.valor), tipoValor: x.tipo_valor || '', faixa: x.faixa, periodicidade: x.periodicidade, condicoes: x.condicoes, status: x.status, enviadaEm: x.enviada_em || null, retornoEm: x.retorno_em || null })),
    });
  }

  /* ---------- Saídas de prospecção (tempo efetivo) ---------- */
  const horaOk = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  const minDe = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const hhmm = (v) => (v ? String(v).slice(0, 5) : '');
  const deMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  async function saidaCriar(perfil, b, ip) {
    const data = dataOk(b.data), hi = horaOk(b.horaInicio), hf = horaOk(b.horaFim);
    if (!data) return fail(422, 'Informe a data da saída.');
    if (!hi || !hf) return fail(422, 'Informe a hora de início e a hora de fim (HH:MM).');
    if (minDe(hf) <= minDe(hi)) return fail(422, 'O fim precisa ser depois do início.');
    let resp = perfil.user_id;
    if (gestor(perfil) && b.responsavelId) { const alvo = (await store.listPerfis()).find((x) => x.user_id === b.responsavelId && x.ativo && PAPEIS_COMERCIAL.includes(x.papel)); if (!alvo) return fail(422, 'Responsável não encontrado.'); resp = alvo.user_id; }
    const minutos = minDe(hf) - minDe(hi);
    await store.insertSaida({ data, responsavel_id: resp, hora_inicio: hi, hora_fim: hf, minutos, observacao: clean(b.observacao, 300), criado_por: perfil.user_id, criado_em: agora() });
    await aud(perfil, 'saida.criar', { data, minutos }, ip);
    return out(200, { ok: true, minutos });
  }
  async function saidaExcluir(perfil, b, ip) {
    const x = await store.getSaida(Number(b.saidaId));
    if (!x || !(gestor(perfil) || x.responsavel_id === perfil.user_id)) return fail(404, 'Saída não encontrada.');
    await store.deleteSaida(x.id);
    await aud(perfil, 'saida.excluir', { id: x.id }, ip);
    return out(200, { ok: true });
  }

  /* ---------- Indicadores da prospecção presencial ---------- */
  const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  async function indicadores(perfil, b) {
    const hoje = hojeBR();
    const de = dataOk(b.de), ate = dataOk(b.ate);
    if (!de || !ate || ate < de) return fail(422, 'Informe um período válido (início e fim).');
    if (Date.parse(ate) - Date.parse(de) > 800 * 864e5) return fail(422, 'Período grande demais (máximo de cerca de 2 anos).');
    const [todos, propostasTodas, histPeriodo, saidas, ps] = await Promise.all([store.listLeads(), store.listPropostasTodas(), store.listHistTodos(de, ate), store.listSaidas(de, ate), nomesMap()]);
    const leads = todos.filter((l) => meu(perfil, l));
    const ids = new Set(leads.map((l) => l.id));
    const prospLeads = leads.filter((l) => l.origem === PROSP || l.primeira_visita);
    const turma = prospLeads.filter((l) => l.primeira_visita && l.primeira_visita >= de && l.primeira_visita <= ate);
    const enviada = (p) => p.status !== 'rascunho';
    const propPorLead = new Map();
    propostasTodas.filter((p) => ids.has(p.lead_id) && enviada(p)).forEach((p) => propPorLead.set(p.lead_id, (propPorLead.get(p.lead_id) || 0) + 1));
    const tDecisor = turma.filter((l) => l.falou_decisor === 'sim');
    const tProp = turma.filter((l) => propPorLead.has(l.id));
    const tPropDecisor = tDecisor.filter((l) => propPorLead.has(l.id));
    const tFechado = tProp.filter((l) => l.etapa === 'fechado');
    const aberta = tProp.filter((l) => ['proposta', 'negociacao', 'reuniao', 'interessado', 'conversa'].includes(l.etapa));
    const sem = tProp.filter((l) => ['perdido', 'retomar'].includes(l.etapa));
    const pct = (a, b2) => (b2 > 0 ? Math.round((a / b2) * 1000) / 10 : null);
    const visitas = histPeriodo.filter((h) => h.tipo === 'visita' && ids.has(h.lead_id) && prospLeads.some((l) => l.id === h.lead_id));
    const vistos = new Set(); let retornosN = 0;
    visitas.slice().sort((x, y) => String(x.data_contato).localeCompare(String(y.data_contato)) || x.id - y.id).forEach((h) => {
      const lead = prospLeads.find((l) => l.id === h.lead_id);
      if (lead && !vistos.has(h.lead_id) && h.data_contato === lead.primeira_visita) vistos.add(h.lead_id); else retornosN += 1;
    });
    const porEtapa = {}, porCanal = {};
    turma.forEach((l) => { porEtapa[l.etapa] = (porEtapa[l.etapa] || 0) + 1; porCanal[l.canal || 'Não informado'] = (porCanal[l.canal || 'Não informado'] || 0) + 1; });
    const abertos = prospLeads.filter((l) => !['fechado', 'perdido'].includes(l.etapa) && l.proximo_retorno);
    const minutos = saidas.filter((x) => gestor(perfil) || x.responsavel_id === perfil.user_id).reduce((t, x) => t + Number(x.minutos || 0), 0);
    const dias = Math.round((Date.parse(ate) - Date.parse(de)) / 864e5) + 1;
    const planejado = Math.round((REF_SEMANAL_MIN * dias) / 7);
    const recente = ate >= somaDias(hoje, -30);
    return out(200, {
      ok: true, de, ate, hoje, dias,
      criterio: 'Turma = estabelecimentos cuja 1ª visita presencial caiu dentro do período. As três taxas acompanham a mesma turma.' + (recente ? ' Período recente: a turma ainda está em maturação, os números de propostas e contratos tendem a subir.' : ''),
      contagens: {
        primeirasVisitas: turma.length,
        visitasPresenciais: visitas.length, retornosPresenciais: retornosN,
        comDecisor: tDecisor.length, comProposta: tProp.length, contratosFechados: tFechado.length,
        propostasEnviadasNoPeriodo: propostasTodas.filter((p) => ids.has(p.lead_id) && enviada(p) && p.enviada_em && p.enviada_em >= de && p.enviada_em <= ate).length,
        retornosPendentes: abertos.filter((l) => l.proximo_retorno >= hoje).length, retornosAtrasados: abertos.filter((l) => l.proximo_retorno < hoje).length,
      },
      taxas: {
        acessoDecisor: { valor: pct(tDecisor.length, turma.length), num: tDecisor.length, den: turma.length, texto: 'com conversa com decisor ÷ estabelecimentos da turma' },
        propostas: { valor: pct(tPropDecisor.length, tDecisor.length), num: tPropDecisor.length, den: tDecisor.length, texto: 'com proposta ÷ com conversa com decisor (mesma turma)' },
        conversaoPropostas: { valor: pct(tFechado.length, tProp.length), num: tFechado.length, den: tProp.length, texto: 'contratos fechados ÷ propostas enviadas da turma; negociações em andamento não contam como perdidas', emAndamento: aberta.length, semInteresseOuPerdido: sem.length },
      },
      porEtapa: ETAPAS.map((e) => ({ id: e[0], nome: e[1], total: porEtapa[e[0]] || 0 })).filter((x) => x.total),
      porCanal: Object.entries(porCanal).map(([nome, total]) => ({ nome, total })),
      tempo: { realizadoMin: minutos, planejadoMin: planejado, refSemanalMin: REF_SEMANAL_MIN },
      saidas: saidas.filter((x) => gestor(perfil) || x.responsavel_id === perfil.user_id).slice(0, 60).map((x) => ({ id: x.id, data: x.data, horaInicio: hhmm(x.hora_inicio), horaFim: hhmm(x.hora_fim), minutos: x.minutos, observacao: x.observacao, responsavel: ps.nomes.get(x.responsavel_id) || '—' })),
    });
  }

  /* ---------- Reunião de 30 min na Agenda (mesma tabela da Agenda, sem agenda paralela) ---------- */
  function janelaDe(papel) { return papel === 'direcao' ? JANELA.direcao : JANELA.outros; }
  async function horariosLivres(respPerfil, data) {
    const dow = new Date(`${data}T12:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) return { livres: [], motivo: 'Reuniões só de segunda a sexta.' };
    const [ini, fim] = janelaDe(respPerfil.papel).map(minDe);
    const ocupados = (await store.listAgenda(data, data)).filter((x) => x.responsavel_id === respPerfil.user_id && x.status !== 'cancelado' && x.hora_inicio)
      .map((x) => { const a = minDe(hhmm(x.hora_inicio)); const z = x.hora_fim ? minDe(hhmm(x.hora_fim)) : a + REUNIAO_MIN; return [a, Math.max(z, a + 1)]; });
    const agoraMin = data === hojeBR() ? new Date(now() - 3 * 3600e3).getUTCHours() * 60 + new Date(now() - 3 * 3600e3).getUTCMinutes() : -1;
    const livres = [];
    for (let m = ini; m + REUNIAO_MIN <= fim; m += REUNIAO_MIN) if (m > agoraMin && !ocupados.some(([a, z]) => m < z && a < m + REUNIAO_MIN)) livres.push(deMin(m));
    return { livres, janela: `${deMin(ini)}–${deMin(fim)}` };
  }
  async function respReuniao(perfil, b, l) {
    const id = gestor(perfil) && b.responsavelId ? b.responsavelId : (l ? l.responsavel_id : perfil.user_id);
    const alvo = (await store.listPerfis()).find((x) => x.user_id === id && x.ativo && PAPEIS_COMERCIAL.includes(x.papel));
    return alvo || null;
  }
  async function reuniaoHorarios(perfil, b) {
    const data = dataOk(b.data);
    if (!data) return fail(422, 'Informe a data.');
    const alvo = await respReuniao(perfil, b, null);
    if (!alvo) return fail(422, 'Responsável não encontrado.');
    const r = await horariosLivres(alvo, data);
    return out(200, { ok: true, data, responsavel: alvo.nome, duracaoMin: REUNIAO_MIN, ...r });
  }
  async function reuniaoMarcar(perfil, l, b, ip) {
    const data = dataOk(b.data), hi = horaOk(b.hora);
    if (!data || !hi) return fail(422, 'Escolha a data e o horário.');
    if (data < hojeBR()) return fail(422, 'Essa data já passou.');
    const alvo = await respReuniao(perfil, b, l);
    if (!alvo) return fail(422, 'Responsável não encontrado.');
    const r = await horariosLivres(alvo, data);
    if (!r.livres.includes(hi)) return out(409, { ok: false, error: r.motivo || 'Horário indisponível (fora da janela ou já ocupado). Nada foi agendado.', livres: r.livres });
    const hf = deMin(minDe(hi) + REUNIAO_MIN);
    const titulo = `Reunião comercial — ${l.empresa || l.nome}`;
    await store.insertAgenda({ titulo, descricao: clean(b.observacao, 500), tipo: 'reunião', data, hora_inicio: hi, hora_fim: hf, responsavel_id: alvo.user_id, cliente_id: null, status: 'a fazer', lead_id: l.id, criado_por: perfil.user_id, atualizado_em: agora() });
    const patch = { proximo_passo: `Reunião em ${data.split('-').reverse().join('/')} às ${hi}`, proximo_retorno: data, atualizado_em: agora() };
    if (!['proposta', 'negociacao', 'fechado'].includes(l.etapa) && l.etapa !== 'reuniao') { patch.etapa = 'reuniao'; await hist(perfil, l.id, 'etapa', '', ETAPA_NOME[l.etapa], ETAPA_NOME.reuniao); }
    await store.updateLead(l.id, patch);
    await hist(perfil, l.id, 'sistema', `Reunião de ${REUNIAO_MIN} min marcada na Agenda: ${data.split('-').reverse().join('/')} às ${hi} com ${alvo.nome}.`);
    await aud(perfil, 'reuniao.marcar', { lead: l.id, data, hora: hi }, ip);
    return out(200, { ok: true });
  }

  async function handle(perfil, method, b, ip) {
    if (!pode(perfil)) return fail(403, 'A Gestão comercial é restrita à Direção, Coordenação e Comercial.');
    if (method === 'GET') {
      const [todos, tarefas, ps] = await Promise.all([store.listLeads(), store.listTarefas(), nomesMap()]);
      const leads = todos.filter((l) => meu(perfil, l));
      const ids = new Set(leads.map((l) => l.id));
      const abertas = new Map();
      tarefas.filter((t) => !t.feito && ids.has(t.lead_id)).forEach((t) => abertas.set(t.lead_id, (abertas.get(t.lead_id) || 0) + 1));
      const porId = new Map(leads.map((l) => [l.id, l]));
      const pessoas = gestor(perfil) ? ps.perfis.filter((x) => x.ativo && PAPEIS_COMERCIAL.includes(x.papel)).map((x) => ({ id: x.user_id, nome: x.nome })) : [{ id: perfil.user_id, nome: perfil.nome }];
      return out(200, {
        ok: true, hoje: hojeBR(), eu: perfil.user_id, gestor: gestor(perfil), podeExcluir: perfil.papel === 'direcao', etapas: ETAPAS, canais: CANAIS, origens: ORIGENS, autorizacoes: AUTORIZACOES, segmentos: SEGMENTOS, servicos: SERVICOS, tiposContato: TIPOS_CONTATO, refSemanalMin: REF_SEMANAL_MIN,
        pessoas, leads: leads.map((l) => leadOut(l, ps.nomes, abertas.get(l.id))),
        tarefas: tarefas.filter((t) => !t.feito && ids.has(t.lead_id) && (gestor(perfil) || t.responsavel_id === perfil.user_id || porId.get(t.lead_id).responsavel_id === perfil.user_id)).map((t) => ({
          id: t.id, leadId: t.lead_id, lead: (porId.get(t.lead_id).empresa || porId.get(t.lead_id).nome), titulo: t.titulo, prazo: t.prazo || null, responsavel: ps.nomes.get(t.responsavel_id) || '—',
        })),
      });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    const acao = b && b.acao;
    if (acao === 'ficha') return ficha(perfil, Number(b.id));

    if (acao === 'criar') {
      const { perfis } = await nomesMap();
      const c = campos(b, perfil, perfis, null);
      if (c.erro) return fail(422, c.erro);
      const tel = digitos(c.row.telefone).slice(-10), emp = norm(c.row.empresa);
      const dup = (await store.listLeads()).filter((l) => meu(perfil, l) && ((tel.length === 10 && digitos(l.telefone).slice(-10) === tel) || (emp.length >= 4 && norm(l.empresa) === emp)));
      if (dup.length && !b.confirmarDuplicado) {
        return out(409, { ok: false, duplicado: true, error: 'Já existe lead parecido. Nada foi criado.', similares: dup.slice(0, 5).map((l) => ({ id: l.id, nome: l.nome, empresa: l.empresa, etapa: ETAPA_NOME[l.etapa] || l.etapa })) });
      }
      const t = agora();
      const prosp = !!c.row.primeira_visita;
      const etapaIni = prosp ? (c.row.falou_decisor === 'sim' ? 'conversa' : 'visitado') : 'novo';
      const lead = await store.insertLead({ ...c.row, etapa: etapaIni, motivo_perda: '', ultimo_contato_em: prosp ? t : null, criado_por: perfil.user_id, criado_em: t, atualizado_em: t });
      await hist(perfil, lead.id, 'sistema', 'Lead cadastrado.');
      if (prosp) await hist(perfil, lead.id, 'visita', clean(b.resumoVisita, 3000) || 'Primeira visita presencial.', null, null, { data_contato: c.row.primeira_visita, proxima_acao: c.row.proximo_passo, proxima_data: c.row.proximo_retorno });
      await aud(perfil, 'lead.criar', { id: lead.id }, ip);
      return out(200, { ok: true, id: lead.id });
    }

    if (acao === 'indicadores') return indicadores(perfil, b);
    if (acao === 'saida_criar') return saidaCriar(perfil, b, ip);
    if (acao === 'saida_excluir') return saidaExcluir(perfil, b, ip);
    if (acao === 'reuniao_horarios') return reuniaoHorarios(perfil, b);

    const l = Number.isInteger(b.leadId) ? await store.getLead(b.leadId) : Number.isInteger(b.id) && ['editar', 'mover', 'nota', 'excluir', 'converter', 'reuniao_marcar'].includes(acao) ? await store.getLead(b.id) : null;
    if (!l || !meu(perfil, l)) return fail(404, 'Lead não encontrado.');
    const lid = l.id;

    if (acao === 'editar') {
      const { perfis, nomes } = await nomesMap();
      const c = campos(b, perfil, perfis, l);
      if (c.erro) return fail(422, c.erro);
      await store.updateLead(lid, { ...c.row, atualizado_em: agora() });
      if (c.row.responsavel_id !== l.responsavel_id) await hist(perfil, lid, 'sistema', `Responsável alterado para ${nomes.get(c.row.responsavel_id) || '—'}.`);
      await aud(perfil, 'lead.editar', { id: lid }, ip);
      return out(200, { ok: true });
    }
    if (acao === 'mover') {
      if (!ETAPA_IDS.includes(b.etapa)) return fail(422, 'Etapa inválida.');
      const patch = { etapa: b.etapa, atualizado_em: agora() };
      if (b.etapa === 'perdido') { const m = clean(b.motivo, 400); if (m.length < 3) return fail(422, 'Informe o motivo da perda.'); patch.motivo_perda = m; }
      else patch.motivo_perda = '';
      if (b.etapa === 'retomar') { const d = dataOk(b.retorno); if (!d) return fail(422, 'Informe quando retomar o contato.'); patch.proximo_retorno = d; }
      patch.fechado_em = b.etapa === 'fechado' ? agora() : null;
      await store.updateLead(lid, patch);
      await hist(perfil, lid, 'etapa', patch.motivo_perda ? `Motivo: ${patch.motivo_perda}` : '', ETAPA_NOME[l.etapa], ETAPA_NOME[b.etapa]);
      await aud(perfil, 'lead.mover', { id: lid, de: l.etapa, para: b.etapa }, ip);
      return out(200, { ok: true });
    }
    if (acao === 'nota') {
      const tipo = Object.prototype.hasOwnProperty.call(TIPOS_CONTATO, b.tipo) ? b.tipo : 'nota', texto = clean(b.texto, 3000);
      if (texto.length < 2) return fail(422, 'Escreva o que aconteceu.');
      const dc = b.dataContato ? dataOk(b.dataContato) : (tipo === 'nota' ? null : hojeBR());
      if (b.dataContato && !dc) return fail(422, 'Data do contato inválida.');
      const pd = b.proximaData ? dataOk(b.proximaData) : null;
      if (b.proximaData && !pd) return fail(422, 'Data de retorno inválida.');
      const pa = clean(b.proximaAcao, 300);
      await hist(perfil, lid, tipo, tipo === 'contato' ? `${CANAIS.includes(b.canal) ? b.canal + ': ' : ''}${texto}` : texto, null, null, tipo === 'nota' ? null : { data_contato: dc, proxima_acao: pa, proxima_data: pd });
      if (tipo !== 'nota') {
        const patch = { ultimo_contato_em: agora(), atualizado_em: agora() };
        if (pa) patch.proximo_passo = pa;
        if (pd) patch.proximo_retorno = pd;
        if (tipo === 'visita' && !l.primeira_visita) patch.primeira_visita = dc;
        if (b.falouDecisor === 'sim' && l.falou_decisor !== 'sim') { patch.falou_decisor = 'sim'; patch.falou_decisor_em = dc; if (['novo', 'visitado'].includes(l.etapa)) patch.etapa = 'conversa'; }
        else if (tipo === 'visita' && l.etapa === 'novo') patch.etapa = 'visitado';
        if (patch.etapa && patch.etapa !== l.etapa) await hist(perfil, lid, 'etapa', '', ETAPA_NOME[l.etapa], ETAPA_NOME[patch.etapa]);
        await store.updateLead(lid, patch);
      }
      return out(200, { ok: true });
    }
    if (acao === 'tarefa_criar') {
      const titulo = clean(b.titulo, 200), prazo = b.prazo ? dataOk(b.prazo) : null;
      if (!titulo) return fail(422, 'Descreva a tarefa.');
      if (b.prazo && !prazo) return fail(422, 'Prazo inválido.');
      let resp = perfil.user_id;
      if (gestor(perfil) && b.responsavelId) { const alvo = (await store.listPerfis()).find((x) => x.user_id === b.responsavelId && x.ativo && PAPEIS_COMERCIAL.includes(x.papel)); if (!alvo) return fail(422, 'Responsável não encontrado.'); resp = alvo.user_id; }
      await store.insertTarefa({ lead_id: lid, titulo, prazo, responsavel_id: resp, feito: false, feito_em: null, criado_por: perfil.user_id, criado_em: agora() });
      await aud(perfil, 'tarefa.criar', { lead: lid }, ip);
      return out(200, { ok: true });
    }
    if (acao === 'tarefa_feita' || acao === 'tarefa_excluir') {
      const t = await store.getTarefa(b.tarefaId);
      if (!t || t.lead_id !== lid) return fail(404, 'Tarefa não encontrada.');
      if (acao === 'tarefa_excluir') await store.deleteTarefa(t.id);
      else { const feito = !!b.feito; await store.updateTarefa(t.id, { feito, feito_em: feito ? agora() : null }); if (feito) await hist(perfil, lid, 'sistema', `Tarefa concluída: ${t.titulo}`); }
      return out(200, { ok: true });
    }
    if (acao === 'proposta_salvar') {
      const valor = valorOk(b.valor);
      if (valor === undefined) return fail(422, 'Valor inválido.');
      const servico = clean(b.servico, 200);
      if (!servico) return fail(422, 'Informe o serviço proposto.');
      const tipoValor = ['mensal', 'projeto'].includes(b.tipoValor) ? b.tipoValor : '';
      if (valor != null && !tipoValor) return fail(422, 'Informe se o valor é mensal ou do projeto.');
      const status = STATUS_PROPOSTA.includes(b.status) ? b.status : 'rascunho';
      const enviada = b.enviadaEm ? dataOk(b.enviadaEm) : null, retorno = b.retornoEm ? dataOk(b.retornoEm) : null;
      if ((b.enviadaEm && !enviada) || (b.retornoEm && !retorno)) return fail(422, 'Data inválida.');
      const row = { lead_id: lid, servico, valor, tipo_valor: tipoValor, faixa: clean(b.faixa, 200), periodicidade: clean(b.periodicidade, 80), condicoes: clean(b.condicoes, 2000), status, enviada_em: enviada, retorno_em: retorno, atualizado_em: agora() };
      const id = Number.isInteger(b.propostaId) ? b.propostaId : null;
      if (id) { const p = await store.getProposta(id); if (!p || p.lead_id !== lid) return fail(404, 'Proposta não encontrada.'); await store.updateProposta(id, row); }
      else await store.insertProposta({ ...row, criado_por: perfil.user_id, criado_em: agora() });
      await hist(perfil, lid, 'sistema', `Proposta ${id ? 'atualizada' : 'registrada'}: ${servico} (${status}).`);
      await aud(perfil, 'proposta.salvar', { lead: lid, status }, ip);
      return out(200, { ok: true });
    }
    if (acao === 'reuniao_marcar') return reuniaoMarcar(perfil, l, b, ip);
    if (acao === 'converter') {
      if (perfil.papel !== 'direcao') return fail(403, 'Só a Direção converte lead em cliente.');
      if (b.confirmar !== true) return fail(422, 'Confirmação necessária.');
      if (l.etapa !== 'fechado') return fail(422, 'Só leads na etapa "Fechado" podem virar cliente.');
      if (l.cliente_id) return fail(409, 'Este lead já foi convertido.');
      const nome = l.empresa || l.nome, id = slug(nome);
      if (!id) return fail(422, 'Nome inválido para o cliente.');
      if ((await store.listClientes()).some((c) => c.id === id)) return fail(409, 'Já existe um cliente com esse nome. Ajuste o nome da empresa do lead ou cadastre manualmente em Clientes.');
      await store.upsertCliente({ id, nome, razao_social: '', cnpj: '', cidade: l.cidade, status: 'a iniciar', inicio: null, fim: null, nutricionista_id: null, observacoes: `Origem: lead comercial nº ${lid}.`, atualizado_em: agora(), atualizado_por: perfil.user_id });
      await store.updateLead(lid, { cliente_id: id, atualizado_em: agora() });
      await hist(perfil, lid, 'sistema', `Convertido em cliente (${nome}), situação "a iniciar". Contrato e financeiro continuam a cadastrar em Clientes.`);
      await aud(perfil, 'lead.converter', { id: lid, cliente: id }, ip);
      return out(200, { ok: true, clienteId: id });
    }
    if (acao === 'excluir') {
      if (perfil.papel !== 'direcao') return fail(403, 'Só a Direção exclui leads.');
      await store.deleteLead(lid);
      await aud(perfil, 'lead.excluir', { id: lid }, ip);
      return out(200, { ok: true });
    }
    return fail(400, 'Ação inválida.');
  }
  return { handle, pode };
}

module.exports = { leadDoSiteParaCentral, REF_SEMANAL_MIN, ETAPAS, comercialSupabase, comercialMem, makeComercial, PAPEIS_COMERCIAL };
