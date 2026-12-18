/** Backend em memória da Central: SOMENTE para testes e pré-visualização local (nunca usado em produção). */
'use strict';
const crypto = require('crypto');
function memBackend() {
  const clientes = new Map(), contratos = new Map(); let receitas = [], despesas = []; const pdeRows = new Map(), perfis = new Map(), users = new Map(), logs = [];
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
    replaceReceitas: async (rows) => { receitas = receitas.filter((x) => x.origem !== 'importacao').concat(rows.map(clone)); },
    listDespesas: async () => despesas.map(clone),
    replaceDespesas: async (rows) => { despesas = despesas.filter((x) => x.origem !== 'importacao').concat(rows.map(clone)); },
    audit: async (r) => { logs.push({ quando: Date.now(), ...r }); },
    countFails: async (h, min) => logs.filter((l) => l.acao === 'login.falha' && l.ip_hash === h && l.quando > Date.now() - min * 60000).length,
  };
  const auth = {
    createUser: async (email, password) => { const id = crypto.randomUUID(); users.set(email, { id, password }); return id; },
    setPassword: async (id, password) => { for (const u of users.values()) if (u.id === id) u.password = password; },
    verify: async (email, password) => { const u = users.get(email); return u && u.password === password ? u.id : null; },
  };
  return { store, auth, logs, perfis, users };
}
module.exports = { memBackend };
