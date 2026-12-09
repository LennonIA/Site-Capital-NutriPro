/** Lógica das rotas de currículos, independente de Vercel/servidor local. Devolve {status, json|body, headers}. */
'use strict';

const core = require('./core');
const cv = require('./curriculos');

const json = (status, obj) => ({ status, json: obj });

/** POST público: candidato envia currículo. */
async function submit(store, body, ip, salt, notify) {
  if (!body || typeof body !== 'object') return json(400, { ok: false, error: 'Requisição inválida.' });
  if (core.isSpam(body)) return json(400, { ok: false, error: 'Não foi possível validar o envio.' });
  const { cand, errors } = cv.validateCandidate(body);
  let file = null, buf = null;
  const f = body.arquivo;
  if (f && typeof f === 'object' && f.dados) {
    buf = Buffer.from(String(f.dados), 'base64');
    const chk = cv.checkFile(buf);
    if (chk.error) errors.arquivo = chk.error; else file = chk;
  } else if (!cand.resumo && !cand.empresas) {
    errors.arquivo = 'Anexe seu currículo ou conte um pouco da sua experiência.';
  }
  if (Object.keys(errors).length) return json(422, { ok: false, error: 'Verifique os campos.', fields: errors });

  const ipHash = core.hashIp(ip || 'desconhecido', salt);
  if ((await store.countRecent(ipHash, 10)) >= 5) return json(429, { ok: false, error: 'Muitos envios. Tente novamente em alguns minutos.' });
  const row = cv.buildRow(cand, file, ipHash);
  if (file) await store.putFile(row.arquivo_path, buf, file.mime);
  try { await store.insert(row); } catch (e) { if (file) await store.deleteFile(row.arquivo_path); throw e; }
  if (notify) {
    try { console.log('[curriculo] aviso:', JSON.stringify(await notify(row))); } catch (e) { console.error('[curriculo] aviso falhou:', e.message); }
  }
  return json(201, { ok: true, id: row.id });
}

/** Apaga cadastro e arquivo dos currículos com prazo de guarda vencido. */
async function purgeExpired(store) {
  const now = new Date().toISOString();
  const gone = (await store.list()).filter((r) => r.expira_em && r.expira_em < now);
  for (const r of gone) { if (r.arquivo_path) await store.deleteFile(r.arquivo_path); await store.remove(r.id); }
  return gone.length;
}

const publicRow = (r) => { const { ip_hash, ...rest } = r; return { ...rest, tem_arquivo: Boolean(r.arquivo_path) }; };

/** Rotas do painel (a autenticação já foi feita por quem chama). */
async function admin(store, route, { method, id, query = {}, body }) {
  if (route === 'cv_list' && method === 'GET') {
    const rows = await store.list();
    const status = query.status || '';
    let out = rows.filter((r) => !status || r.status === status);
    const s = cv.search(out, query.q || '');
    return json(200, { ok: true, total: rows.length, candidatos: (query.q ? s.results : out).map(publicRow), interpretado: s.interpretado, ignorados: s.ignorados, statuses: cv.STATUSES });
  }
  if (route === 'cv_csv' && method === 'GET') {
    const rows = await store.list();
    const status = query.status || '';
    const list = cv.search(rows.filter((r) => !status || r.status === status), query.q || '');
    return { status: 200, body: cv.toCSV(query.q ? list.results : rows.filter((r) => !status || r.status === status)), headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="curriculos-capital-nutri-${new Date().toISOString().slice(0, 10)}.csv"` } };
  }
  if (route === 'cv_purge' && method === 'POST') return json(200, { ok: true, removidos: await purgeExpired(store) });
  if (!/^CV-\d{8}-[0-9A-F]{6}$/.test(String(id || ''))) return json(400, { ok: false, error: 'Protocolo inválido.' });
  if (route === 'cv_file' && method === 'GET') {
    const r = await store.get(id);
    if (!r || !r.arquivo_path) return json(404, { ok: false, error: 'Arquivo não encontrado.' });
    const buf = await store.getFile(r.arquivo_path);
    if (!buf) return json(404, { ok: false, error: 'Arquivo não encontrado.' });
    return { status: 200, body: buf, headers: { 'Content-Type': r.arquivo_tipo || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${r.arquivo_nome}"`, 'Content-Security-Policy': "default-src 'none'; sandbox" } };
  }
  if (route === 'cv_item' && method === 'PATCH') {
    const { patch, error } = cv.validatePatch(body || {});
    if (error) return json(422, { ok: false, error });
    const r = await store.update(id, patch);
    return r ? json(200, { ok: true, candidato: publicRow(r) }) : json(404, { ok: false, error: 'Candidato não encontrado.' });
  }
  if (route === 'cv_item' && method === 'DELETE') {
    const r = await store.get(id);
    if (!r) return json(404, { ok: false, error: 'Candidato não encontrado.' });
    if (r.arquivo_path) await store.deleteFile(r.arquivo_path);
    await store.remove(id);
    return json(200, { ok: true });
  }
  return json(404, { ok: false, error: 'Rota não encontrada.' });
}

module.exports = { submit, admin, purgeExpired };
