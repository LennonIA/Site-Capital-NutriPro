/**
 * Aviso de currículo novo para a equipe, sem custo:
 *  - Telegram (oficial): uma conversa/grupo único. Variáveis: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
 *  - WhatsApp (opcional, via CallMeBot, serviço gratuito NÃO oficial): TELEGRAM não é obrigatório.
 *    Variáveis: CALLMEBOT_PHONE (DDI+DDD+número, só dígitos), CALLMEBOT_APIKEY.
 * A mensagem leva só o mínimo (primeiro nome, função, cidade, protocolo): telefone, e-mail e arquivo
 * ficam só no painel protegido por senha.
 */
'use strict';

const SITE = (process.env.SITE_URL || 'https://www.capitalnutri.com.br').replace(/\/$/, '');

function buildMessage(row) {
  const nome = String(row.nome || '').split(' ')[0];
  const extras = [row.anos !== null && row.anos !== undefined ? `${row.anos} ano(s)` : '', row.imediato ? 'imediato' : '', row.temporario ? 'temporário' : '']
    .filter(Boolean).join(' · ');
  return [
    '📥 Novo currículo — Capital Nutri',
    `${nome} (${row.cidade}${row.uf ? '/' + row.uf : ''})`,
    `Função: ${(row.cargos || []).join(', ')}${extras ? ' · ' + extras : ''}`,
    `Protocolo: ${row.id}`,
    `Ver no painel: ${SITE}/admin/curriculos`,
  ].join('\n');
}

/** Tenta todos os canais configurados. Nunca lança erro: falha de aviso não pode impedir o cadastro. */
async function notifyNewCandidate(row, env = process.env, fetchImpl = fetch) {
  const text = buildMessage(row);
  const jobs = [];
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    jobs.push(['telegram', fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(4000),
    })]);
  }
  if (env.CALLMEBOT_PHONE && env.CALLMEBOT_APIKEY) {
    const q = new URLSearchParams({ phone: env.CALLMEBOT_PHONE, text, apikey: env.CALLMEBOT_APIKEY });
    jobs.push(['whatsapp', fetchImpl(`https://api.callmebot.com/whatsapp.php?${q}`, { signal: AbortSignal.timeout(4000) })]);
  }
  const out = {};
  const settled = await Promise.allSettled(jobs.map(([, p]) => p));
  settled.forEach((s, i) => { out[jobs[i][0]] = s.status === 'fulfilled' && s.value.ok ? 'ok' : 'falhou'; });
  return out;
}

module.exports = { buildMessage, notifyNewCandidate };
