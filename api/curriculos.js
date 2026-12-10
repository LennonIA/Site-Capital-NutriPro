/** Vercel: POST /api/curriculos — recebe o currículo do candidato (público, com anti-spam). */
'use strict';

const { supabaseStore } = require('../lib/cv-store');
const { submit } = require('../lib/cv-handlers');
const { notifyNewCandidate } = require('../lib/cv-notify');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método não permitido.' });
  const store = supabaseStore();
  if (!store.configured()) return res.status(503).json({ ok: false, error: 'Recebimento de currículos ainda não configurado.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  try {
    const r = await submit(store, body, ip, process.env.IP_HASH_SALT, notifyNewCandidate);
    return res.status(r.status).json(r.json);
  } catch (e) {
    console.error('[curriculos] falha ao salvar:', e.message);
    return res.status(500).json({ ok: false, error: 'Não conseguimos registrar seu currículo agora. Tente novamente.' });
  }
};
