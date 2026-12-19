/** Envio de e-mail da Central via Brevo (API HTTP). Só ativa se BREVO_API_KEY e BREVO_SENDER_EMAIL existirem no servidor. */
'use strict';

function brevoMailer(env) {
  const key = env.BREVO_API_KEY, from = env.BREVO_SENDER_EMAIL, fromName = env.BREVO_SENDER_NAME || 'Central Capital Nutri';
  return {
    configured: () => !!(key && from),
    async send({ to, nome, assunto, html }) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email: to, name: nome }], subject: assunto, htmlContent: html }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(`brevo ${r.status}`);
    },
  };
}

module.exports = { brevoMailer };
