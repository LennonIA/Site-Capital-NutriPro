/* Capital Nutri RH · telas da equipe: painel, banco de talentos, busca, processos seletivos, Kanban, entrevistas, clientes, colaboradores. */
const RH = {cache: {}, pending: {}, cand: 0, proj: 0, opening: 0, match: 0, compare: 0, q: "", f: {}, tab: "list", ocr: ""};
const rhReset = () => { RH.cache = {}; };
function rhGet(path) {
  if (RH.cache[path]) return RH.cache[path];
  if (!RH.pending[path]) {
    RH.pending[path] = api("rh/" + path).then(d => { RH.cache[path] = d; }).catch(e => { RH.cache[path] = {error: e.message}; })
      .finally(() => { delete RH.pending[path]; render(); });
  }
  return null;
}
const rhLoading = () => '<div class="skeleton"></div><div class="skeleton"></div>';
const rhDt = ts => new Date(ts * 1000).toLocaleString("pt-BR", {dateStyle: "short", timeStyle: "short"});
const rhEnum = k => (model.rh_enums || {})[k] || {};
const rhStatus = s => mark(rhEnum("status")[s] || s, ["contratado", "disponivel"].includes(s) ? "good" : "");
const rhParse = p => mark({sem_curriculo: "Sem currículo", pendente: "Aguardando leitura", lido: "Lido automaticamente", revisar: "Revisar manualmente", revisado: "Revisado por pessoa", falhou: "Falhou"}[p] || p, p === "revisado" || p === "lido" ? "good" : p === "sem_curriculo" ? "" : "alert");
const rhSource = s => mark({declarado: "declarado", extraido: "extraído do currículo", inferido: "inferido pelo sistema", revisado: "revisado"}[s] || s, s === "inferido" ? "alert" : "");
const rhStages = () => model.rh_enums.stages;
const rhBack = (label, key) => '<div><button type="button" class="secondary" data-rh-back="' + key + '">← ' + label + '</button></div>';
const rhYears = y => y ? (y % 1 ? y.toFixed(1) : y) + " ano(s)" : "tempo não informado";

/* ---------------- WhatsApp: modelos prontos, envio manual, registro no histórico ---------------- */
function rhFill(body, ctx) {
  const first = String(ctx.name || "").split(" ")[0] || "tudo bem";
  return body.replaceAll("{nome}", first).replaceAll("{funcao}", ctx.role || "[função]").replaceAll("{protocolo}", ctx.protocol || "[protocolo]")
    .replaceAll("{data}", ctx.date || "[data]").replaceAll("{hora}", ctx.time || "[hora]").replaceAll("{local}", ctx.place || "[local]");
}
function rhWaBox(ctx, preferred) {
  const list = (model.templates || []).filter(t => t.key.startsWith("rh_"));
  if (!ctx.phone || !list.length) return "";
  const first = list.find(t => t.key === preferred) || list[0];
  return detail("Mensagem no WhatsApp", '<div class="wa-box" data-rhwa data-cand="' + ctx.cand + '" data-phone="' + esc(ctx.phone) + '" data-ctx="' + esc(JSON.stringify(ctx)) + '">' +
    '<label>Modelo<select data-rhwa-select>' + list.map(t => '<option value="' + esc(t.key) + '"' + (t.key === first.key ? " selected" : "") + '>' + esc(t.title) + '</option>').join("") + '</select></label>' +
    '<label>Mensagem (edite antes de enviar)<textarea data-rhwa-text rows="5">' + esc(rhFill(first.body, ctx)) + '</textarea></label>' +
    '<div class="line"><button type="button" class="primary" data-rhwa-open>Abrir no WhatsApp</button><button type="button" class="secondary" data-rhwa-copy>Copiar</button></div>' +
    '<p class="muted">Abre o WhatsApp com o texto pronto; você toca em enviar. Nada é enviado automaticamente. Só escreva para quem se candidatou e respeite quem pedir para parar.</p></div>');
}

/* ---------------- Painel ---------------- */
function rhDash() {
  const d = rhGet("dashboard"), t = rhGet("tasks");
  if (!d || !t) return heading("Painel RH") + rhLoading();
  if (d.error) return empty(esc(d.error));
  const max = Math.max(1, ...d.funnel.map(f => f.count));
  return hero("Capital Nutri RH", "Central de Inteligência de RH", "Currículos, banco de talentos e processos seletivos em um só lugar. O sistema sugere; as decisões são suas.") +
    card('<h3>Link público para receber currículos</h3><p>Divulgue este endereço (WhatsApp, redes, cartaz). O candidato envia pelo celular, sem instalar nada.</p><p class="mono">' + esc(location.origin + "/curriculo") + '</p>' +
      '<div class="line"><a class="btn-link" target="_blank" rel="noopener" href="/curriculo">Abrir portal</a><a class="btn-link" target="_blank" rel="noopener" href="' + esc("https://wa.me/?text=" + encodeURIComponent("Envie seu currículo pelo celular para a Capital Nutri RH: " + location.origin + "/curriculo")) + '">Compartilhar no WhatsApp</a></div>') +
    grid(Object.entries(d.kpis).map(([k, v]) => card('<div class="metric"><strong>' + esc(v) + '</strong><p>' + esc(k) + '</p></div>'))) +
    (t.tasks.length ? heading("Pendências") + card('<div class="table">' + t.tasks.slice(0, 8).map(x => '<div class="row"><span>' + esc(x.text) + '</span></div>').join("") + '</div><div><button class="secondary" data-page="rh_tasks">Ver todas</button></div>') : "") +
    heading("Funil de recrutamento") + card('<div class="table">' + d.funnel.map(f => '<div class="row"><span>' + esc(f.name) + '</span><span class="bar"><progress value="' + Math.round(100 * f.count / max) + '" max="100" aria-label="' + esc(f.name) + '"></progress><b>' + f.count + '</b></span></div>').join("") + '</div>') +
    '<div class="grid">' + card('<h3>Profissionais por função</h3>' + (d.by_role.length ? d.by_role.map(r => '<p>' + esc(r.role) + ' · <strong>' + r.n + '</strong></p>').join("") : '<p>Sem dados ainda.</p>')) +
    card('<h3>Por cliente</h3>' + (d.per_client.length ? d.per_client.map(c => '<p>' + esc(c.name) + ' · ' + c.vagas + ' vaga(s) · ' + c.contratados + ' contratado(s)</p>').join("") : '<p>Cadastre um cliente.</p>')) +
    card('<h3>Por unidade</h3>' + (d.per_unit.length ? d.per_unit.map(u => '<p>' + esc(u.name) + ' (' + esc(u.client) + ') · ' + u.vagas + ' vaga(s) · ' + u.contratados + ' contratado(s)</p>').join("") : '<p>Cadastre unidades.</p>')) + '</div>';
}

