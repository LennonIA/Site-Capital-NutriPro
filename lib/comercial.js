/** Gestão comercial da Central (fase 1): leads, funil, histórico, tarefas e propostas. Sem integração externa e sem IA nesta fase. */
'use strict';

/** Funil. A lista fica só aqui: para mudar as etapas depois, é neste ponto. */
const ETAPAS = [
  ['novo', 'Novo'], ['conversa', 'Em conversa'], ['reuniao', 'Reunião marcada'], ['proposta', 'Proposta enviada'],
  ['negociacao', 'Negociação'], ['fechado', 'Fechado'], ['perdido', 'Perdido'], ['retomar', 'Retomar depois'],
];
const ETAPA_IDS = ETAPAS.map((e) => e[0]);
const ETAPA_NOME = Object.fromEntries(ETAPAS);
const CANAIS = ['WhatsApp', 'Telefone', 'Presencial', 'E-mail', 'Instagram', 'Formulário do site', 'Outro'];
const ORIGENS = ['Site', 'Formulário do site', 'WhatsApp', 'Instagram orgânico', 'Anúncio pago', 'Indicação', 'Prospecção presencial', 'Telefone', 'Outro', 'Origem não identificada'];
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
  };
}

/** Versão em memória: SOMENTE testes e pré-visualização local. */
function comercialMem() {
  let leads = [], hist = [], tarefas = [], propostas = [], seq = 0;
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
  };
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
  });

  async function nomesMap() { const perfis = await store.listPerfis(); return { perfis, nomes: new Map(perfis.map((x) => [x.user_id, x.nome])) }; }
  async function hist(perfil, leadId, tipo, texto, de, para) {
    await store.insertHist({ lead_id: leadId, tipo, texto: clean(texto, 3000), de: de || null, para: para || null, por: perfil.user_id, criado_em: agora() });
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
    return {
      row: {
        nome, empresa, telefone: tel, email, cidade: clean(b.cidade, 80), segmento: clean(b.segmento, 80), unidades: clean(b.unidades, 40), funcionarios: clean(b.funcionarios, 40),
        faturamento: clean(b.faturamento, 60), servico_interesse: clean(b.servicoInteresse, 200), necessidade: clean(b.necessidade, 2000), tem_assessoria: ['sim', 'nao'].includes(b.temAssessoria) ? b.temAssessoria : '',
        urgencia: urg, papel_decisao: clean(b.papelDecisao, 80), canal: CANAIS.includes(b.canal) ? b.canal : '', origem: ORIGENS.includes(b.origem) ? b.origem : 'Origem não identificada',
        campanha: clean(b.campanha, 120), autorizacao_contato: AUTORIZACOES.includes(b.autorizacaoContato) ? b.autorizacaoContato : 'não informada', responsavel_id: resp,
        proximo_passo: clean(b.proximoPasso, 300), proximo_retorno: retorno, valor_estimado: valor, observacoes: clean(b.observacoes, 3000),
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
      historico: h.map((x) => ({ id: x.id, tipo: x.tipo, texto: x.texto, de: x.de, para: x.para, por: nomes.get(x.por) || '—', em: x.criado_em })),
      tarefas: t.map((x) => ({ id: x.id, titulo: x.titulo, prazo: x.prazo || null, feito: !!x.feito, responsavelId: x.responsavel_id, responsavel: nomes.get(x.responsavel_id) || '—' })),
      propostas: p.map((x) => ({ id: x.id, servico: x.servico, valor: num(x.valor), faixa: x.faixa, periodicidade: x.periodicidade, condicoes: x.condicoes, status: x.status, enviadaEm: x.enviada_em || null, retornoEm: x.retorno_em || null })),
    });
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
        ok: true, hoje: hojeBR(), eu: perfil.user_id, gestor: gestor(perfil), podeExcluir: perfil.papel === 'direcao', etapas: ETAPAS, canais: CANAIS, origens: ORIGENS, autorizacoes: AUTORIZACOES,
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
      const lead = await store.insertLead({ ...c.row, etapa: 'novo', motivo_perda: '', criado_por: perfil.user_id, criado_em: t, atualizado_em: t });
      await hist(perfil, lead.id, 'sistema', 'Lead cadastrado.');
      await aud(perfil, 'lead.criar', { id: lead.id }, ip);
      return out(200, { ok: true, id: lead.id });
    }

    const l = Number.isInteger(b.leadId) ? await store.getLead(b.leadId) : Number.isInteger(b.id) && ['editar', 'mover', 'nota', 'excluir', 'converter'].includes(acao) ? await store.getLead(b.id) : null;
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
      const tipo = b.tipo === 'contato' ? 'contato' : 'nota', texto = clean(b.texto, 3000);
      if (texto.length < 2) return fail(422, 'Escreva o que aconteceu.');
      await hist(perfil, lid, tipo, tipo === 'contato' ? `${CANAIS.includes(b.canal) ? b.canal + ': ' : ''}${texto}` : texto);
      if (tipo === 'contato') await store.updateLead(lid, { ultimo_contato_em: agora(), atualizado_em: agora() });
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
      const status = STATUS_PROPOSTA.includes(b.status) ? b.status : 'rascunho';
      const enviada = b.enviadaEm ? dataOk(b.enviadaEm) : null, retorno = b.retornoEm ? dataOk(b.retornoEm) : null;
      if ((b.enviadaEm && !enviada) || (b.retornoEm && !retorno)) return fail(422, 'Data inválida.');
      const row = { lead_id: lid, servico, valor, faixa: clean(b.faixa, 200), periodicidade: clean(b.periodicidade, 80), condicoes: clean(b.condicoes, 2000), status, enviada_em: enviada, retorno_em: retorno, atualizado_em: agora() };
      const id = Number.isInteger(b.propostaId) ? b.propostaId : null;
      if (id) { const p = await store.getProposta(id); if (!p || p.lead_id !== lid) return fail(404, 'Proposta não encontrada.'); await store.updateProposta(id, row); }
      else await store.insertProposta({ ...row, criado_por: perfil.user_id, criado_em: agora() });
      await hist(perfil, lid, 'sistema', `Proposta ${id ? 'atualizada' : 'registrada'}: ${servico} (${status}).`);
      await aud(perfil, 'proposta.salvar', { lead: lid, status }, ip);
      return out(200, { ok: true });
    }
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

module.exports = { ETAPAS, comercialSupabase, comercialMem, makeComercial, PAPEIS_COMERCIAL };
