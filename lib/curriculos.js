/**
 * Banco de currículos — regras puras (sem rede): validação, checagem de arquivo,
 * normalização de profissões, busca em linguagem natural, mensagens e CSV.
 * Fase 1: o sistema NÃO lê o conteúdo do arquivo; classifica pelo que o candidato preenche.
 */
'use strict';

const crypto = require('crypto');
const PROF = require('./profissoes.json');

const STATUSES = ['novo', 'em análise', 'entrevista', 'banco de talentos', 'contratado', 'descartado'];
const MAX_FILE = 3 * 1024 * 1024;
const TERMO_VERSAO = '2026-12-v2'; // mudar quando o texto de public/termo-curriculo.html mudar

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const stem = (w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w.replace(/s$/, ''));
const stemPhrase = (s) => norm(s).split(' ').map(stem).join(' ');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------------- profissões ---------------- */
const ROLE_INDEX = new Map(); // frase normalizada/stem -> nome canônico
for (const r of PROF.roles) ROLE_INDEX.set(stemPhrase(r), r);
for (const [a, r] of Object.entries(PROF.aliases)) if (!ROLE_INDEX.has(stemPhrase(a))) ROLE_INDEX.set(stemPhrase(a), r);
// feminino comum: "padeira" -> "padeiro", "confeiteira" -> "confeiteiro"
function femToMasc(p) { return p.replace(/a\b/g, 'o'); }

function canonRole(text) {
  const t = str(text, 60);
  if (!t) return '';
  const k = stemPhrase(t);
  if (ROLE_INDEX.has(k)) return ROLE_INDEX.get(k);
  const m = femToMasc(k);
  if (ROLE_INDEX.has(m)) return ROLE_INDEX.get(m);
  return t.charAt(0).toUpperCase() + t.slice(1); // profissão fora do catálogo: guarda como digitado
}

/* ---------------- validação ---------------- */
function digits(s) { return String(s || '').replace(/\D/g, ''); }

const REGIOES = require('./regioes.json');
const RA_MAP = new Map([...REGIOES.df.map((n) => [norm(n), n]), ...Object.entries(REGIOES.aliasesDf).map(([a, n]) => [norm(a), n])]);
function canonRA(s) { return RA_MAP.get(norm(s)) || null; }

function validateCandidate(b) {
  const errors = {};
  const nome = str(b.nome, 100);
  if (nome.length < 3 || !/\s/.test(nome.trim())) errors.nome = 'Informe nome e sobrenome.';
  let wpp = digits(b.whatsapp);
  if (wpp.startsWith('55') && wpp.length > 11) wpp = wpp.slice(2);
  if (!/^[1-9]\d9?\d{8}$/.test(wpp) || (wpp.length === 11 && wpp[2] !== '9')) errors.whatsapp = 'Informe um WhatsApp válido com DDD.';
  const email = str(b.email, 120).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'E-mail inválido.';
  let cidade = str(b.cidade, 80);
  if (!cidade) errors.cidade = 'Informe onde você mora.';
  const uf = str(b.uf, 2).toUpperCase();
  if (uf && !/^[A-Z]{2}$/.test(uf)) errors.uf = 'UF inválida.';
  if (cidade && uf === 'DF') {
    const ra = canonRA(cidade);
    if (ra) cidade = ra; else errors.cidade = 'Escolha a região administrativa onde você mora (ex.: Taguatinga, Ceilândia, Plano Piloto).';
  }

  const raw = Array.isArray(b.cargos) ? b.cargos : String(b.cargos || '').split(/[,;\n]/);
  const cargos = [...new Set(raw.map(canonRole).filter(Boolean))].slice(0, 6);
  if (!cargos.length) errors.cargos = 'Diga a função que você procura (ex.: Padeiro).';

  let anos = null;
  if (b.anos !== undefined && b.anos !== '' && b.anos !== null) {
    anos = Number(b.anos);
    if (!Number.isInteger(anos) || anos < 0 || anos > 60) errors.anos = 'Anos de experiência inválido.';
  }
  if (b.maiorIdade !== true) errors.maiorIdade = 'Este cadastro é só para maiores de 18 anos.';
  if (b.consentimento !== true) errors.consentimento = 'É necessário concordar com o Termo de Consentimento para participar.';

  const cand = {
    nome, whatsapp: wpp, email, cidade, uf, cargos, anos,
    empresas: str(b.empresas, 400), resumo: str(b.resumo, 1200),
    imediato: b.imediato === true, temporario: b.temporario === true, banco_talentos: b.bancoTalentos === true,
  };
  return { cand, errors };
}

