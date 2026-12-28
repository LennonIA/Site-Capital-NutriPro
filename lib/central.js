/**
 * Central de Gestão Capital Nutri — login individual, sessão e gestão de acessos.
 * Sem dependências. A lógica recebe `store` (tabelas central_*) e `auth` (Supabase Auth) por injeção,
 * para poder ser testada sem rede. Segredos ficam só no servidor.
 */
'use strict';

const crypto = require('crypto');
const { comercialSupabase, makeComercial } = require('./comercial');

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
  { id: 'c2-1', cap: 2, titulo: 'Retrato atual da empresa' }, { id: 'c2-2', cap: 2, titulo: 'Matriz SWOT' },
  { id: 'c2-3', cap: 2, titulo: 'Estratégias cruzadas (TOWS)' }, { id: 'c2-4', cap: 2, titulo: 'Diagnóstico comercial e marketing' },
  { id: 'c2-5', cap: 2, titulo: 'Diagnóstico operacional e organizacional' }, { id: 'c2-6', cap: 2, titulo: 'Diagnóstico financeiro' },
  { id: 'c2-7', cap: 2, titulo: 'Priorização dos gargalos estratégicos' }, { id: 'c2-8', cap: 2, titulo: 'Organograma vigente e de evolução' },
  { id: 'c3-1', cap: 3, titulo: 'Metas de crescimento e trajetória 2027-2030' }, { id: 'c3-2', cap: 3, titulo: 'Metas de aquisição e retenção' },
  { id: 'c3-3', cap: 3, titulo: 'Canais de aquisição e argumentação comercial' }, { id: 'c3-4', cap: 3, titulo: 'CRM, acompanhamento e orçamento comercial' },
  { id: 'c3-5', cap: 3, titulo: 'Venda consultiva de gerenciamento' }, { id: 'c3-6', cap: 3, titulo: 'Objetivos operacionais' },
  { id: 'c3-7', cap: 3, titulo: 'Cronograma de implementação 2027 e manuais' }, { id: 'c3-8', cap: 3, titulo: 'Capacidade e liderança' },
  { id: 'c3-9', cap: 3, titulo: 'Implantação, qualidade e rotina de supervisão' }, { id: 'c3-10', cap: 3, titulo: 'Gerenciamento de produção: modelo em escala' },
  { id: 'c3-11', cap: 3, titulo: 'Fases, capacidade e metas do gerenciamento' }, { id: 'c3-12', cap: 3, titulo: 'Indicadores e decisões de escala' },
  { id: 'c3-13', cap: 3, titulo: 'Parecer de especialista: consistência, riscos e ajustes recomendados' },
];
const PDE_CAPS = { 1: 'Capítulo 1 — Identidade e direcionamento estratégico', 2: 'Capítulo 2 — Diagnóstico empresarial', 3: 'Capítulo 3 — Plano comercial e plano operacional' };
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
    ativo: p.ativo, trocarSenha: p.trocar_senha, ultimoLogin: p.ultimo_login || null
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

  /* ---------- Clientes, contratos e financeiro ---------- */
  const STATUS_CLIENTE = ['ativo', 'a iniciar', 'ex-cliente'];
  const VE_VALORES = (p) => p.papel === 'direcao' || p.papel === 'financeiro';
  const dataOk = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
  const numOk = (v, max = 10000000) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v; return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
  const intOk = (v, a, b) => (Number.isInteger(v) && v >= a && v <= b ? v : null);
  const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const compOk = (v) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? `${v}-01` : null);

  function contratoOut(c, ver) {
    if (!c) return null;
    const o = { contratante: c.contratante || '', vigenciaInicio: c.vigencia_inicio || null, vigenciaFim: c.vigencia_fim || null, renovacao: c.renovacao || '', visitas: c.visitas || '', avisoDias: c.aviso_dias == null ? null : c.aviso_dias, multa: c.multa || '', foro: c.foro || '', observacoes: c.observacoes || '' };
    if (ver) { o.valorMensal = c.valor_mensal == null ? null : Number(c.valor_mensal); o.diaPagamento = c.dia_pagamento == null ? null : c.dia_pagamento; }
    return o;
  }
  function contratoIn(c) {
    if (!c || typeof c !== 'object') return null;
    return {
      contratante: clean(c.contratante, 200), valor_mensal: numOk(c.valorMensal), dia_pagamento: intOk(c.diaPagamento, 1, 31),
      vigencia_inicio: dataOk(c.vigenciaInicio), vigencia_fim: dataOk(c.vigenciaFim), renovacao: clean(c.renovacao, 400), visitas: clean(c.visitas, 200),
      aviso_dias: intOk(c.avisoDias, 0, 365), multa: clean(c.multa, 400), foro: clean(c.foro, 120), observacoes: clean(c.observacoes, 2000),
    };
  }

  async function clientes(perfil, method, body, ip) {
    const ver = VE_VALORES(perfil);
    if (method === 'GET') {
      const [cls, cts, perfis] = await Promise.all([store.listClientes(), store.listContratos(), store.listPerfis()]);
      const nomes = new Map(perfis.map((x) => [x.user_id, x.nome]));
      const ct = new Map(cts.map((c) => [c.cliente_id, c]));
      let lista = cls;
      if (perfil.papel === 'nutricionista') lista = cls.filter((c) => c.nutricionista_id && c.nutricionista_id === perfil.user_id);
      const itens = lista.map((c) => ({
        id: c.id, nome: c.nome, razaoSocial: c.razao_social, cnpj: c.cnpj, cidade: c.cidade, status: c.status, inicio: c.inicio || null, fim: c.fim || null,
        nutricionistaId: c.nutricionista_id || null, nutricionista: c.nutricionista_id ? (nomes.get(c.nutricionista_id) || '—') : 'a definir', observacoes: c.observacoes || '',
        contrato: contratoOut(ct.get(c.id), ver),
      }));
      const nutris = perfil.papel === 'direcao' ? perfis.filter((x) => x.ativo && x.papel === 'nutricionista').map((x) => ({ id: x.user_id, nome: x.nome })) : [];
      return out(200, { ok: true, clientes: itens, nutricionistas: nutris, podeEditar: perfil.papel === 'direcao', veValores: ver });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    if (perfil.papel !== 'direcao') return fail(403, 'Apenas a Direção altera clientes e contratos.');
    const lista = body && body.acao === 'importar' ? (Array.isArray(body.clientes) ? body.clientes.slice(0, 200) : null) : body && body.acao === 'salvar' ? [body] : null;
    if (!lista) return fail(400, 'Ação inválida.');
    const perfis = await store.listPerfis();
    const existentes = new Map((await store.listClientes()).map((c) => [c.id, c]));
    const ids = [];
    for (const it of lista) {
      const nome = clean(it && it.nome, 120);
      if (!nome) return fail(422, 'Todo cliente precisa de nome.');
      const id = clean(it.id, 60) ? slug(it.id) : slug(nome);
      if (!id) return fail(422, 'Nome inválido.');
      const status = STATUS_CLIENTE.includes(it.status) ? it.status : 'ativo';
      let nutri = null;
      if (it.nutricionistaId) { const x = perfis.find((q) => q.user_id === it.nutricionistaId && q.papel === 'nutricionista'); if (!x) return fail(422, 'Nutricionista não encontrada.'); nutri = x.user_id; }
      else if (it.nutricionistaUsuario) { const x = perfis.find((q) => q.usuario === normUsuario(it.nutricionistaUsuario) && q.papel === 'nutricionista'); nutri = x ? x.user_id : null; }
      else if (existentes.has(id) && !('nutricionistaId' in it)) nutri = existentes.get(id).nutricionista_id || null;
      const row = {
        id, nome, razao_social: clean(it.razaoSocial, 200), cnpj: clean(it.cnpj, 30), cidade: clean(it.cidade, 80), status, inicio: dataOk(it.inicio), fim: dataOk(it.fim),
        nutricionista_id: nutri, observacoes: clean(it.observacoes, 2000), atualizado_em: new Date(now()).toISOString(), atualizado_por: perfil.user_id,
      };
      await store.upsertCliente(row);
      const c = contratoIn(it.contrato);
      if (c) await store.upsertContrato({ cliente_id: id, ...c, atualizado_em: row.atualizado_em });
      ids.push(id);
    }
    await store.audit({ user_id: perfil.user_id, acao: body.acao === 'importar' ? 'clientes.importar' : 'clientes.salvar', detalhe: { clientes: ids }, ip_hash: ipHash(ip) });
    return out(200, { ok: true, salvos: ids.length });
  }

  /** Lançamento manual (adicionar, corrigir, excluir). Corrigir uma linha importada a torna "manual": a próxima importação não a apaga. */
  async function lancamento(perfil, b, ip) {
    const tipo = b.tipo === 'receita' ? 'receita' : b.tipo === 'despesa' ? 'despesa' : null;
    if (!tipo) return fail(422, 'Tipo inválido.');
    const T = tipo === 'receita' ? { ins: store.insertReceita, upd: store.updateReceita, del: store.deleteReceita } : { ins: store.insertDespesa, upd: store.updateDespesa, del: store.deleteDespesa };
    const id = Number.isInteger(b.id) && b.id > 0 ? b.id : null;
    if (b.acao === 'excluir') {
      if (!id) return fail(422, 'Lançamento inválido.');
      await T.del(id);
      await store.audit({ user_id: perfil.user_id, acao: `financeiro.excluir.${tipo}`, detalhe: { id }, ip_hash: ipHash(ip) });
      return out(200, { ok: true });
    }
    const competencia = compOk(b.competencia), valor = numOk(b.valor);
    if (!competencia || valor == null) return fail(422, 'Informe o mês (AAAA-MM) e um valor válido.');
    let row;
    if (tipo === 'receita') {
      const cliente = clean(b.cliente, 120);
      if (!cliente) return fail(422, 'Informe o cliente.');
      row = { competencia, cliente_id: slug(b.clienteId || cliente) || null, cliente_nome: cliente, descricao: clean(b.descricao, 200), valor, pago: b.pago !== false, origem: 'manual' };
    } else {
      row = { competencia, categoria: clean(b.categoria, 80), descricao: clean(b.descricao, 200), valor, origem: 'manual' };
      if (!row.descricao && !row.categoria) return fail(422, 'Informe a descrição da despesa.');
    }
    if (b.acao === 'editar') { if (!id) return fail(422, 'Lançamento inválido.'); await T.upd(id, row); } else await T.ins(row);
    await store.audit({ user_id: perfil.user_id, acao: `financeiro.${b.acao}.${tipo}`, detalhe: { id, competencia: b.competencia, valor }, ip_hash: ipHash(ip) });
    return out(200, { ok: true });
  }

  /* ---------- Agenda: compromissos e tarefas da semana (base também para as futuras visitas técnicas) ---------- */
  const TIPOS_AGENDA = ['tarefa', 'reunião', 'visita', 'outro'], STATUS_AGENDA = ['a fazer', 'feito', 'cancelado'];
  const horaOk = (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  const hhmm = (v) => (v ? String(v).slice(0, 5) : '');
  const iso = (d) => d.toISOString().slice(0, 10);
  const GESTOR = (perfil) => perfil.papel === 'direcao' || perfil.papel === 'coordenacao';


  async function agenda(perfil, method, body, ip) {
    const gestor = GESTOR(perfil);
    if (method === 'GET') {
      const hoje = new Date(now());
      const de = iso(new Date(hoje.getTime() - 60 * 864e5)), ate = iso(new Date(hoje.getTime() + 365 * 864e5));
      const [itens, perfis, cls] = await Promise.all([store.listAgenda(de, ate), store.listPerfis(), store.listClientes()]);
      const nomes = new Map(perfis.map((x) => [x.user_id, x.nome]));
      const cn = new Map(cls.map((c) => [c.id, c.nome]));
      const meus = (i) => i.responsavel_id === perfil.user_id || i.criado_por === perfil.user_id;
      const lista = itens.filter((i) => gestor || meus(i)).map((i) => ({
        id: i.id, titulo: i.titulo, descricao: i.descricao || '', tipo: i.tipo, data: i.data, horaInicio: hhmm(i.hora_inicio), horaFim: hhmm(i.hora_fim),
        responsavelId: i.responsavel_id, responsavel: nomes.get(i.responsavel_id) || '—', clienteId: i.cliente_id || null, cliente: i.cliente_id ? (cn.get(i.cliente_id) || i.cliente_id) : '',
        status: i.status, editavel: gestor || meus(i),
      }));
      let clientesSel = cls.filter((c) => c.status !== 'ex-cliente');
      if (perfil.papel === 'nutricionista') clientesSel = clientesSel.filter((c) => c.nutricionista_id === perfil.user_id);
      const pessoas = gestor ? perfis.filter((x) => x.ativo).map((x) => ({ id: x.user_id, nome: x.nome })) : [{ id: perfil.user_id, nome: perfil.nome }];
      return out(200, { ok: true, itens: lista, pessoas, clientes: clientesSel.map((c) => ({ id: c.id, nome: c.nome })), eu: perfil.user_id, gestor });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    const b = body || {};
    const id = Number.isInteger(b.id) && b.id > 0 ? b.id : null;
    const atual = id ? await store.getAgenda(id) : null;
    if (b.acao !== 'criar' && !atual) return fail(404, 'Compromisso não encontrado.');
    if (atual && !(gestor || atual.responsavel_id === perfil.user_id || atual.criado_por === perfil.user_id)) return fail(403, 'Você só altera os seus compromissos.');
    if (b.acao === 'excluir') {
      await store.deleteAgenda(id);
      await store.audit({ user_id: perfil.user_id, acao: 'agenda.excluir', detalhe: { id }, ip_hash: ipHash(ip) });
      return out(200, { ok: true });
    }
    if (b.acao === 'status') {
      if (!STATUS_AGENDA.includes(b.status)) return fail(422, 'Situação inválida.');
      await store.updateAgenda(id, { status: b.status, atualizado_em: new Date(now()).toISOString() });
      await store.audit({ user_id: perfil.user_id, acao: 'agenda.status', detalhe: { id, status: b.status }, ip_hash: ipHash(ip) });
      return out(200, { ok: true });
    }
    if (b.acao !== 'criar' && b.acao !== 'editar') return fail(400, 'Ação inválida.');
    const titulo = clean(b.titulo, 160), data = dataOk(b.data);
    if (!titulo) return fail(422, 'Informe o título.');
    if (!data) return fail(422, 'Informe a data.');
    const hi = b.horaInicio ? horaOk(b.horaInicio) : null, hf = b.horaFim ? horaOk(b.horaFim) : null;
    if ((b.horaInicio && !hi) || (b.horaFim && !hf)) return fail(422, 'Horário inválido (use HH:MM).');
    if (hf && !hi) return fail(422, 'Informe também o horário de início.');
    if (hi && hf && hf <= hi) return fail(422, 'O fim precisa ser depois do início.');
    let resp = perfil.user_id;
    if (gestor && b.responsavelId) resp = b.responsavelId;
    else if (!gestor && atual) resp = atual.responsavel_id === perfil.user_id ? perfil.user_id : atual.responsavel_id;
    const perfis = await store.listPerfis();
    const alvo = perfis.find((x) => x.user_id === resp && x.ativo);
    if (!alvo) return fail(422, 'Responsável não encontrado.');
    let cliente = null;
    if (b.clienteId) {
      const c = (await store.listClientes()).find((x) => x.id === b.clienteId);
      if (!c) return fail(422, 'Cliente não encontrado.');
      if (perfil.papel === 'nutricionista' && c.nutricionista_id !== perfil.user_id) return fail(403, 'Este cliente não está na sua carteira.');
      cliente = c.id;
    }
    const tipo = TIPOS_AGENDA.includes(b.tipo) ? b.tipo : 'tarefa';
    const status = STATUS_AGENDA.includes(b.status) ? b.status : (atual ? atual.status : 'a fazer');
    const row = { titulo, descricao: clean(b.descricao, 2000), tipo, data, hora_inicio: hi, hora_fim: hf, responsavel_id: resp, cliente_id: cliente, status, atualizado_em: new Date(now()).toISOString() };
    // aviso (não bloqueia): outro compromisso com horário sobreposto para o mesmo responsável no mesmo dia
    let avisos = [];
    if (hi && status !== 'cancelado') {
      const fimR = hf || hi;
      const doDia = (await store.listAgenda(data, data)).filter((x) => x.responsavel_id === resp && x.status !== 'cancelado' && x.hora_inicio && (!id || x.id !== id));
      avisos = doDia.filter((x) => { const a = hhmm(x.hora_inicio), z = hhmm(x.hora_fim) || a; return hf && z !== a ? a < fimR && hi < z : a <= fimR && hi <= z; }).map((x) => `Sobrepõe "${x.titulo}" às ${hhmm(x.hora_inicio)}.`);
    }
    if (b.acao === 'editar') await store.updateAgenda(id, row); else await store.insertAgenda({ ...row, criado_por: perfil.user_id });
    await store.audit({ user_id: perfil.user_id, acao: `agenda.${b.acao}`, detalhe: { id, data, tipo }, ip_hash: ipHash(ip) });
    return out(200, { ok: true, avisos });
  }

  /** Dados reais do painel executivo. Valores só para Direção/Financeiro. */
  async function painel(perfil) {
    const ver = VE_VALORES(perfil);
    const [cls, cts, perfis] = await Promise.all([store.listClientes(), store.listContratos(), store.listPerfis()]);
    const nomes = new Map(perfis.map((x) => [x.user_id, x.nome]));
    const ct = new Map(cts.map((c) => [c.cliente_id, c]));
    let lista = cls.filter((c) => c.status !== 'ex-cliente');
    if (perfil.papel === 'nutricionista') lista = lista.filter((c) => c.nutricionista_id && c.nutricionista_id === perfil.user_id);
    const clientes = lista.map((c) => { const k = ct.get(c.id); return { id: c.id, nome: c.nome, cidade: c.cidade || '', status: c.status, inicio: c.inicio || null, resp: c.nutricionista_id ? (nomes.get(c.nutricionista_id) || '—') : 'a definir', contrato: k ? { valor: ver && k.valor_mensal != null ? Number(k.valor_mensal) : null, vigenciaFim: k.vigencia_fim || null, renovacao: k.renovacao || '' } : null }; });
    const res = { ok: true, nome: perfil.nome, papel: perfil.papel, veValores: ver, clientes, meses: null };
    if (ver) {
      const [rec, des] = await Promise.all([store.listReceitas(), store.listDespesas()]);
      const m = {};
      const at = (c) => m[c] || (m[c] = { competencia: c, recebido: 0, saidas: 0, areceber: 0 });
      rec.forEach((r) => { const x = at(String(r.competencia).slice(0, 7)); if (r.pago !== false) x.recebido += Number(r.valor); else x.areceber += Number(r.valor); });
      des.forEach((r) => { at(String(r.competencia).slice(0, 7)).saidas += Number(r.valor); });
      res.meses = Object.values(m).sort((a, b) => (a.competencia < b.competencia ? -1 : 1)).map((x) => ({ ...x, recebido: Math.round(x.recebido * 100) / 100, saidas: Math.round(x.saidas * 100) / 100, areceber: Math.round(x.areceber * 100) / 100 }));
    }
    return out(200, res);
  }

  /* ---------- Visitas técnicas: agendar (usa a Agenda), registrar com relato e evidência, acompanhar o cumprimento ---------- */
  async function visitas(perfil, method, body, ip) {
    const gestor = GESTOR(perfil);
    const meus = (i) => i.responsavel_id === perfil.user_id || i.criado_por === perfil.user_id;
    if (method === 'GET') {
      const hoje = new Date(now() - 3 * 3600e3);
      const de = iso(new Date(hoje.getTime() - 120 * 864e5)), ate = iso(new Date(hoje.getTime() + 120 * 864e5));
      const [itens, perfis, cls, contratos] = await Promise.all([store.listAgenda(de, ate), store.listPerfis(), store.listClientes(), store.listContratos()]);
      const nomes = new Map(perfis.map((x) => [x.user_id, x.nome])), cn = new Map(cls.map((c) => [c.id, c.nome])), combinado = new Map(contratos.map((c) => [c.cliente_id, c.visitas || '']));
      const lista = itens.filter((i) => i.tipo === 'visita' && (gestor || meus(i))).map((i) => ({
        id: i.id, data: i.data, horaInicio: hhmm(i.hora_inicio), horaFim: hhmm(i.hora_fim), responsavelId: i.responsavel_id, responsavel: nomes.get(i.responsavel_id) || '—',
        clienteId: i.cliente_id || null, cliente: i.cliente_id ? (cn.get(i.cliente_id) || i.cliente_id) : '', status: i.status, descricao: i.descricao || '',
        relato: i.relato || '', evidencia: i.evidencia || '', motivo: i.motivo || '', concluidaEm: i.concluida_em || null, editavel: gestor || meus(i),
      }));
      let cs = cls.filter((c) => c.status !== 'ex-cliente');
      if (perfil.papel === 'nutricionista') cs = cs.filter((c) => c.nutricionista_id === perfil.user_id);
      const pessoas = gestor ? perfis.filter((x) => x.ativo).map((x) => ({ id: x.user_id, nome: x.nome })) : [{ id: perfil.user_id, nome: perfil.nome }];
      return out(200, { ok: true, hoje: iso(hoje), meta: 98, visitas: lista, clientes: cs.map((c) => ({ id: c.id, nome: c.nome, nutricionista: nomes.get(c.nutricionista_id) || '', combinado: combinado.get(c.id) || '' })), pessoas, eu: perfil.user_id, gestor });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    const b = body || {};
    if (b.acao === 'agendar') {
      const cl = (await store.listClientes()).find((c) => c.id === clean(b.clienteId, 60));
      if (!cl) return fail(422, 'Escolha o cliente da visita.');
      return agenda(perfil, 'POST', { acao: 'criar', tipo: 'visita', titulo: `Visita técnica — ${cl.nome}`, clienteId: cl.id, data: b.data, horaInicio: b.horaInicio, horaFim: b.horaFim, responsavelId: b.responsavelId, descricao: b.descricao }, ip);
    }
    const id = Number.isInteger(b.id) && b.id > 0 ? b.id : null;
    const v = id ? await store.getAgenda(id) : null;
    if (!v || v.tipo !== 'visita') return fail(404, 'Visita não encontrada.');
    if (!gestor && !meus(v)) return fail(403, 'Você só registra as suas próprias visitas.');
    let patch;
    if (b.acao === 'registrar') {
      if (b.resultado === 'realizada') {
        const relato = clean(b.relato, 3000), evidencia = clean(b.evidencia, 600);
        if (relato.length < 20) return fail(422, 'Descreva o que foi feito na visita (mínimo de 20 caracteres).');
        if (evidencia.length < 5) return fail(422, 'Informe a evidência da visita (fotos, caderno de ocorrências, registro com o responsável etc.).');
        patch = { status: 'feito', relato, evidencia, motivo: null, concluida_em: new Date(now()).toISOString(), concluida_por: perfil.user_id };
      } else if (b.resultado === 'nao_realizada') {
        const motivo = clean(b.motivo, 600);
        if (motivo.length < 5) return fail(422, 'Informe o motivo de a visita não ter sido realizada.');
        patch = { status: 'cancelado', relato: null, evidencia: null, motivo, concluida_em: new Date(now()).toISOString(), concluida_por: perfil.user_id };
      } else return fail(422, 'Resultado inválido.');
    } else if (b.acao === 'reabrir') {
      patch = { status: 'a fazer', relato: null, evidencia: null, motivo: null, concluida_em: null, concluida_por: null };
    } else return fail(400, 'Ação inválida.');
    try { await store.updateAgenda(id, { ...patch, atualizado_em: new Date(now()).toISOString() }); }
    catch { return fail(500, 'Não foi possível salvar. Confirme se o SQL das visitas técnicas foi executado no Supabase.'); }
    await store.audit({ user_id: perfil.user_id, acao: `visita.${b.acao}`, detalhe: { id, resultado: b.resultado || null }, ip_hash: ipHash(ip) });
    return out(200, { ok: true });
  }

  const comercial = makeComercial({ store, out, fail, clean, ipHash, now, dataOk, slug });

  async function financeiro(perfil, method, body, ip) {
    if (!VE_VALORES(perfil)) return fail(403, 'O financeiro é restrito à Direção e ao Financeiro.');
    if (method === 'GET') {
      const [rec, des] = await Promise.all([store.listReceitas(), store.listDespesas()]);
      const m = (d) => String(d).slice(0, 7);
      return out(200, {
        ok: true, podeEditar: perfil.papel === 'direcao',
        receitas: rec.map((r) => ({ id: r.id, competencia: m(r.competencia), clienteId: r.cliente_id || null, cliente: r.cliente_nome, descricao: r.descricao || '', valor: Number(r.valor), pago: r.pago !== false })),
        despesas: des.map((r) => ({ id: r.id, competencia: m(r.competencia), categoria: r.categoria || '', descricao: r.descricao || '', valor: Number(r.valor) })),
      });
    }
    if (method !== 'POST') return fail(405, 'Método não permitido.');
    if (perfil.papel !== 'direcao') return fail(403, 'Apenas a Direção importa lançamentos.');
    if (body && ['lancar', 'editar', 'excluir'].includes(body.acao)) return lancamento(perfil, body, ip);
    if (!body || body.acao !== 'importar') return fail(400, 'Ação inválida.');
    const receitas = [], despesas = [];
    for (const r of (Array.isArray(body.receitas) ? body.receitas.slice(0, 5000) : [])) {
      const competencia = compOk(r && r.competencia), valor = numOk(r && r.valor), cliente = clean(r && r.cliente, 120);
      if (!competencia || valor == null || !cliente) return fail(422, 'Receita inválida (competência AAAA-MM, valor e cliente são obrigatórios).');
      receitas.push({ competencia, cliente_id: slug(r.clienteId || cliente) || null, cliente_nome: cliente, descricao: clean(r.descricao, 200), valor, pago: r.pago !== false, origem: 'importacao' });
    }
    for (const r of (Array.isArray(body.despesas) ? body.despesas.slice(0, 5000) : [])) {
      const competencia = compOk(r && r.competencia), valor = numOk(r && r.valor);
      if (!competencia || valor == null) return fail(422, 'Despesa inválida (competência AAAA-MM e valor são obrigatórios).');
      despesas.push({ competencia, categoria: clean(r.categoria, 80), descricao: clean(r.descricao, 200), valor, origem: 'importacao' });
    }
    if (!receitas.length && !despesas.length) return fail(422, 'O arquivo não tem lançamentos.');
    // a importação substitui só o que veio de importação anterior; lançamentos manuais ficam intactos
    if (receitas.length) await store.replaceReceitas(receitas);
    if (despesas.length) await store.replaceDespesas(despesas);
    await store.audit({ user_id: perfil.user_id, acao: 'financeiro.importar', detalhe: { receitas: receitas.length, despesas: despesas.length }, ip_hash: ipHash(ip) });
    return out(200, { ok: true, receitas: receitas.length, despesas: despesas.length });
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
      if (which === 'comercial' && !comercial.pode(p)) return { redirect: '/central' };
      if (which === 'financeiro' && p.papel !== 'direcao' && p.papel !== 'financeiro') return { redirect: '/central' };
      return { page: which };
    }
    const p = await sessionOf(headers);
    if (!p) return fail(401, 'Sessão expirada. Entre novamente.');
    if (route === 'me' && method === 'GET') return out(200, { ok: true, perfil: publicPerfil(p), papeis: PAPEIS });
    if (route === 'trocar-senha' && method === 'POST') return changePassword(p, body, ip);
    if (p.trocar_senha) return fail(403, 'Troque a senha provisória para continuar.');
    if (route === 'pde') return pde(p, method, body, ip);
    if (route === 'clientes') return clientes(p, method, body, ip);
    if (route === 'financeiro') return financeiro(p, method, body, ip);
    if (route === 'agenda') return agenda(p, method, body, ip);
    if (route === 'visitas') return visitas(p, method, body, ip);
    if (route === 'comercial') return comercial.handle(p, method, body, ip);
    if (route === 'painel' && method === 'GET') return painel(p);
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
    listClientes: async () => sb.rest('central_clientes?select=*&order=nome.asc&limit=1000'),
    upsertCliente: async (row) => sb.rest('central_clientes?on_conflict=id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=minimal' }),
    listContratos: async () => sb.rest('central_contratos?select=*&limit=1000'),
    upsertContrato: async (row) => sb.rest('central_contratos?on_conflict=cliente_id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=minimal' }),
    listReceitas: async () => sb.rest('central_receitas?select=*&order=competencia.asc&limit=20000'),
    replaceReceitas: async (rows) => { await sb.rest('central_receitas?origem=eq.importacao', { method: 'DELETE', prefer: 'return=minimal' }); await sb.rest('central_receitas', { method: 'POST', body: rows, prefer: 'return=minimal' }); },
    listDespesas: async () => sb.rest('central_despesas?select=*&order=competencia.asc&limit=20000'),
    replaceDespesas: async (rows) => { await sb.rest('central_despesas?origem=eq.importacao', { method: 'DELETE', prefer: 'return=minimal' }); await sb.rest('central_despesas', { method: 'POST', body: rows, prefer: 'return=minimal' }); },
    listAgenda: async (de, ate) => sb.rest(`central_agenda?select=*&data=gte.${q(de)}&data=lte.${q(ate)}&order=data.asc,hora_inicio.asc&limit=3000`),
    getAgenda: async (id) => first(await sb.rest(`central_agenda?select=*&id=eq.${Number(id)}&limit=1`)),
    insertAgenda: async (row) => sb.rest('central_agenda', { method: 'POST', body: row, prefer: 'return=minimal' }),
    updateAgenda: async (id, row) => sb.rest(`central_agenda?id=eq.${Number(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    deleteAgenda: async (id) => sb.rest(`central_agenda?id=eq.${Number(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
    insertReceita: async (row) => sb.rest('central_receitas', { method: 'POST', body: row, prefer: 'return=minimal' }),
    updateReceita: async (id, row) => sb.rest(`central_receitas?id=eq.${Number(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    deleteReceita: async (id) => sb.rest(`central_receitas?id=eq.${Number(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
    insertDespesa: async (row) => sb.rest('central_despesas', { method: 'POST', body: row, prefer: 'return=minimal' }),
    updateDespesa: async (id, row) => sb.rest(`central_despesas?id=eq.${Number(id)}`, { method: 'PATCH', body: row, prefer: 'return=minimal' }),
    deleteDespesa: async (id) => sb.rest(`central_despesas?id=eq.${Number(id)}`, { method: 'DELETE', prefer: 'return=minimal' }),
    audit: async (row) => { try { await sb.rest('central_auditoria', { method: 'POST', body: row, prefer: 'return=minimal' }); } catch (e) { console.error('[central] auditoria:', e.message); } },
    countFails: async (h, min) => (await sb.rest(`central_auditoria?select=id&acao=eq.login.falha&ip_hash=eq.${q(h)}&quando=gte.${q(new Date(Date.now() - min * 60000).toISOString())}&limit=50`)).length,
  };
  Object.assign(store, comercialSupabase(sb));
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
