/** Backend em memória da Central: SOMENTE para testes e pré-visualização local (nunca usado em produção). */
'use strict';
const crypto = require('crypto');
const { comercialMem } = require('./comercial');
function memBackend() {
  const clientes = new Map(), contratos = new Map(); let receitas = [], despesas = [], agendaRows = [], seq = 0; const pdeRows = new Map(), perfis = new Map(), users = new Map(), logs = [];
  const clone = (x) => (x ? { ...x } : null);
  const store = {
    getPerfil: async (id) => clone(perfis.get(id)),
    getPerfilByUsuario: async (u) => clone([...perfis.values()].find((p) => p.usuario === u)),
    countPerfis: async () => perfis.size,
    listPerfis: async () => [...perfis.values()].map(clone),
    insertPerfil: async (r) => { const row = { criado_em: new Date().toISOString(), ultimo_login: null, ...r }; perfis.set(r.user_id, row); return clone(row); },
    updatePerfil: async (id, patch) => { const p = perfis.get(id); Object.assign(p, patch); return clone(p); },
    listPde: async () => [...pdeRows.values()].map(clone),
    upsertPde: async (rows) => { rows.forEach((r) => pdeRows.set(r.id, { ...r })); },
    listClientes: async () => [...clientes.values()].map(clone),
    upsertCliente: async (r) => { clientes.set(r.id, { ...r }); },
    listContratos: async () => [...contratos.values()].map(clone),
    upsertContrato: async (r) => { contratos.set(r.cliente_id, { ...r }); },
    listReceitas: async () => receitas.map(clone),
    replaceReceitas: async (rows) => { receitas = receitas.filter((x) => x.origem !== 'importacao').concat(rows.map((r) => ({ ...r, id: ++seq }))); },
    insertReceita: async (r) => { receitas.push({ ...r, id: ++seq }); },
    updateReceita: async (id, r) => { const i = receitas.findIndex((x) => x.id === id); if (i > -1) receitas[i] = { ...receitas[i], ...r }; },
    deleteReceita: async (id) => { receitas = receitas.filter((x) => x.id !== id); },
    listDespesas: async () => despesas.map(clone),
    replaceDespesas: async (rows) => { despesas = despesas.filter((x) => x.origem !== 'importacao').concat(rows.map((r) => ({ ...r, id: ++seq }))); },
    insertDespesa: async (r) => { despesas.push({ ...r, id: ++seq }); },
    updateDespesa: async (id, r) => { const i = despesas.findIndex((x) => x.id === id); if (i > -1) despesas[i] = { ...despesas[i], ...r }; },
    deleteDespesa: async (id) => { despesas = despesas.filter((x) => x.id !== id); },
    listAgenda: async (de, ate) => agendaRows.filter((a) => a.data >= de && a.data <= ate).map(clone).sort((a, b) => (a.data + (a.hora_inicio || '')).localeCompare(b.data + (b.hora_inicio || ''))),
    getAgenda: async (id) => clone(agendaRows.find((a) => a.id === id)),
    insertAgenda: async (r) => { agendaRows.push({ ...r, id: ++seq }); },
    updateAgenda: async (id, r) => { const i = agendaRows.findIndex((a) => a.id === id); if (i > -1) agendaRows[i] = { ...agendaRows[i], ...r }; },
    deleteAgenda: async (id) => { agendaRows = agendaRows.filter((a) => a.id !== id); },
    audit: async (r) => { logs.push({ quando: Date.now(), ...r }); },
    countFails: async (h, min) => logs.filter((l) => l.acao === 'login.falha' && l.ip_hash === h && l.quando > Date.now() - min * 60000).length,
  };
  Object.assign(store, comercialMem());
  const auth = {
    createUser: async (email, password) => { const id = crypto.randomUUID(); users.set(email, { id, password }); return id; },
    setPassword: async (id, password) => { for (const u of users.values()) if (u.id === id) u.password = password; },
    verify: async (email, password) => { const u = users.get(email); return u && u.password === password ? u.id : null; },
  };
  return { store, auth, logs, perfis, users };
}
module.exports = { memBackend };