/* ---------------- arquivo ---------------- */
function zipNames(buf) {
  // lê o diretório central (assinatura PK\x01\x02) e soma os tamanhos descompactados
  const names = []; let total = 0;
  for (let i = 0; i + 46 < buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 1 && buf[i + 3] === 2) {
      const usize = buf.readUInt32LE(i + 24), n = buf.readUInt16LE(i + 28), m = buf.readUInt16LE(i + 30), k = buf.readUInt16LE(i + 32);
      if (i + 46 + n > buf.length) break;
      names.push(buf.toString('utf8', i + 46, i + 46 + n)); total += usize;
      i += 45 + n + m + k;
    }
  }
  return { names, total };
}

/** Confere o conteúdo real do arquivo (não confia na extensão enviada). */
function checkFile(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) return { error: 'Arquivo vazio.' };
  if (buf.length > MAX_FILE) return { error: 'O arquivo passa de 3 MB. Envie um PDF menor ou uma foto.' };
  const head = buf.subarray(0, 8);
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') {
    if (!buf.subarray(-1100).toString('latin1').includes('%%EOF')) return { error: 'PDF incompleto ou corrompido.' };
    if (/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|RichMedia|XFA)\b/.test(buf.toString('latin1'))) return { error: 'Este PDF contém recursos não permitidos. Salve novamente como PDF simples.' };
    return { ext: 'pdf', mime: 'application/pdf' };
  }
  if (head[0] === 0x89 && head.subarray(1, 4).toString('latin1') === 'PNG') {
    if (!buf.subarray(-12).toString('latin1').includes('IEND')) return { error: 'Imagem incompleta.' };
    return { ext: 'png', mime: 'image/png' };
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) return { error: 'Imagem incompleta.' };
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4) {
    const { names, total } = zipNames(buf);
    if (!names.includes('word/document.xml') || !names.includes('[Content_Types].xml')) return { error: 'Formato não aceito. Use PDF, DOCX ou foto.' };
    if (names.some((n) => /vbaProject|embeddings\/|\.(exe|dll|bat|cmd|js|vbs|ps1)$/i.test(n))) return { error: 'Este documento contém recursos não permitidos. Salve novamente como PDF.' };
    if (total > 40 * 1024 * 1024) return { error: 'Documento inválido.' };
    return { ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }
  return { error: 'Formato não aceito. Use PDF, DOCX, JPG ou PNG.' };
}

