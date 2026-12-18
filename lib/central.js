/**
 * Central de Gestão Capital Nutri — login individual, sessão e gestão de acessos.
 * Sem dependências. A lógica recebe `store` (tabelas central_*) e `auth` (Supabase Auth) por injeção,
 * para poder ser testada sem rede. Segredos ficam só no servidor.
 */
'use strict';

const crypto = require('crypto');

const PAPEIS = {
  direcao: 'Direção',
  coordenacao: 'Coordenação técnica',
  nutricionista: 'Nutricionista',
  financeiro: 'Financeiro',
  comercial: 'Comercial',
};
const PDE_ITENS = [
  { id: 'c1-1', cap: 1, titulo: 'Visão 2030' }, { id: 'c1-2', cap: 1, titulo: 'Ambições estratégicas' },
  { id: 'c1-3', cap: 1, titulo: 'Propósito empresarial' }, { id: 'c1-4', cap: 1, titulo: 'Missão empresarial' },
  { id: 'c1-5', cap: 1, titulo: 'Valores, cultura e filosofia de atendimento' }, { id: 'c1-6', cap: 1, titulo: 'Posicionamento de mercado' },
  { id: 'c1-7', cap: 1, titulo: 'Diferencial competitivo' },
];
const PDE_CAPS = { 1: 'Capítulo 1 — Identidade e direcionamento estratégico' };
const PDE_STATUS = ['aprovado', 'em revisão', 'rascunho', 'sem texto'];
const SESSION_HOURS = 12;
const COOKIE = 'cn_sess';
const INTERNAL_DOMAIN = 'central.capitalnutri.com.br'; // só identifica o usuário no Supabase; nenhum e-mail é enviado
const MAX_FAILS = 8; // por IP, a cada 15 min

const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const normUsuario = (v) => clean(v, 80).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._@-]/g, '');
const toLoginEmail = (usuario) => (usuario.includes('@') ? usuario : `${usuario}@${INTERNAL_DOMAIN}`);

function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function sign(secret, data) { return crypto.createHmac('sha256', secret).update(data).digest('base64url'); }

function makeToken(secret, perfil, nowMs) {
  const p = b64u(JSON.stringify({ u: perfil.user_id, v: perfil.sessao_versao, e: nowMs + SESSION_HOURS * 3600e3 }));
  return `${p}.${sign(secret, p)}`;
}
function readToken(secret, token, nowMs) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const [p, s] = token.split('.');
  if (!p || !s) return null;
  const expected = sign(secret, p);
  const a = Buffer.from(s), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
    return d.e > nowMs ? d : null;
  } catch { return null; }
}
function parseCookies(h) {
  const out = {};
  String(h || '').split(';').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) out[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); });
  return out;
}
function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

/** Senha provisória legível (sem 0/O/1/l/I), mostrada UMA vez à direção. */
function tempPassword() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', nums = '23456789', al = letras + nums;
  let s;
  do { s = ''; for (let i = 0; i < 12; i++) s += al[crypto.randomInt(al.length)]; } while (!/[0-9]/.test(s) || !/[a-zA-Z]/.test(s));
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}
function passwordError(pw, usuario) {
  if (typeof pw !== 'string' || pw.length < 10) return 'A senha precisa ter pelo menos 10 caracteres.';
  if (pw.length > 72) return 'A senha é longa demais (máximo 72 caracteres).';
  if (usuario && pw.toLowerCase().includes(String(usuario).split('@')[0].toLowerCase()) && usuario.length >= 4) return 'A senha não pode conter o nome de usuário.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use letras e números na senha.';
  return null;
}

