/**
 * Vercel Cron (1x por dia): mantém o projeto do Supabase ativo (o plano grátis pausa após ~7 dias sem uso)
 * e apaga os currículos com prazo de guarda vencido (LGPD).
 * Se CRON_SECRET estiver definido na Vercel, a chamada precisa dele (a Vercel envia sozinha).
 */
'use strict';

const { supabaseStore } = require('../lib/cv-store');
const { purgeExpired } = require('../lib/cv-handlers');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ ok: false });
  const store = supabaseStore();
  if (!store.configured()) return res.status(503).json({ ok: false, error: 'Supabase não configurado.' });
  try {
    const removidos = await purgeExpired(store); // também faz uma consulta ao banco = atividade
    console.log(`[keepalive] ok; currículos vencidos apagados: ${removidos}`);
    return res.status(200).json({ ok: true, removidos });
  } catch (e) {
    console.error('[keepalive] falha:', e.message);
    return res.status(500).json({ ok: false });
  }
};
