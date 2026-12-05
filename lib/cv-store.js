/**
 * Armazenamento dos currículos. Duas implementações com a mesma interface:
 *  - supabaseStore(): produção (tabela "candidatos" + bucket privado "curriculos")
 *  - fileStore(dir):  teste local (JSON + arquivos em disco; dir=null => só memória)
 */
'use strict';

const fs = require('fs');
const path = require('path');

function supabaseStore() {
  const db = require('./supabase');
  const bucket = 'curriculos';
  const obj = (p) => `${db.baseUrl()}/storage/v1/object/${bucket}/${encodeURIComponent(p)}`;
  const auth = () => ({ apikey: db.serviceKey(), Authorization: `Bearer ${db.serviceKey()}` });
  const q = encodeURIComponent;
  return {
    configured: db.configured,
    async insert(row) { await db.rest('candidatos', { method: 'POST', body: row, prefer: 'return=minimal' }); },
    async countRecent(ipHash, minutes) {
      const since = new Date(Date.now() - minutes * 60000).toISOString();
      return (await db.rest(`candidatos?select=id&ip_hash=eq.${q(ipHash)}&criado_em=gte.${q(since)}`)).length;
    },
    async list() { return db.rest('candidatos?select=*&order=criado_em.desc&limit=5000'); },
    async get(id) { const r = await db.rest(`candidatos?select=*&id=eq.${q(id)}`); return r[0] || null; },
    async update(id, patch) {
      const r = await db.rest(`candidatos?id=eq.${q(id)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' });
      return r && r[0] ? r[0] : null;
    },
    async remove(id) { await db.rest(`candidatos?id=eq.${q(id)}`, { method: 'DELETE', prefer: 'return=minimal' }); },
    async putFile(p, buf, mime) {
      const r = await fetch(obj(p), { method: 'POST', headers: { ...auth(), 'Content-Type': mime, 'x-upsert': 'false' }, body: buf, signal: AbortSignal.timeout(9000) });
      if (!r.ok) throw new Error(`Storage ${r.status}: ${(await r.text()).slice(0, 200)}`);
    },
    async getFile(p) {
      const r = await fetch(obj(p), { headers: auth(), signal: AbortSignal.timeout(9000) });
      if (!r.ok) return null;
      return Buffer.from(await r.arrayBuffer());
    },
    async deleteFile(p) { await fetch(obj(p), { method: 'DELETE', headers: auth(), signal: AbortSignal.timeout(9000) }).catch(() => {}); },
  };
}

function fileStore(dir) {
  let rows = [];
  const files = new Map();
  const jsonFile = dir && path.join(dir, 'candidatos.json');
  const fdir = dir && path.join(dir, 'cv');
  if (dir) {
    fs.mkdirSync(fdir, { recursive: true });
    try { rows = JSON.parse(fs.readFileSync(jsonFile, 'utf8')); } catch { rows = []; }
  }
  const save = () => { if (dir) { const t = `${jsonFile}.tmp`; fs.writeFileSync(t, JSON.stringify(rows, null, 2), { mode: 0o600 }); fs.renameSync(t, jsonFile); } };
  return {
    configured: () => true,
    async insert(row) { rows.unshift({ ...row }); save(); },
    async countRecent(ipHash, minutes) { const s = Date.now() - minutes * 60000; return rows.filter((r) => r.ip_hash === ipHash && Date.parse(r.criado_em) >= s).length; },
    async list() { return rows.map((r) => ({ ...r })); },
    async get(id) { const r = rows.find((x) => x.id === id); return r ? { ...r } : null; },
    async update(id, patch) { const r = rows.find((x) => x.id === id); if (!r) return null; Object.assign(r, patch); save(); return { ...r }; },
    async remove(id) { rows = rows.filter((r) => r.id !== id); save(); },
    async putFile(p, buf) { if (dir) fs.writeFileSync(path.join(fdir, p), buf, { mode: 0o600 }); else files.set(p, buf); },
    async getFile(p) { if (dir) { try { return fs.readFileSync(path.join(fdir, path.basename(p))); } catch { return null; } } return files.get(p) || null; },
    async deleteFile(p) { if (dir) { try { fs.unlinkSync(path.join(fdir, path.basename(p))); } catch { /* já removido */ } } else files.delete(p); },
  };
}

module.exports = { supabaseStore, fileStore };