/* ---------------- Banco de talentos ---------------- */
function rhSearchForm(fixed = {}) {
  const f = RH.f;
  return '<form id="rh-search">' + fields(
    input("q", "Pergunte em linguagem natural", RH.q, "search", false),
    catalogInput("role", "Função", catalog("role"), f.role || "", false),
    input("min_years", "Anos mínimos", f.min_years || "", "number", false),
    select("availability", "Disponibilidade", [["", "Qualquer"], ...Object.entries(rhEnum("availability"))], f.availability || ""),
    select("status", "Status", [["", "Qualquer"], ...Object.entries(rhEnum("status"))], f.status || ""),
    input("city", "Cidade ou bairro", f.city || "", "text", false)) +
    '<div class="line">' + (fixed.temp ? "" : check("temp", "Aceita temporário", f.temp)) + check("bank", "Somente banco de talentos autorizado", f.bank) + check("immediate", "Início imediato", f.immediate) + '</div>' +
    '<p class="muted">Exemplos: “mostre todos os padeiros cadastrados”, “confeiteiros com mais de três anos de experiência”, “chapeiros disponíveis para início imediato”, “atendentes que também tenham experiência como operadores de caixa”, “quem já trabalhou em padarias”.</p>' +
    '<div class="line"><button class="primary">Buscar</button><button type="button" class="secondary" data-rh-clear>Limpar</button></div></form>';
}
function rhCandCard(i) {
  return card('<div class="line between"><h3>' + esc(i.name) + '</h3>' + rhStatus(i.status) + '</div><p>' + esc(i.primary_role) + ' · ' + esc([i.neighborhood, i.city].filter(Boolean).join(" · ")) + ' · ' + esc(rhYears(i.years)) + '</p>' +
    '<div class="line">' + mark(i.availability) + rhParse(i.parse_status) + (i.bank ? mark("Banco de talentos", "good") : mark("Só esta candidatura")) + (i.temp_ok ? mark("Temporário") : "") + '</div>' +
    (i.reasons.length ? '<div class="reasons"><strong>Por que apareceu:</strong>' + i.reasons.map(r => '<p>✓ ' + esc(r) + '</p>').join("") + '</div>' : "") +
    '<div class="line"><button class="primary" data-rh-open="' + i.id + '">Abrir perfil</button>' +
    (i.phone ? '<a class="btn-link" target="_blank" rel="noopener" data-rh-wa="' + i.id + '" href="' + esc(waUrl(i.phone, "")) + '">WhatsApp</a>' : "") + '</div>');
}
function rhTalent(temp = false) {
  if (RH.cand) return rhCandidate();
  const params = new URLSearchParams({q: RH.q, ...Object.fromEntries(Object.entries(RH.f).filter(([, v]) => v)), ...(temp ? {temp: "1"} : {})}).toString();
  const r = rhGet("search?" + params), dups = rhGet("duplicates");
  const tabs = '<div class="mode-picker"><button class="' + (RH.tab === "list" ? "current" : "") + '" data-rh-tab="list">Candidatos</button><button class="' + (RH.tab === "dups" ? "current" : "") + '" data-rh-tab="dups">Duplicados' + (dups ? " (" + dups.items.length + ")" : "") + '</button></div>';
  if (RH.tab === "dups") return heading("Possíveis duplicados") + tabs + (!dups ? rhLoading() : grid(dups.items.length ? dups.items.map(d => card('<h3>' + esc(d.a_name) + ' × ' + esc(d.b_name) + '</h3><p>Motivo: ' + esc(d.reason) + '</p><p class="muted">' + esc(d.a_phone) + ' · ' + esc(d.b_phone) + '</p>' +
    '<div class="line"><button data-rh-open="' + d.a + '" class="secondary">Ver primeiro</button><button data-rh-open="' + d.b + '" class="secondary">Ver segundo</button></div>' +
    form("rh_dup_resolve", hidden("id", d.id) + select("decision", "O que fazer?", [["merge_a", "Mesclar mantendo o primeiro"], ["merge_b", "Mesclar mantendo o segundo"], ["dismiss", "Não são a mesma pessoa"]]), "Confirmar"))) : [empty("Nenhuma duplicidade pendente.")]));
  return heading(temp ? "Profissionais temporários" : "Banco de talentos") + (temp ? '<p class="muted">Profissionais disponíveis para cobertura de faltas, eventos, sazonalidade e demandas pontuais. Respeite a modalidade legal de contratação (temporário exige empresa de trabalho temporário; diaristas e autônomos seguem regras próprias).</p>' : "") +
    tabs + card(rhSearchForm({temp})) +
    (!r ? rhLoading() : r.error ? empty(esc(r.error)) : (r.notice ? '<p class="good-note">' + esc(r.notice) + '</p>' : "") + (r.understood.length ? '<p class="muted"><strong>Entendi:</strong> ' + r.understood.map(esc).join(" · ") + '</p>' : "") +
      '<p class="muted">' + r.total + ' profissional(is) encontrado(s)' + (r.total > r.items.length ? " (mostrando " + r.items.length + ")" : "") + '</p>' + grid(r.items.length ? r.items.map(rhCandCard) : [empty("Nenhum profissional com esses critérios.")]));
}

