/** Vercel: Central de Gestão — um único roteador (páginas protegidas + API de login/acessos). */
'use strict';

const fs = require('fs');
const path = require('path');
const sb = require('../lib/supabase');
const { createCentral, supabaseBackend } = require('../lib/central');
const crypto = require('crypto');
const { brevoMailer } = require('../lib/central-mail');

const PAGES = { index: 'index.html', login: 'login.html', 'trocar-senha': 'trocar-senha.html', acessos: 'acessos.html', planejamento: 'planejamento.html', conhecimento: 'conhecimento.html', clientes: 'clientes.html', financeiro: 'financeiro.html', agenda: 'agenda.html', bootstrap: 'bootstrap.html' };
let instance;
function central() {
  if (!instance) {
    const be = supabaseBackend(sb);
    // chave de assinatura da sessão derivada da chave de serviço (nenhuma variável nova necessária)
    const secret = crypto.createHmac('sha256', sb.serviceKey()).update('central-session-v1').digest();
    instance = createCentral({ store: be.store, auth: be.auth, secret, ipSalt: process.env.IP_HASH_SALT || '', mailer: brevoMailer(process.env), cronSecret: process.env.CRON_SECRET || '' });
  }
  return instance;
}

/** Bootstrap exige as mesmas credenciais do painel antigo (ADMIN_USER/ADMIN_PASS) — só funciona se não houver nenhum usuário. */
function basicOk(h) {
  const u = process.env.ADMIN_USER, p = process.env.ADMIN_PASS;
  if (!u || !p) return false;
  const m = /^Basic (.+)$/.exec(h || '');
  if (!m) return false;
  const [uu, ...pp] = Buffer.from(m[1], 'base64').toString('utf8').split(':');
  const a = Buffer.from(`${uu}:${pp.join(':')}`), b = Buffer.from(`${u}:${p}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (!sb.configured()) return res.status(503).send('Central ainda não configurada.');
  const route = String((req.query && req.query.route) || '');
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  try {
    if (route === 'bootstrap' || route === 'page_bootstrap') {
      if (!basicOk(req.headers.authorization)) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Capital Nutri - configuracao inicial", charset="UTF-8"');
        return res.status(401).send('Autenticação necessária.');
      }
    }
    const r = await central().handle({ method: req.method, route, headers: req.headers, body, ip });
    if (r.redirect) { res.setHeader('Location', r.redirect); return res.status(302).end(); }
    if (r.page) {
      const html = fs.readFileSync(path.join(process.cwd(), 'central', PAGES[r.page]));
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(html);
    }
    if (r.setCookie) res.setHeader('Set-Cookie', r.setCookie);
    return res.status(r.status).json(r.json);
  } catch (e) {
    console.error('[central]', e.message);
    return res.status(500).json({ ok: false, error: 'Erro interno. Tente novamente.' });
  }
};