function newId() {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `CV-${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/** Linha pronta para gravar (snake_case, igual à tabela). */
function buildRow(cand, file, ipHash, now = new Date()) {
  const id = newId();
  const months = cand.banco_talentos ? 24 : 12;
  const exp = new Date(now); exp.setMonth(exp.getMonth() + months);
  return {
    id, criado_em: now.toISOString(), atualizado_em: null, expira_em: exp.toISOString(), status: 'novo',
    nome: cand.nome, whatsapp: cand.whatsapp, email: cand.email || null, cidade: cand.cidade, uf: cand.uf || null,
    cargos: cand.cargos, anos: cand.anos, empresas: cand.empresas || null, resumo: cand.resumo || null,
    imediato: cand.imediato, temporario: cand.temporario, banco_talentos: cand.banco_talentos,
    arquivo_path: file ? `${id}.${file.ext}` : null, arquivo_nome: file ? `curriculo-${id}.${file.ext}` : null, arquivo_tipo: file ? file.mime : null,
    notas: '', ip_hash: ipHash,
    termo_versao: TERMO_VERSAO, consentimento_em: now.toISOString(),
  };
}

function validatePatch(b) {
  const patch = { atualizado_em: new Date().toISOString() };
  if (b.status !== undefined) { if (!STATUSES.includes(b.status)) return { error: 'Status inválido.' }; patch.status = b.status; }
  if (b.notas !== undefined) { if (typeof b.notas !== 'string' || b.notas.length > 3000) return { error: 'Notas inválidas.' }; patch.notas = b.notas; }
  return { patch };
}

/* ---------------- busca em linguagem natural ---------------- */
const SENSITIVE = /\b(idade|jovem|velho|idoso|solteir\w*|casad\w*|gravid\w*|filhos?|raca|cor|negr\w*|branc\w*|religi\w*|evangelic\w*|catolic\w*|deficien\w*|sexo|mulher(es)?|homem|homens|feminin\w*|masculin\w*|orientacao|gay|lesbic\w*)\b/;
const SEGMENTS = { padaria: 'padaria', restaurante: 'restaurante', supermercado: 'supermercado', industria: 'industria', lanchonete: 'lanchonete', hotel: 'hotel', confeitaria: 'confeitaria', pizzaria: 'pizzaria', hamburgueria: 'hamburgueria' };
const STOP = new Set('de da do das dos em com que para por e ou um uma uns umas no na nos nas ao a o as os me mim busco buscar preciso procuro quero ter tem tenha anos ano experiencia experiente disponivel imediato imediata temporario temporaria mais pelo pelos pela pelas'.split(' '));

function parseQuery(q) {
  const text = norm(q);
  const out = { roles: [], minAnos: null, imediato: false, temporario: false, cidade: null, segmentos: [], termos: [], ignorados: [] };
  if (!text) return out;
  let rest = ` ${text} `;
  const sens = text.match(new RegExp(SENSITIVE, 'g'));
  if (sens) { out.ignorados = [...new Set(sens)]; rest = rest.replace(new RegExp(SENSITIVE, 'g'), ' '); }
  const m = rest.match(/(?:mais de|minimo de|pelo menos|acima de|\+)?\s*(\d{1,2})\s*(?:\+\s*)?anos?/);
  if (m) { out.minAnos = Number(m[1]); rest = rest.replace(m[0], ' '); }
  if (/\bimediat\w*|\bpara ja\b|\bdisponivel ja\b/.test(rest)) out.imediato = true;
  if (/\btemporari\w*|\bfreela\w*|\bdiaria\w*|\bextra\b|\bpor dia\b/.test(rest)) out.temporario = true;
  // profissões: frases mais longas primeiro
  const phrases = [...ROLE_INDEX.keys()].sort((a, b) => b.length - a.length);
  let stemmed = ` ${rest.trim().split(' ').map(stem).join(' ')} `;
  stemmed = stemmed.replace(/\b(\w+)a\b/g, (w, p) => (ROLE_INDEX.has(`${p}o`) && !ROLE_INDEX.has(w.trim()) ? `${p}o` : w));
  for (const p of phrases) {
    if (stemmed.includes(` ${p} `)) {
      const role = ROLE_INDEX.get(p);
      if (!out.roles.includes(role)) out.roles.push(role);
      stemmed = stemmed.replace(` ${p} `, '  ');
    }
  }
  const words = stemmed.trim().split(/\s+/).filter(Boolean);
  for (const w of words) {
    if (SEGMENTS[w]) out.segmentos.push(SEGMENTS[w]);
    else if (!STOP.has(w) && w.length > 2) out.termos.push(w);
  }
  return out;
}

/** Aplica a consulta sobre as linhas; devolve só quem atende, mais relevantes primeiro. */
function search(rows, q) {
  const p = parseQuery(q);
  const cidades = [...new Set(rows.map((r) => norm(r.cidade)).filter(Boolean))];
  // cidade: qualquer cidade cadastrada que apareça (inteira) nos termos
  const joined = ` ${p.termos.join(' ')} `;
  for (const c of cidades) { if (c && joined.includes(` ${c.split(' ').map(stem).join(' ')} `)) { p.cidade = c; break; } }
  if (!p.cidade) {
    const m = norm(q).match(/\bem ([a-z]+)\b/);
    if (m && !SEGMENTS[m[1]] && !STOP.has(m[1])) { p.cidade = m[1]; p.termos = p.termos.filter((t) => t !== stem(m[1])); }
  }
  if (p.cidade) p.termos = ` ${joined} `.replace(` ${p.cidade.split(' ').map(stem).join(' ')} `, ' ').trim().split(/\s+/).filter(Boolean);

  const scored = [];
  for (const r of rows) {
    const cargos = (r.cargos || []).map((c) => stemPhrase(c));
    const roleHits = p.roles.filter((role) => cargos.includes(stemPhrase(role))).length;
    if (p.roles.length && !roleHits) continue;
    if (p.minAnos !== null && !(Number(r.anos) >= p.minAnos)) continue;
    if (p.imediato && !r.imediato) continue;
    if (p.temporario && !r.temporario) continue;
    if (p.cidade && norm(r.cidade) !== p.cidade) continue;
    const hay = norm(`${r.empresas || ''} ${r.resumo || ''} ${(r.cargos || []).join(' ')} ${r.nome}`).split(' ').map(stem).join(' ');
    if (p.segmentos.length && !p.segmentos.every((s) => hay.includes(stem(s)))) continue;
    const hits = p.termos.filter((t) => hay.includes(t)).length;
    if (p.termos.length && !hits && !p.roles.length && !p.segmentos.length && p.minAnos === null && !p.imediato && !p.temporario && !p.cidade) continue;
    scored.push({ r, score: roleHits * 10 + hits * 3 + (Number(r.anos) || 0) * 0.1 + (r.imediato ? 0.5 : 0) });
  }
  scored.sort((a, b) => b.score - a.score || String(b.r.criado_em).localeCompare(String(a.r.criado_em)));
  const interp = [];
  if (p.roles.length) interp.push(`função: ${p.roles.join(' ou ')}`);
  if (p.minAnos !== null) interp.push(`mínimo ${p.minAnos} ano(s) de experiência`);
  if (p.imediato) interp.push('disponibilidade imediata');
  if (p.temporario) interp.push('aceita trabalho temporário');
  if (p.cidade) interp.push(`cidade: ${p.cidade}`);
  if (p.segmentos.length) interp.push(`já trabalhou em: ${p.segmentos.join(', ')}`);
  const termos = p.termos.filter(Boolean);
  if (termos.length) interp.push(`palavras: ${termos.join(', ')}`);
  return { results: scored.map((s) => s.r), interpretado: interp, ignorados: p.ignorados };
}

/* ---------------- CSV ---------------- */
function toCSV(rows) {
  const head = ['Protocolo', 'Data', 'Status', 'Nome', 'WhatsApp', 'E-mail', 'Cidade', 'UF', 'Funções', 'Anos', 'Empresas anteriores', 'Imediato', 'Temporário', 'Banco de talentos', 'Notas'];
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita injeção de fórmula em planilhas
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = rows.map((r) => [r.id, r.criado_em, r.status, r.nome, r.whatsapp, r.email, r.cidade, r.uf, (r.cargos || []).join(' / '), r.anos, r.empresas, r.imediato ? 'sim' : 'não', r.temporario ? 'sim' : 'não', r.banco_talentos ? 'sim' : 'não', r.notas].map(cell).join(','));
  return `﻿${[head.map(cell).join(','), ...lines].join('\r\n')}\r\n`;
}

module.exports = { STATUSES, MAX_FILE, TERMO_VERSAO, norm, canonRole, validateCandidate, checkFile, buildRow, validatePatch, parseQuery, search, toCSV };