/* ---------------- Perfil do candidato ---------------- */
function rhCandidate() {
  const c = rhGet("candidate/" + RH.cand), ops = rhGet("openings");
  if (!c || !ops) return rhBack("Voltar", "cand") + rhLoading();
  if (c.error) return rhBack("Voltar", "cand") + empty(esc(c.error));
  const E = rhEnum, ctx = {cand: c.id, name: c.name, phone: c.phone, role: c.primary_role, protocol: c.protocol};
  const roleKinds = {principal: "Função principal", secundaria: "Outras funções", desejada: "Função desejada", exercida: "Função exercida"};
  return rhBack("Banco de talentos", "cand") +
    card('<div class="line between"><h2>' + esc(c.name) + '</h2>' + rhStatus(c.status) + '</div><p>Protocolo <strong>' + esc(c.protocol) + '</strong> · recebido em ' + rhDt(c.created) + ' · origem: ' + esc(c.source || "portal") + '</p>' +
      '<div class="line">' + rhParse(c.parse_status) + (c.bank_consent ? mark("Autorizou banco de talentos", "good") : mark("Autorizou apenas esta candidatura")) + mark("Aviso v" + c.consent_version) + '</div>' +
      (c.duplicates.length ? '<p class="good-note">Possível duplicidade: ' + c.duplicates.map(d => esc(d.other_name) + " (" + esc(d.reason) + ")").join("; ") + ' — revise na aba Duplicados.</p>' : "") +
      '<p>' + (c.phone ? 'WhatsApp ' + esc(c.phone) : "") + (c.email ? ' · ' + esc(c.email) : "") + '</p>' + rhWaBox(ctx, "rh_chamar_vaga") +
      '<div class="line">' + (c.parse_status !== "revisado" ? form("rh_candidate_review", hidden("id", c.id), "Marcar dados como revisados") : "") + '</div>') +
    '<div class="grid">' + card('<h3>Dados cadastrais</h3>' + form("rh_candidate_update", hidden("id", c.id) + fields(input("name", "Nome", c.name), input("phone", "WhatsApp", c.phone), input("email", "E-mail", c.email, "email", false), input("city", "Cidade", c.city), input("neighborhood", "Bairro", c.neighborhood, "text", false),
      catalogInput("primary_role", "Profissão principal", catalog("role"), c.primary_role), select("availability", "Disponibilidade", Object.entries(E("availability")), c.availability), select("status", "Status", Object.entries(E("status")), c.status),
      input("salary", "Pretensão (R$)", c.salary || 0, "number", false)) + check("temp_ok", "Aceita trabalho temporário", c.temp_ok) + input("temp_notes", "Observações sobre temporário", c.temp_notes, "text", false) + area("admin_notes", "Observações administrativas", c.admin_notes, false), "Salvar dados")) +
    card('<h3>Currículo e leitura</h3>' + (c.files.length ? c.files.map(f => '<p><a href="/api/rh/file/' + f.id + '">' + esc(f.name) + '</a> · ' + Math.round(f.size / 1024) + ' KB · ' + (f.has_text ? "texto lido (" + esc(f.method) + ")" : "sem texto lido") + '</p>').join("") : '<p>Nenhum arquivo enviado. Dados informados pelo próprio candidato.</p>') +
      (c.can_ocr ? '<p class="muted">Este arquivo é uma imagem sem texto. Você pode lê-lo agora, no seu navegador, sem custo.</p><div><button class="primary" data-rh-ocr="' + c.id + '">Ler imagem neste navegador</button> <span class="muted" data-rh-ocr-status role="status">' + esc(RH.ocr) + '</span></div>' : "") +
      (c.files.some(f => f.has_text) ? '<div>' + clicked("rh_reparse", c.id, "Reler e reestruturar") + '</div>' : "")) + '</div>' +
    heading("O que sabemos deste profissional") +
    card('<p class="muted">Cada informação mostra a origem: <strong>declarado</strong> (candidato), <strong>extraído</strong> (lido do currículo), <strong>inferido</strong> (dedução do sistema, a confirmar) ou <strong>revisado</strong> (conferido por pessoa). O sistema não inventa experiências.</p>' +
      '<h3>Funções</h3>' + (c.roles.length ? c.roles.map(r => '<div class="line"><span><strong>' + esc(r.role) + '</strong> · ' + roleKinds[r.kind] + (r.years ? ' · ' + r.years + ' ano(s)' : "") + '</span>' + rhSource(r.source) +
        form("rh_role_remove", hidden("id", c.id) + hidden("role", r.role) + hidden("kind", r.kind), "Remover") + '</div>').join("") : '<p>Nenhuma função identificada.</p>') +
      detail("Adicionar função", form("rh_role_add", hidden("id", c.id) + fields(catalogInput("role", "Função", catalog("role")), select("kind", "Tipo", Object.entries(roleKinds)), input("years", "Anos (opcional)", "", "number", false)), "Adicionar")) +
      '<h3>Experiências</h3>' + (c.experiences.length ? c.experiences.map(e => '<div class="exp"><p><strong>' + esc(e.role || "Função não identificada") + '</strong> · ' + esc(e.company || "empresa não identificada") + ' · ' + esc(e.period) + (e.months ? ' (' + (e.months / 12).toFixed(1) + ' ano(s))' : "") + '</p><div class="line">' + rhSource(e.confirmed ? "revisado" : e.source) +
        detail("Editar", form("rh_exp_save", hidden("id", c.id) + hidden("exp", e.id) + fields(catalogInput("role", "Função", catalog("role"), e.role, false), input("company", "Empresa", e.company, "text", false), input("period", "Período", e.period, "text", false), input("months", "Meses", e.months || "", "number", false)), "Salvar")) +
        form("rh_exp_delete", hidden("exp", e.id), "Excluir") + '</div></div>').join("") : '<p>Nenhuma experiência estruturada.</p>') +
      detail("Adicionar experiência", form("rh_exp_save", hidden("id", c.id) + fields(catalogInput("role", "Função", catalog("role"), "", false), input("company", "Empresa", "", "text", false), input("period", "Período", "", "text", false), input("months", "Meses", "", "number", false)), "Adicionar")) +
      '<h3>Competências</h3><div class="line">' + (c.skills.length ? c.skills.map(s => mark(s.skill + " · " + ({declarado: "declarado", extraido: "extraído", inferido: "inferido", revisado: "revisado"}[s.source] || s.source), s.source === "inferido" ? "alert" : "good")).join("") : mark("Nenhuma identificada")) + '</div>' +
      '<h3>Cursos</h3>' + (c.courses.length ? c.courses.map(x => '<p>' + esc(x.title) + ' ' + rhSource(x.source) + '</p>').join("") : '<p>Nenhum curso identificado.</p>') +
      (c.experience_text ? '<h3>Texto informado pelo candidato</h3><p>' + esc(c.experience_text) + '</p>' : "")) +
    '<div class="grid">' + card('<h3>Processos seletivos</h3>' + (c.applications.length ? c.applications.map(a => '<p><button class="secondary" data-rh-project="' + a.project_id + '">' + esc(a.title) + '</button> · ' + esc(a.role) + ' · ' + esc(a.client) + '<br>' + mark(a.result ? "Encerrado (" + a.result + ")" : rhStages().find(s => s[0] === a.stage)[1], a.stage === "contratado" ? "good" : "") + '</p>').join("") : '<p>Ainda não está em nenhum processo.</p>') +
      detail("Incluir em uma vaga", ops.items.length ? form("rh_apply", hidden("candidate", c.id) + select("opening", "Vaga", ops.items.map(o => [o.id, o.label])), "Incluir no processo") : "<p>Crie um processo seletivo primeiro.</p>")) +
    card('<h3>Entrevistas</h3>' + (c.interviews.length ? c.interviews.map(i => '<p>' + rhDt(i.starts) + ' · ' + esc(i.role) + ' · ' + esc(i.mode) + ' · ' + mark(i.status) + '</p>').join("") : '<p>Nenhuma entrevista.</p>')) +
    card('<h3>Observações</h3>' + form("rh_candidate_note", hidden("id", c.id) + area("body", "Nova observação"), "Salvar observação") + c.notes.map(n => '<p><strong>' + esc(n.author || "Equipe") + '</strong> · ' + rhDt(n.created) + '<br>' + esc(n.body) + '</p>').join("")) +
    card('<h3>Contatos pelo WhatsApp</h3>' + (c.whatsapp.length ? c.whatsapp.map(w => '<p>' + rhDt(w.created) + ' · ' + esc(w.template) + '</p>').join("") : '<p>Nenhum contato registrado.</p>')) + '</div>' +
    card(detail("Privacidade (LGPD)", '<p>Atende pedidos de exclusão do titular. Os dados pessoais e o currículo são removidos; só estatísticas anônimas permanecem.</p>' + form("rh_candidate_delete", hidden("id", c.id) + check("confirm", "Confirmo a exclusão definitiva dos dados deste candidato"), "Excluir dados")));
}