function createCentral({ store, auth, secret, now = () => Date.now(), ipSalt = '' }) {
  const ipHash = (ip) => crypto.createHash('sha256').update(`${ipSalt}|${ip || ''}`).digest('hex').slice(0, 32);
  const publicPerfil = (p) => ({
    id: p.user_id, usuario: p.usuario, nome: p.nome, cargo: p.cargo, papel: p.papel, papelNome: PAPEIS[p.papel] || p.papel,
    ativo: p.ativo, trocarSenha: p.trocar_senha, ultimoLogin: p.ultimo_login || null,
  });
  const out = (status, json, extra) => ({ status, json, ...extra });
  const fail = (status, error) => out(status, { ok: false, error });

  async function sessionOf(headers) {
    const tok = parseCookies(headers.cookie)[COOKIE];
    const d = readToken(secret, tok, now());
    if (!d) return null;
    const perfil = await store.getPerfil(d.u);
    if (!perfil || !perfil.ativo || perfil.sessao_versao !== d.v) return null;
    return perfil;
  }

  /** Cria o primeiro usuário da Direção. Só funciona enquanto não existir NENHUM perfil. */
  async function bootstrap(body, ip) {
    if ((await store.countPerfis()) > 0) return fail(403, 'A configuração inicial já foi feita.');
    return createUserInternal({ usuario: body.usuario, nome: body.nome, cargo: body.cargo || 'Gestor', papel: 'direcao', senha: body.senha, trocarSenha: false }, null, ip);
  }

  async function createUserInternal(b, actor, ip) {
    const usuario = normUsuario(b.usuario);
    const nome = clean(b.nome, 100), cargo = clean(b.cargo, 60);
    if (usuario.length < 3) return fail(422, 'Informe um usuário (mínimo 3 caracteres, sem espaços).');
    if (nome.length < 2) return fail(422, 'Informe o nome da pessoa.');
    if (!PAPEIS[b.papel]) return fail(422, 'Perfil de acesso inválido.');
    if (await store.getPerfilByUsuario(usuario)) return fail(409, 'Já existe uma pessoa com esse usuário.');
    const gerada = !b.senha;
    const senha = b.senha || tempPassword();
    const pe = passwordError(senha, usuario);
    if (pe) return fail(422, pe);
    let id;
    try { id = await auth.createUser(toLoginEmail(usuario), senha); }
    catch (e) { return fail(502, 'Não foi possível criar o acesso agora. Tente novamente.'); }
    const perfil = await store.insertPerfil({
      user_id: id, usuario, nome, cargo: cargo || PAPEIS[b.papel], papel: b.papel, ativo: true,
      trocar_senha: b.trocarSenha !== false, sessao_versao: 1,
    });
    await store.audit({ user_id: actor ? actor.user_id : id, acao: actor ? 'usuario.criar' : 'bootstrap', detalhe: { usuario, papel: b.papel }, ip_hash: ipHash(ip) });
    return out(201, { ok: true, perfil: publicPerfil(perfil), senhaProvisoria: gerada ? senha : undefined });
  }

  async function login(body, ip) {
    const usuario = normUsuario(body && body.usuario);
    const senha = body && typeof body.senha === 'string' ? body.senha : '';
    const h = ipHash(ip);
    if ((await store.countFails(h, 15)) >= MAX_FAILS) return fail(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
    const generic = fail(401, 'Usuário ou senha incorretos.');
    if (!usuario || !senha) return generic;
    const perfil = await store.getPerfilByUsuario(usuario);
    let ok = null;
    try { ok = perfil ? await auth.verify(toLoginEmail(usuario), senha) : null; } catch { return fail(502, 'Serviço de acesso indisponível. Tente novamente.'); }
    if (!perfil || !ok || ok !== perfil.user_id || !perfil.ativo) {
      await store.audit({ user_id: perfil ? perfil.user_id : null, acao: 'login.falha', detalhe: { usuario: usuario.slice(0, 40) }, ip_hash: h });
      return generic;
    }
    await store.updatePerfil(perfil.user_id, { ultimo_login: new Date(now()).toISOString() });
    await store.audit({ user_id: perfil.user_id, acao: 'login.ok', detalhe: {}, ip_hash: h });
    return out(200, { ok: true, perfil: publicPerfil(perfil), destino: perfil.trocar_senha ? '/central/trocar-senha' : '/central' },
      { setCookie: cookieHeader(makeToken(secret, perfil, now()), SESSION_HOURS * 3600) });
  }

  async function changePassword(perfil, body, ip) {
    const atual = body && body.atual, nova = body && body.nova;
    const ok = await auth.verify(toLoginEmail(perfil.usuario), String(atual || ''));
    if (ok !== perfil.user_id) return fail(401, 'A senha atual não confere.');
    const pe = passwordError(nova, perfil.usuario);
    if (pe) return fail(422, pe);
    if (nova === atual) return fail(422, 'Escolha uma senha diferente da atual.');
    await auth.setPassword(perfil.user_id, nova);
    const novo = await store.updatePerfil(perfil.user_id, { trocar_senha: false, sessao_versao: perfil.sessao_versao + 1 });
    await store.audit({ user_id: perfil.user_id, acao: 'senha.trocar', detalhe: {}, ip_hash: ipHash(ip) });
    return out(200, { ok: true, perfil: publicPerfil(novo) }, { setCookie: cookieHeader(makeToken(secret, novo, now()), SESSION_HOURS * 3600) });
  }

  async function manageUsers(perfil, body, ip) {
    if (perfil.papel !== 'direcao') return fail(403, 'Apenas a Direção gerencia acessos.');
    const acao = body && body.acao;
    if (acao === 'criar') return createUserInternal({ ...body, senha: undefined, trocarSenha: true }, perfil, ip);
    const alvo = await store.getPerfil(clean(body && body.id, 64));
    if (!alvo) return fail(404, 'Pessoa não encontrada.');
    const ativos = (await store.listPerfis()).filter((p) => p.ativo && p.papel === 'direcao');
    const ultimaDirecao = alvo.ativo && alvo.papel === 'direcao' && ativos.length <= 1;
    if (acao === 'redefinir_senha') {
      const senha = tempPassword();
      await auth.setPassword(alvo.user_id, senha);
      await store.updatePerfil(alvo.user_id, { trocar_senha: true, sessao_versao: alvo.sessao_versao + 1 });
      await store.audit({ user_id: perfil.user_id, acao: 'senha.redefinir', detalhe: { alvo: alvo.usuario }, ip_hash: ipHash(ip) });
      return out(200, { ok: true, senhaProvisoria: senha });
    }
    if (acao === 'desativar' || acao === 'ativar') {
      if (acao === 'desativar' && (alvo.user_id === perfil.user_id || ultimaDirecao)) return fail(422, 'Não é possível desativar a si mesmo nem a última pessoa da Direção.');
      const n = await store.updatePerfil(alvo.user_id, { ativo: acao === 'ativar', sessao_versao: alvo.sessao_versao + 1 });
      await store.audit({ user_id: perfil.user_id, acao: `usuario.${acao}`, detalhe: { alvo: alvo.usuario }, ip_hash: ipHash(ip) });
      return out(200, { ok: true, perfil: publicPerfil(n) });
    }
    if (acao === 'mudar_perfil') {
      if (!PAPEIS[body.papel]) return fail(422, 'Perfil de acesso inválido.');
      if (alvo.papel === 'direcao' && body.papel !== 'direcao' && (alvo.user_id === perfil.user_id || ultimaDirecao)) return fail(422, 'Não é possível retirar a Direção de si mesmo nem da última pessoa da Direção.');
      const cargo = clean(body.cargo, 60) || alvo.cargo;
      const n = await store.updatePerfil(alvo.user_id, { papel: body.papel, cargo, sessao_versao: alvo.sessao_versao + 1 });
      await store.audit({ user_id: perfil.user_id, acao: 'usuario.perfil', detalhe: { alvo: alvo.usuario, papel: body.papel }, ip_hash: ipHash(ip) });
      return out(200, { ok: true, perfil: publicPerfil(n) });
    }
    return fail(400, 'Ação inválida.');
  }

  /** Plano Diretor Estratégico: conteúdo no banco, só para a Direção. */
  async function pde(perfil, method, body, ip) {
    if (perfil.papel !== 'direcao') return fail(403, 'O Plano Diretor é restrito à Direção.');
    if (method === 'GET') {
      const rows = new Map((await store.listPde()).map((r) => [r.id, r]));
      const itens = PDE_ITENS.map((i) => { const r = rows.get(i.id) || {}; return { id: i.id, cap: i.cap, titulo: i.titulo, status: r.status || 'sem texto', texto: r.texto || '', atualizadoEm: r.atualizado_em || null }; });
      return out(200, { ok: true, caps: PDE_CAPS, itens });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    const lista = body && body.acao === 'importar' ? (Array.isArray(body.itens) ? body.itens.slice(0, 50) : null) : body && body.acao === 'salvar' ? [body] : null;
    if (!lista) return fail(400, 'Ação inválida.');
    const rows = [];
    for (const it of lista) {
      const def = PDE_ITENS.find((i) => i.id === (it && it.id));
      if (!def) return fail(422, 'Item desconhecido do Plano Diretor.');
      const texto = typeof it.texto === 'string' ? it.texto.replace(/\r\n/g, '\n').slice(0, 30000) : '';
      let status = PDE_STATUS.includes(it.status) ? it.status : (texto ? 'rascunho' : 'sem texto');
      if (!texto) status = 'sem texto';
      rows.push({ id: def.id, status, texto, atualizado_em: new Date(now()).toISOString(), atualizado_por: perfil.user_id });
    }
    await store.upsertPde(rows);
    await store.audit({ user_id: perfil.user_id, acao: body.acao === 'importar' ? 'pde.importar' : 'pde.salvar', detalhe: { itens: rows.map((r) => r.id) }, ip_hash: ipHash(ip) });
    return out(200, { ok: true, salvos: rows.length });
  }

  /**
   * Entrada única. `req`: { method, route, headers, body, ip }.
   * Retorna { status, json, setCookie? } ou, para páginas, { page: 'index'|'login'|'trocar-senha'|'acessos' } / { redirect }.
   */
  async function handle(req) {
    const { method, route, headers = {}, body, ip } = req;
    // Proteção contra CSRF: POST só com JSON e, se houver Origin, do mesmo site.
    if (method === 'POST') {
      if (!String(headers['content-type'] || '').includes('application/json')) return fail(415, 'Requisição inválida.');
      const o = headers.origin;
      if (o && headers.host && new URL(o).host !== headers.host) return fail(403, 'Origem não permitida.');
    }
    if (route === 'login' && method === 'POST') return login(body, ip);
    if (route === 'bootstrap' && method === 'POST') return bootstrap(body || {}, ip);
    if (route === 'logout' && method === 'POST') {
      const p = await sessionOf(headers).catch(() => null);
      if (p) await store.audit({ user_id: p.user_id, acao: 'logout', detalhe: {}, ip_hash: ipHash(ip) });
      return out(200, { ok: true }, { setCookie: cookieHeader('', 0) });
    }
    if (route.startsWith('page_')) {
      const which = route.slice(5);
      if (which === 'login') return { page: 'login' };
      if (which === 'bootstrap') return (await store.countPerfis()) === 0 ? { page: 'bootstrap' } : { redirect: '/central/login' };
      const p = await sessionOf(headers);
      if (!p) return { redirect: '/central/login' };
      if (p.trocar_senha && which !== 'trocar-senha') return { redirect: '/central/trocar-senha' };
      if ((which === 'acessos' || which === 'planejamento' || which === 'conhecimento') && p.papel !== 'direcao') return { redirect: '/central' };
      return { page: which };
    }
    const p = await sessionOf(headers);
    if (!p) return fail(401, 'Sessão expirada. Entre novamente.');
    if (route === 'me' && method === 'GET') return out(200, { ok: true, perfil: publicPerfil(p), papeis: PAPEIS });
    if (route === 'trocar-senha' && method === 'POST') return changePassword(p, body, ip);
    if (p.trocar_senha) return fail(403, 'Troque a senha provisória para continuar.');
    if (route === 'pde') return pde(p, method, body, ip);
    if (route === 'usuarios' && method === 'GET') {
      if (p.papel !== 'direcao') return fail(403, 'Apenas a Direção gerencia acessos.');
      return out(200, { ok: true, usuarios: (await store.listPerfis()).map(publicPerfil), papeis: PAPEIS });
    }
    if (route === 'usuarios' && method === 'POST') return manageUsers(p, body, ip);
    return fail(404, 'Rota não encontrada.');
  }

  return { handle, sessionOf };
}

/* ---------- Supabase: tabelas central_* e Auth (server-side) ---------- */
function supabaseBackend(sb) {
  const url = () => sb.baseUrl();
  const hdr = () => ({ apikey: sb.serviceKey(), Authorization: `Bearer ${sb.serviceKey()}`, 'Content-Type': 'application/json' });
  async function authCall(path, method, body) {
    const r = await fetch(`${url()}/auth/v1/${path}`, { method, headers: hdr(), body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    const t = await r.text();
    return { status: r.status, data: t ? JSON.parse(t) : null };
  }
  const q = encodeURIComponent;
  const first = (rows) => (rows && rows[0]) || null;
  const store = {
    getPerfil: async (id) => (/^[0-9a-f-]{36}$/i.test(id) ? first(await sb.rest(`central_perfis?select=*&user_id=eq.${q(id)}&limit=1`)) : null),
    getPerfilByUsuario: async (u) => first(await sb.rest(`central_perfis?select=*&usuario=eq.${q(u)}&limit=1`)),
    countPerfis: async () => (await sb.rest('central_perfis?select=user_id&limit=1')).length,
    listPerfis: async () => sb.rest('central_perfis?select=*&order=criado_em.asc&limit=500'),
    insertPerfil: async (row) => first(await sb.rest('central_perfis', { method: 'POST', body: row, prefer: 'return=representation' })),
    updatePerfil: async (id, patch) => first(await sb.rest(`central_perfis?user_id=eq.${q(id)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' })),
    listPde: async () => sb.rest('central_pde_itens?select=*&limit=500'),
    upsertPde: async (rows) => sb.rest('central_pde_itens?on_conflict=id', { method: 'POST', body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }),
    audit: async (row) => { try { await sb.rest('central_auditoria', { method: 'POST', body: row, prefer: 'return=minimal' }); } catch (e) { console.error('[central] auditoria:', e.message); } },
    countFails: async (h, min) => (await sb.rest(`central_auditoria?select=id&acao=eq.login.falha&ip_hash=eq.${q(h)}&quando=gte.${q(new Date(Date.now() - min * 60000).toISOString())}&limit=50`)).length,
  };
  const authApi = {
    async createUser(email, password) {
      const r = await authCall('admin/users', 'POST', { email, password, email_confirm: true });
      if (r.status >= 300) throw new Error(`auth ${r.status}`);
      return r.data.id;
    },
    async setPassword(id, password) {
      const r = await authCall(`admin/users/${q(id)}`, 'PUT', { password });
      if (r.status >= 300) throw new Error(`auth ${r.status}`);
    },
    async verify(email, password) {
      const r = await authCall('token?grant_type=password', 'POST', { email, password });
      if (r.status === 400 || r.status === 401 || r.status === 422) return null;
      if (r.status >= 300) throw new Error(`auth ${r.status}`);
      return r.data && r.data.user ? r.data.user.id : null;
    },
  };
  return { store, auth: authApi };
}

module.exports = { PDE_ITENS, PDE_STATUS, createCentral, supabaseBackend, PAPEIS, normUsuario, toLoginEmail, passwordError, tempPassword, makeToken, readToken, COOKIE };