/* ---------------- Processos seletivos e Kanban ---------------- */
function rhProjects() {
  if (RH.proj) return rhProject();
  const p = rhGet("projects"), cl = rhGet("clients");
  if (!p || !cl) return heading("Processos seletivos") + rhLoading();
  const units = cl.items.flatMap(c => c.units.map(u => [u.id, c.name + " · " + u.name]));
  return heading("Processos seletivos") + card(detail("Novo processo seletivo", cl.items.length ? form("rh_project_save", fields(select("client", "Cliente", cl.items.map(c => [c.id, c.name])), select("unit", "Unidade (opcional)", [["", "—"], ...units]),
      input("title", "Nome do processo (ex.: Abertura da Loja 02)"), select("kind", "Tipo", Object.entries(p.kinds)), input("start_date", "Início previsto", "", "date", false)) +
    area("lines", "Vagas: uma por linha, no formato  função; quantidade; anos mínimos; requisitos\nEx.: Padeiro; 4; 2; fermentação, pães\n     Atendente; 8; 0; atendimento ao cliente", "", true) +
    check("public", "Mostrar as vagas no portal público de currículos") + check("temporary", "Vagas temporárias") + area("notes", "Observações", "", false), "Criar processo") : "<p>Cadastre um cliente em Clientes primeiro.</p>")) +
    grid(p.items.length ? p.items.map(x => card('<div class="line between"><h3>' + esc(x.title) + '</h3>' + mark(x.status, x.status === "aberto" ? "good" : "") + '</div><p>' + esc(x.client) + (x.unit ? ' · ' + esc(x.unit) : "") + ' · ' + esc(p.kinds[x.kind]) + '</p>' +
      '<div class="progress"><progress value="' + (x.total ? Math.round(100 * x.hired / x.total) : 0) + '" max="100"></progress></div><p>' + x.hired + ' de ' + x.total + ' vaga(s) preenchida(s)</p><div><button class="primary" data-rh-project="' + x.id + '">Abrir funil</button></div>')) : [empty("Nenhum processo seletivo ainda.")]);
}
function rhCard(a, pv) {
  const E = rhStages(), ctx = {cand: a.candidate_id, name: a.name, phone: a.phone, role: a.role,
    date: a.interview ? new Date(a.interview.starts * 1000).toLocaleDateString("pt-BR") : "", time: a.interview ? new Date(a.interview.starts * 1000).toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"}) : "", place: pv.project.unit || ""};
  return '<article class="kcard"><strong>' + esc(a.name) + '</strong><span>' + esc(a.role) + '</span><span class="muted">' + esc(rhYears(a.years_exp)) + ' · ' + esc(a.availability) + '</span>' +
    '<span class="muted">' + (a.days ? a.days + " dia(s) nesta etapa" : "movido hoje") + (a.interview ? " · entrevista " + rhDt(a.interview.starts) : "") + '</span>' +
    '<select data-rh-move="' + a.id + '" aria-label="Mover ' + esc(a.name) + '">' + E.map(s => '<option value="' + s[0] + '"' + (s[0] === a.stage ? " selected" : "") + '>' + esc(s[1]) + '</option>').join("") + '<option value="reprovado">Encerrar: não seguirá</option><option value="desistiu">Encerrar: desistiu</option></select>' +
    '<div class="line"><button class="secondary" data-rh-open="' + a.candidate_id + '">Perfil</button>' +
    detail("Entrevista", form("rh_interview_save", hidden("application", a.id) + fields(input("starts_local", "Data e hora", "", "datetime-local"), select("mode", "Formato", [["presencial", "Presencial"], ["online", "Online"]]), input("location", "Local ou link", pv.project.unit || "", "text", false), input("interviewer", "Entrevistador", "", "text", false)), "Agendar")) +
    rhWaBox(ctx, "rh_convite_entrevista") + '</div></article>';
}
function rhProject() {
  const pv = rhGet("project/" + RH.proj);
  if (!pv) return rhBack("Processos", "proj") + rhLoading();
  if (pv.error) return rhBack("Processos", "proj") + empty(esc(pv.error));
  const open = pv.applications.filter(a => !a.result), closed = pv.applications.filter(a => a.result), p = pv.project;
  const filter = RH.opening || 0, shown = filter ? open.filter(a => a.opening_id === filter) : open;
  let side = "";
  if (RH.compare) {
    const c = rhGet("compare/" + RH.compare);
    side = heading("Comparação por critérios profissionais") + (!c ? rhLoading() : card(c.items.length && c.criteria.length ? '<div class="table"><div class="row"><strong>Candidato</strong><span>' + c.criteria.map(esc).join(" · ") + ' · média</span></div>' + c.items.map(i => '<div class="row"><span>' + esc(i.name) + '</span><span>' + c.criteria.map(k => (i.scores[k] ?? "—")).join(" · ") + ' · <strong>' + (i.overall ?? "—") + '</strong></span></div>').join("") + '</div><p class="muted">Notas de 1 a 5 em critérios objetivos das entrevistas realizadas. Apoio à decisão, não decisão automática.</p>' : "<p>Ainda não há entrevistas avaliadas para esta vaga.</p>") + '<div><button class="secondary" data-rh-compare="0">Fechar comparação</button></div>');
  }
  if (RH.match) {
    const m = rhGet("match/" + RH.match);
    side += heading("Candidatos sugeridos pelo banco de talentos") + (!m ? rhLoading() : card('<p class="muted">' + esc(m.note) + ' Critérios: função, experiência, competências, disponibilidade e localização.</p>') +
      grid(m.items.length ? m.items.map(i => card('<div class="line between"><h3>' + esc(i.name) + '</h3><span class="chip good">' + i.score + ' pontos</span></div><p>' + esc(i.primary_role) + ' · ' + esc([i.neighborhood, i.city].filter(Boolean).join(" · ")) + '</p>' +
        detail("Como foi calculado", i.criteria.map(c => '<p>' + esc(c.name) + ': ' + c.points + '/' + c.max + ' — ' + esc(c.detail) + '</p>').join("")) +
        '<div class="line"><button class="secondary" data-rh-open="' + i.id + '">Perfil</button>' + form("rh_apply", hidden("candidate", i.id) + hidden("opening", m.opening.id), "Incluir no processo") + '</div>')) : [empty("Nenhum profissional compatível no banco de talentos.")]));
  }
  return rhBack("Processos", "proj") + hero(esc(pv.project.client), esc(p.title), "Início previsto: " + esc(p.start_date || "a definir") + (p.unit ? " · Unidade: " + esc(p.unit) : "")) +
    card('<div class="progress"><progress value="' + (pv.total ? Math.round(100 * pv.hired / pv.total) : 0) + '" max="100"></progress></div><p><strong>' + pv.hired + ' de ' + pv.total + '</strong> vaga(s) preenchida(s)</p>') +
    heading("Vagas por função") + grid(pv.openings.map(o => card('<div class="line between"><h3>' + esc(o.role) + '</h3>' + mark(o.hired + "/" + o.quantity + " preenchida(s)", o.hired >= o.quantity ? "good" : "") + '</div>' +
      '<p>' + o.candidates + ' candidato(s) ativo(s)' + (o.min_years ? ' · mínimo ' + o.min_years + ' ano(s)' : '') + (o.temporary ? " · temporária" : "") + (o.public ? " · no portal público" : "") + '</p>' + (o.requirements ? '<p class="muted">Requisitos: ' + esc(o.requirements) + '</p>' : "") +
      '<div class="line"><button class="primary" data-rh-match="' + o.id + '">Sugerir candidatos</button><button class="secondary" data-rh-filter="' + o.id + '">Filtrar funil</button><button class="secondary" data-rh-compare="' + o.id + '">Comparar</button></div>' +
      detail("Editar vaga", form("rh_opening_save", hidden("project", p.id) + hidden("id", o.id) + fields(catalogInput("role", "Função", catalog("role"), o.role), input("quantity", "Quantidade", o.quantity, "number"), input("min_years", "Anos mínimos", o.min_years, "number", false), input("requirements", "Requisitos", o.requirements, "text", false)) +
        check("temporary", "Temporária", o.temporary) + check("public", "Mostrar no portal público", o.public), "Salvar vaga") + form("rh_opening_delete", hidden("id", o.id), "Excluir vaga")))) .concat([card(detail("Adicionar vaga", form("rh_opening_save", hidden("project", p.id) + fields(catalogInput("role", "Função", catalog("role")), input("quantity", "Quantidade", 1, "number"), input("min_years", "Anos mínimos", 0, "number", false), input("requirements", "Requisitos", "", "text", false)) + check("temporary", "Temporária") + check("public", "Mostrar no portal público"), "Adicionar vaga")))])) +
    side + heading("Funil" + (filter ? " · " + esc(pv.openings.find(o => o.id === filter)?.role || "") : "")) + (filter ? '<div><button class="secondary" data-rh-filter="0">Mostrar todas as funções</button></div>' : "") +
    '<div class="kanban" aria-label="Funil de recrutamento">' + pv.stages.map(([key, name]) => { const col = shown.filter(a => a.stage === key); return '<section class="kcol"><h3>' + esc(name) + ' <span class="chip">' + col.length + '</span></h3>' + (col.map(a => rhCard(a, pv)).join("") || '<p class="muted">—</p>') + '</section>'; }).join("") + '</div>' +
    (closed.length ? heading("Encerrados") + card('<div class="table">' + closed.map(a => '<div class="row"><span>' + esc(a.name) + ' · ' + esc(a.role) + ' · ' + esc(a.result) + '</span>' + form("rh_reopen", hidden("application", a.id), "Reabrir") + '</div>').join("") + '</div>') : "") +
    card(detail("Dados do processo", form("rh_project_save", hidden("id", p.id) + hidden("client", p.client_id) + hidden("unit", p.unit_id || "") + fields(input("title", "Nome", p.title), select("kind", "Tipo", Object.entries(rhEnum("kinds")), p.kind), select("status", "Status", [["aberto", "Aberto"], ["concluido", "Concluído"], ["cancelado", "Cancelado"]], p.status), input("start_date", "Início previsto", p.start_date, "date", false)) + area("notes", "Observações", p.notes, false), "Salvar")));
}

/* ---------------- Entrevistas ---------------- */
function rhInterviews() {
  const r = rhGet("interviews");
  if (!r) return heading("Central de entrevistas") + rhLoading();
  const now = Date.now() / 1000, up = r.items.filter(i => i.status === "agendada" && i.starts >= now - 3600), past = r.items.filter(i => !up.includes(i)).reverse();
  const qOf = i => r.questionnaires.find(q => q.id === i.questionnaire_id) || r.questionnaires[0];
  const iv = i => { const q = qOf(i), when = new Date(i.starts * 1000), scores = JSON.parse(i.scores || "{}");
    return card('<div class="line between"><h3>' + esc(i.name) + '</h3>' + mark(i.status, i.status === "realizada" ? "good" : "") + '</div><p>' + esc(i.role) + ' · ' + esc(i.title) + ' · ' + esc(i.client) + '</p><p>' + rhDt(i.starts) + ' · ' + esc(i.mode) + (i.location ? ' · ' + esc(i.location) : "") + (i.interviewer ? ' · ' + esc(i.interviewer) : "") + '</p>' +
      (Object.keys(scores).length ? '<p>' + Object.entries(scores).map(([k, v]) => esc(k) + ': <strong>' + v + '</strong>').join(" · ") + '</p>' : "") +
      rhWaBox({cand: i.candidate_id, name: i.name, phone: i.phone, role: i.role, date: when.toLocaleDateString("pt-BR"), time: when.toLocaleTimeString("pt-BR", {hour: "2-digit", minute: "2-digit"}), place: i.location || i.client}, "rh_confirmar_horario") +
      (i.status === "agendada" ? detail("Registrar avaliação", form("rh_interview_eval", hidden("id", i.id) + select("status", "Resultado", [["realizada", "Realizada"], ["faltou", "Candidato faltou"], ["cancelada", "Cancelada"]]) +
        '<p class="muted">Critérios profissionais e objetivos (1 a 5): ' + esc(q.title) + '</p><div class="fields">' + q.criteria.map(k => select("score:" + k, k, [["", "—"], 1, 2, 3, 4, 5])).join("") + '</div>' + area("notes", "Observações", "", false), "Salvar avaliação")) : "") +
      '<button class="secondary" data-rh-open="' + i.candidate_id + '">Perfil</button>'); };
  return heading("Central de entrevistas") + '<p class="muted">Agende pelo funil (botão Entrevista no cartão do candidato). Aqui você confirma horários, registra avaliações e acompanha o histórico.</p>' +
    heading("Próximas entrevistas") + grid(up.length ? up.map(iv) : [empty("Nenhuma entrevista agendada.")]) + heading("Histórico (últimos 30 dias)") + grid(past.length ? past.map(iv) : [empty("Sem histórico recente.")]) +
    heading("Questionários e avaliações técnicas") + grid(r.questionnaires.map(q => card('<h3>' + esc(q.title) + '</h3><p class="muted">' + (q.kind === "tecnica" ? "Avaliação técnica" : "Entrevista") + '</p>' + q.criteria.map(c => '<p>• ' + esc(c) + '</p>').join(""))).concat([card(detail("Novo questionário", form("rh_questionnaire_save", input("title", "Título") + select("kind", "Tipo", [["entrevista", "Entrevista"], ["tecnica", "Avaliação técnica"]]) + area("criteria_text", "Critérios profissionais, um por linha (até 12)"), "Salvar questionário")))]));
}

/* ---------------- Clientes ---------------- */
function rhClients() {
  const r = rhGet("clients");
  if (!r) return heading("Clientes") + rhLoading();
  return heading("Empresas clientes") + card(detail("Novo cliente", form("rh_client_save", fields(input("name", "Nome da empresa"), input("cnpj", "CNPJ", "", "text", false), input("segment", "Segmento", "", "text", false), input("city", "Cidade", "", "text", false)) + area("notes", "Observações", "", false), "Cadastrar cliente"))) +
    (lastResult?.link ? card('<h3>Link de acesso gerado</h3><p>Envie somente ao gestor, por canal seguro. Vale 24 horas e permite criar a senha.</p><p class="mono">' + esc(lastResult.link) + '</p>') : "") +
    grid(r.items.length ? r.items.map(c => card('<div class="line between"><h3>' + esc(c.name) + '</h3>' + mark(c.active ? "Ativo" : "Inativo", c.active ? "good" : "") + '</div><p>' + esc([c.segment, c.city].filter(Boolean).join(" · ")) + (c.cnpj ? ' · CNPJ ' + esc(c.cnpj) : "") + ' · ' + c.employees + ' colaborador(es)</p>' +
      '<h3>Unidades</h3>' + (c.units.map(u => '<p>' + esc(u.name) + ' · ' + esc([u.neighborhood, u.city].filter(Boolean).join(", ")) + '</p>').join("") || '<p>Nenhuma unidade.</p>') +
      detail("Adicionar unidade", form("rh_unit_save", hidden("client", c.id) + fields(input("name", "Nome da unidade"), input("city", "Cidade", c.city, "text", false), input("neighborhood", "Bairro", "", "text", false), input("address", "Endereço", "", "text", false)), "Adicionar")) +
      '<h3>Gestores responsáveis</h3>' + (c.managers.map(m => '<div class="line"><span>' + esc(m.name) + (m.role ? ' · ' + esc(m.role) : "") + (m.phone ? ' · ' + esc(m.phone) : "") + '</span>' + form("rh_manager_delete", hidden("id", m.id), "Remover") + '</div>').join("") || '<p>Nenhum gestor.</p>') +
      detail("Adicionar gestor", form("rh_manager_save", hidden("client", c.id) + fields(input("name", "Nome"), input("role", "Cargo", "", "text", false), input("phone", "WhatsApp", "", "text", false), input("email", "E-mail", "", "email", false)), "Adicionar")) +
      '<h3>Acesso do cliente (somente leitura)</h3><p class="muted">O gestor vê apenas os processos desta empresa e os candidatos que a Capital Nutri pré-selecionou, sem telefone ou e-mail.</p>' + c.users.map(u => '<p>' + esc(u.name) + ' · ' + esc(u.email) + '</p>').join("") +
      detail("Liberar acesso", form("rh_client_user", hidden("client", c.id) + fields(input("name", "Nome do gestor"), input("email", "E-mail", "", "email")), "Gerar link de acesso")) +
      detail("Editar cliente", form("rh_client_save", hidden("id", c.id) + fields(input("name", "Nome", c.name), input("cnpj", "CNPJ", c.cnpj, "text", false), input("segment", "Segmento", c.segment, "text", false), input("city", "Cidade", c.city, "text", false)) + check("active", "Cliente ativo", c.active) + area("notes", "Observações", c.notes, false), "Salvar"))) ) : [empty("Cadastre o primeiro cliente.")]);
}

/* ---------------- Colaboradores ---------------- */
function rhStaff() {
  const r = rhGet("employees"), cl = rhGet("clients");
  if (!r || !cl) return heading("Colaboradores") + rhLoading();
  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
  return heading("Colaboradores contratados") + '<p class="muted">Acompanhamento de quem foi contratado pelos clientes: treinamentos, vencimentos e substituições. Não é folha de pagamento.</p>' +
    card(detail("Cadastrar colaborador", cl.items.length ? form("rh_employee_save", fields(select("client", "Cliente", cl.items.map(c => [c.id, c.name])), input("name", "Nome"), input("role", "Função", "", "text", false), input("admission", "Data de admissão", "", "date", false)), "Cadastrar") : "<p>Cadastre um cliente primeiro.</p>")) +
    grid(r.items.length ? r.items.map(e => card('<div class="line between"><h3>' + esc(e.name) + '</h3>' + mark(e.status, e.status === "ativo" ? "good" : "") + '</div><p>' + esc(e.role) + ' · ' + esc(e.client) + (e.unit ? ' · ' + esc(e.unit) : "") + ' · admissão ' + esc(e.admission || "—") + '</p>' +
      '<h3>Treinamentos</h3>' + (e.trainings.map(t => '<div class="line"><span>' + esc(t.title) + ' · concluído ' + esc(t.completed || "—") + '</span>' + (t.valid_until ? mark("válido até " + t.valid_until, t.valid_until < today ? "alert" : t.valid_until <= soon ? "alert" : "good") : "") + form("rh_training_delete", hidden("id", t.id), "Remover") + '</div>').join("") || '<p>Nenhum treinamento.</p>') +
      detail("Registrar treinamento", form("rh_training_save", hidden("employee", e.id) + fields(input("title", "Treinamento ou certificado"), input("completed", "Concluído em", "", "date", false), input("valid_until", "Válido até", "", "date", false)), "Registrar")) +
      detail("Atualizar situação", form("rh_employee_save", hidden("id", e.id) + hidden("client", e.client_id) + fields(input("name", "Nome", e.name), input("role", "Função", e.role, "text", false), input("admission", "Admissão", e.admission, "date", false), select("status", "Situação", [["ativo", "Ativo"], ["afastado", "Afastado"], ["desligado", "Desligado (precisa de reposição)"]], e.status)), "Salvar")))) : [empty("Os contratados pelo funil aparecem aqui automaticamente.")]);
}

/* ---------------- Mensagens, pendências, configurações ---------------- */
function rhMsgs() {
  return heading("Mensagens prontas para WhatsApp") + '<p class="muted">Variáveis: {nome} {funcao} {protocolo} {data} {hora} {local}. O envio é sempre manual (você toca em enviar). A integração com a API oficial do WhatsApp Business está preparada na arquitetura, mas não ativada: depende de conta Meta aprovada e custos por conversa.</p>' +
    grid((model.templates || []).filter(t => t.key.startsWith("rh_")).map(t => card(detail(t.title, form("w_template", hidden("key", t.key) + input("title", "Título", t.title) + area("body", "Texto", t.body), "Salvar modelo")))));
}
function rhTasks() {
  const t = rhGet("tasks");
  if (!t) return heading("Pendências e automações") + rhLoading();
  const toggle = (key, label, hint) => card('<h3>' + label + '</h3><p class="muted">' + hint + '</p>' + mark(t.settings[key] === "0" ? "Desligada" : "Ligada", t.settings[key] === "0" ? "alert" : "good") + form("rh_setting", hidden("key", key) + hidden("value", t.settings[key] === "0" ? "1" : "0"), t.settings[key] === "0" ? "Ligar" : "Desligar"));
  return heading("Pendências") + card(t.tasks.length ? '<div class="table">' + t.tasks.map(x => '<div class="row"><span>' + esc(x.text) + '</span>' + (x.project ? '<button class="secondary" data-rh-project="' + x.project + '">Abrir</button>' : x.page ? '<button class="secondary" data-page="' + x.page + '">Abrir</button>' : x.candidate ? '<button class="secondary" data-rh-open="' + x.candidate + '">Abrir perfil</button>' : "") + '</div>').join("") + '</div>' : "<p>Nenhuma pendência. Tudo em dia.</p>") +
    heading("Automações") + '<p class="muted">Rotinas que reduzem trabalho manual. Todas são registradas e podem ser desligadas; nenhuma toma decisão de contratação.</p>' +
    grid([toggle("rh_auto_parse", "Ler currículos automaticamente", "Extrai texto e estrutura o perfil ao receber o currículo. Se falhar, o arquivo fica guardado para revisão."),
      toggle("rh_auto_dedupe", "Detectar cadastros duplicados", "Compara WhatsApp, e-mail, nome e arquivo. Nunca mescla sozinho."),
      toggle("rh_auto_suggest", "Sugerir candidatos para vagas", "Mostra compatíveis do banco de talentos ao abrir uma vaga.")]) +
    heading("Registro das automações") + card(t.log.length ? '<div class="table">' + t.log.map(l => '<div class="row"><span>' + esc(l.key) + ' · ' + esc(l.detail) + '</span><small>' + rhDt(l.created) + '</small></div>').join("") + '</div>' : "<p>Sem registros.</p>");
}
function rhSettings() {
  const s = model.settings_rh || {}, f = (model.public || {}).features || {};
  const feat = (key, label, hint) => card('<h3>' + label + '</h3><p class="muted">' + hint + '</p>' + mark(f[key] ? "Ativo" : "Reservado (desativado)", f[key] ? "good" : "") + form("rh_setting", hidden("key", "feature_" + key) + hidden("value", f[key] ? "0" : "1"), f[key] ? "Desativar" : "Ativar"));
  return heading("Configurações") + heading("Identidade e contato da Capital Nutri") + card('<p class="muted">Aparecem no portal, no aviso de privacidade e no botão de WhatsApp. O botão “Falar com a Capital Nutri RH” só aparece depois que o WhatsApp for informado.</p>' +
    form("rh_identity", fields(input("company_legal_name", "Razão social", s.company_legal_name || "", "text", false), input("company_trade_name", "Nome fantasia", s.company_trade_name || "", "text", false), input("company_cnpj", "CNPJ", s.company_cnpj || "", "text", false),
      input("company_address", "Endereço da sede", s.company_address || "", "text", false), input("support_whatsapp", "WhatsApp da Capital Nutri (DDD + número)", s.support_whatsapp || "", "tel", false),
      input("support_email", "E-mail de atendimento", s.support_email || "", "email", false), input("privacy_email", "E-mail de privacidade (LGPD)", s.privacy_email || "", "email", false)), "Salvar identidade")) +
    heading("Prazos de retenção (LGPD)") + card(form("rh_setting", hidden("key", "rh_retention_months") + input("value", "Meses para guardar candidaturas sem banco de talentos", s.rh_retention_months || 12, "number"), "Salvar") + form("rh_setting", hidden("key", "rh_bank_retention_months") + input("value", "Meses para guardar quem está no banco de talentos", s.rh_bank_retention_months || 24, "number"), "Salvar") + '<p class="muted">Depois do prazo, os dados são anonimizados automaticamente (quem estiver em processo ativo ou contratado é preservado).</p>') +
    heading("Módulos") + '<p class="muted">O marketplace original (vagas públicas, freelancers, serviços, financeiro e empresas fundadoras) está preservado e pode ser reativado sem perder dados.</p>' +
    grid([feat("marketplace", "Marketplace Vook", "Vagas e demandas públicas, convites, avaliações, selos, Vook Scan."), feat("finance", "Financeiro e cobranças", "Preços, pacotes, assinaturas, garantia e controle financeiro."), feat("founders", "Empresas fundadoras e pré-cadastro comercial", "CRM de empresas e landing comercial.")]) +
    card('<h3>Integrações</h3><p><strong>E-mail:</strong> ' + (model.mail ? "ativo (" + esc(model.mail) + ")" : "não configurado (defina BREVO_API_KEY)") + '</p><p><strong>WhatsApp:</strong> links manuais (sem custo). API oficial: preparada, não ativa.</p><p><strong>Leitura de currículos:</strong> regras próprias, sem API paga' + '. OCR de fotos no navegador da equipe, gratuito.</p>');
}
function rhPage() {
  switch (page) {
    case "rh_dash": return rhDash();
    case "rh_talent": return rhTalent();
    case "rh_temp": return rhTalent(true);
    case "rh_projects": return rhProjects();
    case "rh_interviews": return rhInterviews();
    case "rh_clients": return rhClients();
    case "rh_staff": return rhStaff();
    case "rh_msgs": return rhMsgs();
    case "rh_tasks": return rhTasks();
    case "rh_settings": return rhSettings();
  }
  return rhDash();
}

/* ---------------- Perfis não administrativos ---------------- */
function rhMe() {
  const me = rhGet("me");
  if (!me) return heading("Meu cadastro") + rhLoading();
  if (!me.linked) return hero("Capital Nutri RH", "Acompanhe seu cadastro", "Use o protocolo que você recebeu ao enviar o currículo e o WhatsApp informado.") +
    card(form("rh_me_claim", fields(input("protocol", "Protocolo (ex.: CNR-AB12CD)"), input("phone", "WhatsApp informado no currículo", "", "tel")), "Vincular meu cadastro") + '<p class="muted">Ainda não enviou o currículo? <a href="/curriculo">Envie aqui</a>.</p>');
  return heading("Meu cadastro") + card('<p>Protocolo <strong>' + esc(me.protocol) + '</strong> · ' + esc(me.primary_role) + '</p>' + form("rh_me_update", fields(input("phone", "WhatsApp", me.phone), input("email", "E-mail", me.email, "email", false), input("city", "Cidade", me.city), input("neighborhood", "Bairro", me.neighborhood, "text", false),
      select("availability", "Disponibilidade", Object.entries(me.availability_options), me.availability), input("salary", "Pretensão salarial (R$)", me.salary || 0, "number", false)) + check("temp_ok", "Aceito trabalhos temporários", me.temp_ok) +
      check("bank_consent", "Quero ficar no banco de talentos para futuras vagas", me.bank_consent), "Salvar alterações")) +
    heading("Minhas oportunidades") + card(me.applications.length ? me.applications.map(a => '<p><strong>' + esc(a.role) + '</strong> · ' + mark(a.stage_name, a.stage === "contratado" ? "good" : "") + '</p>').join("") : "<p>Você ainda não está em nenhum processo. Se surgir uma vaga com o seu perfil, a equipe entra em contato.</p>") +
    card(detail("Excluir meus dados", '<p>Remove seu currículo e seus dados pessoais do sistema (LGPD).</p>' + form("rh_me_delete", check("confirm", "Confirmo a exclusão definitiva dos meus dados"), "Excluir meus dados")));
}
function rhClientPage() {
  const v = rhGet("my_client");
  if (!v) return heading("Meus processos") + rhLoading();
  if (v.error) return empty(esc(v.error));
  return heading("Processos seletivos da sua empresa") + '<p class="muted">Você vê os candidatos que a Capital Nutri já pré-selecionou para a sua empresa.</p>' + grid(v.projects.length ? v.projects.map(p => card('<h3>' + esc(p.title) + '</h3><p>' + esc(p.client) + (p.unit ? " · " + esc(p.unit) : "") + ' · ' + esc(p.status) + '</p><p><strong>' + p.hired + ' de ' + p.total + '</strong> vaga(s) preenchida(s)</p>' +
    p.openings.map(o => '<p>' + esc(o.role) + ': ' + o.hired + '/' + o.quantity + '</p>').join("") + '<h3>Candidatos pré-selecionados</h3>' + (p.shortlist.map(s => '<p>' + esc(s.name) + ' · ' + esc(s.role) + ' · ' + mark(s.stage) + '</p>').join("") || '<p>Nenhum ainda.</p>'))) : [empty("Nenhum processo seletivo no momento.")]) +
    heading("Colaboradores") + card(v.employees.map(e => '<p>' + esc(e.name) + ' · ' + esc(e.role) + ' · ' + esc(e.status) + '</p>').join("") || "<p>Nenhum colaborador cadastrado.</p>");
}

/* ---------------- Interações ---------------- */
function rhPayload(action, data, payload) {
  const bool = k => { payload[k] = data.has(k); };
  if (action === "rh_candidate_update") bool("temp_ok");
  if (action === "rh_opening_save") { bool("temporary"); bool("public"); }
  if (action === "rh_client_save") bool("active");
  if (action === "rh_me_update") { bool("temp_ok"); bool("bank_consent"); }
  if (["rh_candidate_delete", "rh_me_delete"].includes(action)) bool("confirm");
  if (action === "rh_project_save" && data.has("lines")) {
    payload.openings = String(data.get("lines")).split("\n").map(l => l.trim()).filter(Boolean).map(l => { const [role, qty, years, req] = l.split(";").map(x => x.trim()); return {role, quantity: Number(qty) || 1, min_years: Number(years) || 0, requirements: req || "", temporary: data.has("temporary"), public: data.has("public")}; });
    delete payload.lines; delete payload.temporary; delete payload.public;
  }
  if (action === "rh_interview_save") { payload.starts = Math.floor(new Date(data.get("starts_local")).getTime() / 1000); delete payload.starts_local; if (!payload.starts) throw new Error("Informe data e hora da entrevista."); }
  if (action === "rh_interview_eval") {
    payload.scores = {}; for (const [k, v] of data.entries()) if (k.startsWith("score:") && v) { payload.scores[k.slice(6)] = Number(v); delete payload[k]; }
  }
  if (action === "rh_questionnaire_save") { payload.criteria = String(data.get("criteria_text") || "").split("\n").map(x => x.trim()).filter(Boolean); delete payload.criteria_text; }
}
document.addEventListener("click", async event => {
  const t = event.target.closest("button, a"); if (!t) return;
  const d = t.dataset;
  if ("rhOpen" in d) { RH.cand = Number(d.rhOpen); if (!["rh_talent", "rh_temp"].includes(page)) page = "rh_talent"; render(); window.scrollTo(0, 0); }
  else if ("rhBack" in d) { if (d.rhBack === "cand") RH.cand = 0; else { RH.proj = 0; RH.opening = 0; RH.compare = 0; RH.match = 0; } render(); window.scrollTo(0, 0); }
  else if ("rhProject" in d) { RH.proj = Number(d.rhProject); RH.opening = 0; RH.match = 0; RH.compare = 0; page = "rh_projects"; RH.cand = 0; render(); window.scrollTo(0, 0); }
  else if ("rhTab" in d) { RH.tab = d.rhTab; render(); }
  else if ("rhClear" in d) { RH.q = ""; RH.f = {}; render(); }
  else if ("rhMatch" in d) { RH.opening = Number(d.rhMatch); RH.match = Number(d.rhMatch); render(); }
  else if ("rhFilter" in d) { RH.opening = Number(d.rhFilter); render(); }
  else if ("rhCompare" in d) { RH.compare = Number(d.rhCompare); render(); }
  else if ("rhWa" in d) { api("rh_wa_log", {id: Number(d.rhWa), template: "contato direto", body: "Abriu o WhatsApp pelo perfil"}).catch(() => {}); }
  else if ("rhOcr" in d) {
    const status = document.querySelector("[data-rh-ocr-status]"); t.disabled = true;
    try {
      const f = (rhGet("candidate/" + RH.cand).files || []).find(x => x.mime.startsWith("image/")); if (!f) throw new Error("Não há imagem para ler.");
      status.textContent = "Baixando imagem...";
      const blob = await (await fetch("/api/rh/file/" + f.id)).blob();
      const prepared = await VookScan.prepare(new File([blob], f.name, {type: f.mime}), 1e7);
      const text = await VookScan.recognize(prepared.ocr, (s, p) => { status.textContent = (s === "recognizing text" ? "Lendo" : "Preparando leitura") + (p ? " · " + Math.round(p * 100) + "%" : "..."); });
      await act("rh_cv_text", {id: Number(d.rhOcr), text});
      RH.ocr = "";
    } catch (e) { RH.ocr = e.message || "Não foi possível ler."; render(); }
  }
  else if ("rhwaOpen" in d || "rhwaCopy" in d) {
    const box = t.closest("[data-rhwa]"), text = box.querySelector("[data-rhwa-text]").value;
    if ("rhwaCopy" in d) { try { await navigator.clipboard.writeText(text); flash("Mensagem copiada.", true); } catch { flash("Não foi possível copiar."); } return; }
    window.open(waUrl(box.dataset.phone, text), "_blank", "noopener");
    api("rh_wa_log", {id: Number(box.dataset.cand), template: box.querySelector("[data-rhwa-select]").value, body: text}).catch(() => {});
  }
}, true);
document.addEventListener("change", event => {
  const mv = event.target.closest("[data-rh-move]");
  if (mv) {
    const id = Number(mv.dataset.rhMove), v = mv.value;
    (["reprovado", "desistiu"].includes(v) ? act("rh_close", {application: id, result: v, note: ""}) : act("rh_move", {application: id, stage: v, note: ""})).catch(e => { flash(e.message); render(); });
    return;
  }
  const sel = event.target.closest("[data-rhwa-select]");
  if (sel) {
    const box = sel.closest("[data-rhwa]"), tpl = (model.templates || []).find(t => t.key === sel.value);
    if (tpl) box.querySelector("[data-rhwa-text]").value = rhFill(tpl.body, JSON.parse(box.dataset.ctx));
  }
});
document.addEventListener("submit", event => {
  const form = event.target;
  if (form.id !== "rh-search") return;
  event.preventDefault(); event.stopImmediatePropagation();
  const d = new FormData(form);
  RH.q = String(d.get("q") || "").trim();
  RH.f = {};
  for (const k of ["role", "min_years", "availability", "status", "city"]) if (d.get(k)) RH.f[k] = d.get(k);
  for (const k of ["temp", "bank", "immediate"]) if (d.has(k)) RH.f[k] = "1";
  render();
}, true);
