const app = document.querySelector("#app");
const notice = document.querySelector("#notice");
const money = new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL",maximumFractionDigits:0});
const roles = {worker:"Profissional",company:"Empresa",admin:"Administração"};
const nav = {
  worker: {home:"Encontrar vagas",processes:"Minhas seleções",profile:"Vook ID",radar:"Vook Radar"},
  company: {home:"Minhas vagas",talent:"Banco de talentos",processes:"Seleções",profile:"Empresa",radar:"Vook Radar",dashboard:"Indicadores",finance:"Financeiro"},
  admin: {home:"Visão geral",founder:"Painel do fundador",finance:"Financeiro",pricing:"Preços e regras",guarantees:"Garantias",leads:"Fundadoras",companies:"Empresas",accounts:"Contas",disputes:"Contestações",catalog:"Catálogo",scan:"Vook Scan",incidents:"Atendimento",badges:"Selos"}
};
const rhOnly = () => { const f = (model.public || {}).features || {}; return !!f.rh && !f.marketplace; };
function navFor(user) {
  const f = (model.public || {}).features || {};
  if (user.role === "admin") {
    const t = {};
    if (f.rh) Object.assign(t, {rh_dash:"Painel RH",rh_talent:"Banco de talentos",rh_projects:"Processos seletivos",rh_interviews:"Entrevistas",rh_clients:"Clientes",rh_staff:"Colaboradores",rh_temp:"Temporários",rh_msgs:"Mensagens",rh_tasks:"Pendências",rh_settings:"Configurações"});
    if (f.marketplace || !f.rh) Object.assign(t, {home:"Visão geral"}, f.finance ? {finance:"Financeiro",pricing:"Preços e regras",guarantees:"Garantias"} : {}, f.founders ? {founder:"Painel do fundador",leads:"Fundadoras"} : {},
      f.marketplace ? {companies:"Empresas",disputes:"Contestações",scan:"Vook Scan",incidents:"Atendimento",badges:"Selos"} : {});
    return Object.assign(t, {catalog:"Catálogo",accounts:"Contas"});
  }
  if (rhOnly() && user.role === "worker") return {me:"Meu cadastro"};
  if (rhOnly() && user.role === "company") return {client:"Meus processos"};
  return nav[user.role];
}
function brandHtml() {
  if (rhOnly()) return '<div class="brand" aria-label="Capital Nutri RH"><span class="brand-box"><img class="brand-rh-logo" src="/capital-nutri-logo.png" alt="Capital Nutri"></span><span class="rh-tag">RH</span></div>';
  return brand;
}
let model = {}, page = "home", query = "", selectedJob = "", mode="employment", timer;
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const mark = (value, kind="") => '<span class="chip '+kind+'">'+esc(value)+'</span>';
const button = (label, kind="primary") => '<button class="'+kind+'">'+label+'</button>';
const clicked = (action, id, label, kind="secondary") => '<button class="'+kind+'" data-action="'+action+'" data-id="'+id+'">'+label+'</button>';
const input = (name,label,value="",type="text",required=true) => '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?"required":"")+'></label>';
const area = (name,label,value="",required=true) => '<label>'+label+'<textarea name="'+name+'" '+(required?"required":"")+'>'+esc(value)+'</textarea></label>';
const check = (name,label,checked=false,value="on") => '<label class="check"><input type="checkbox" name="'+name+'" value="'+esc(value)+'" '+(checked?"checked":"")+'>'+esc(label)+'</label>';
const select = (name,label,options,value="") => '<label>'+label+'<select name="'+name+'">'+options.map(item=>{
  const [id,caption] = Array.isArray(item)?item:[item,item];
  return '<option value="'+esc(id)+'" '+(String(id)===String(value)?"selected":"")+'>'+esc(caption)+'</option>';
}).join("")+'</select></label>';
const catalogInput = (name,label,catalog,value="",required=true,multiple=false) =>
  '<label>'+label+'<input name="'+name+'" list="suggest-'+name+'" value="'+esc(value)+'" '+
  (required?"required ":"")+(multiple?"multiple ":"")+'></label>'+
  '<datalist id="suggest-'+name+'">'+catalog.map(item=>'<option value="'+esc(item)+'"></option>').join("")+'</datalist>';
const hidden = (name,value) => '<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
const form = (action,content,label) => '<form data-submit="'+action+'">'+content+'<div>'+button(label)+'</div></form>';
const fields = (...parts) => '<div class="fields">'+parts.join("")+'</div>';
const card = content => '<article class="card">'+content+'</article>';
const grid = cards => '<div class="grid">'+cards.join("")+'</div>';
const empty = message => card('<p>'+message+'</p>');
const detail = (label,body) => '<details><summary>'+label+'</summary>'+body+'</details>';
const heading = label => '<h2>'+label+'</h2>';
const hero = (tag,title,copy) => '<section class="hero"><div class="eyebrow">'+tag+'</div><h1>'+title+'</h1><p>'+copy+'</p></section>';
const brand = '<div class="brand" aria-label="Vook"><div class="brand-crop"><img alt="Vook" src="/vook-logo.png"></div></div>';
const fold = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

async function api(url, data) {
  const response = await fetch("/api/"+url, data === undefined ? {} : {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) { const error = new Error(result.error || "Não foi possível concluir."); error.data = result; throw error; }
  return result;
}
function flash(message, ok=false) {
  notice.textContent=message;
  notice.classList.toggle("error", !ok && message!=="Alteração registrada." && message!=="Pronto.");
  notice.hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>notice.hidden=true,4500);
}
async function refresh() {
  model=await api("state");
  render();
}
const params=new URLSearchParams(location.search);
let mfaStep=false, loginEmail="", resetToken=params.get("redefinir");
function login() {
  if(resetToken) return hero("Vook","Crie uma nova senha.","Use pelo menos 12 caracteres. Uma frase com palavras e números é uma boa ideia.")+
    grid([card(heading("Nova senha")+form("reset",hidden("token",resetToken)+input("password","Nova senha","","password"),"Salvar nova senha"))]);
  const preset=params.get("cadastro")==="company"?"company":"worker";
  if(rhOnly()) return hero("Capital Nutri RH","Central de Inteligência de RH","Acesso da equipe Capital Nutri, dos gestores das empresas clientes e de candidatos que querem acompanhar o cadastro.")+
    grid([card(heading("Entrar")+form("login",input("email","E-mail",loginEmail,"email")+input("password","Senha","","password")+(mfaStep?input("code","Código do aplicativo autenticador","","text"):""),"Entrar")+
      detail("Esqueci minha senha",form("forgot",input("email","E-mail da conta","","email"),"Enviar link de redefinição"))+(model.demo?'<div class="line">'+Object.entries(roles).map(([key,label])=>clicked("demo",key,label)).join("")+'</div>':"")),
      card(heading("Já enviei meu currículo")+'<p>Crie uma conta opcional para atualizar seus dados e acompanhar oportunidades.</p>'+form("register",hidden("role","worker")+input("name","Nome completo")+input("email","E-mail","","email")+input("password","Senha com pelo menos 12 caracteres","","password")+
      '<label class="check"><input type="checkbox" name="accept" required> <span>Li e aceito o <a href="/legal/rh-aviso-de-privacidade" target="_blank" rel="noopener">aviso de privacidade</a></span></label>',"Criar conta")+'<p class="muted">Ainda não enviou? <a href="/curriculo">Envie seu currículo</a>.</p>')])+'<p class="center"><a href="/curriculo">Portal de currículos</a></p>';
  return hero("Empregos · Freelance · Serviços","Sua história abre portas.","Encontre empregos, trabalhe por demanda ou ofereça seus serviços com o mesmo Vook ID.")+
  grid([
    card(heading("Entrar")+form("login",input("email","E-mail",loginEmail,"email")+input("password","Senha","","password")+
      (mfaStep?input("code","Código do aplicativo autenticador","","text"):""),"Entrar")+
      detail("Esqueci minha senha",form("forgot",input("email","E-mail da conta","","email"),"Enviar link de redefinição"))+
      (model.demo?'<div class="line">'+Object.entries(roles).map(([key,label])=>clicked("demo",key,label)).join("")+'</div>':"")),
    card(heading("Criar conta")+form("register",select("role","Tipo de conta",preset==="company"?[["company","Empresa"],["worker","Profissional"]]:[["worker","Profissional"],["company","Empresa"]])+
      input("name","Nome ou nome da empresa")+input("email","E-mail","","email")+input("password","Senha com pelo menos 12 caracteres","","password")+
      '<label class="check"><input type="checkbox" name="accept" required> <span>Li e aceito os <a href="/legal/termos-profissionais" target="_blank" rel="noopener">Termos (profissionais)</a> ou <a href="/legal/termos-empresas" target="_blank" rel="noopener">Termos (empresas)</a> e a <a href="/legal/politica-de-privacidade" target="_blank" rel="noopener">Política de Privacidade</a></span></label>',"Criar conta")+
      '<p class="muted">Profissionais usam a Vook gratuitamente.</p>')
  ])+'<p class="center"><a href="/">Conheça a Vook</a></p>';
}
function reputation(data) {
  if (!data.count) return mark("Ainda sem avaliações");
  return mark((data.average === null ? "" : "★ "+data.average.toLocaleString("pt-BR")+" · ")+data.count+(data.count===1?" avaliação":" avaliações"),"good");
}
function score(data) {
  if(!data) return "";
  return '<div>'+mark(data.score+"% de compatibilidade","good")+'</div>'+
    detail("Como o índice é calculado",data.criteria.map(criterion=>'<p>'+esc(criterion.name)+' · '+criterion.points+' de '+criterion.weight+' pontos</p>').join(""));
}
function search(label) {
  return '<form id="search">'+fields(input("query",label,query,"search",false))+'<div>'+button("Buscar","secondary")+'</div></form>';
}
function roleSearch(value){const q=fold(value);const matches=(model.profession_aliases||[]).filter(a=>fold(a.alias).includes(q)).map(a=>a.label);return [...matches,...(model.profession_meta||[]).filter(a=>fold(a.category).includes(q)).map(a=>a.label)];}
function jobSearch(job,q){return fold([job.title,job.city,job.company,job.skills,job.gig?.region].join(" ")).includes(fold(q))||roleSearch(q).includes(job.title);}
const catalog = kind => [...model.catalog.filter(item=>item.kind===kind).map(item=>item.label),...(kind==="role"?(model.profession_aliases||[]).map(a=>a.alias):[])];
function jobs() {
  if(mode!=="employment") return gigBoard();
  const company=model.user.role==="company";
  const profile=model.profile;
  const filter=fold(query);
  let list=model.jobs.filter(job=>!job.gig&&jobSearch(job,filter));
  if(!company) list=list.sort((a,b)=>(b.match?.score??0)-(a.match?.score??0));
  return (company
    ? hero("Área da empresa","Suas vagas em um só lugar.","Publique oportunidades e acompanhe candidatos até a contratação.")+
      (profile ? card(detail("Publicar vaga",form("job",fields(catalogInput("title","Cargo",catalog("role")),input("city","Cidade",profile.city),input("salary","Remuneração em reais","","number"),input("schedule","Jornada e horário"),select("contract","Tipo de contratação",model.contracts),input("skills","Competências separadas por vírgula","", "text",false),input("benefits","Benefícios","","text",false))+
      area("description","Descrição, requisitos e início")+check("urgent","Preciso de um profissional hoje"),"Publicar vaga"))) : empty("Complete o cadastro na aba Empresa para publicar."))
    : hero("Área profissional","Encontre sua próxima vaga.","Descubra oportunidades em diferentes setores e veja como cada vaga combina com o seu perfil."))+
    '<div class="stack">'+heading(company?"Vagas publicadas":"Vagas recomendadas")+search("Buscar por cargo, empresa, cidade ou competência")+'</div>'+
    (list.length?grid(list.map(job=>{
      const existing=model.processes.some(process=>process.job_id===job.id);
      return card('<div class="line">'+mark(job.contract)+(job.urgent?mark("Preciso de um profissional hoje","alert"):"")+(!job.open?mark("Encerrada"):"")+'</div>'+
        '<h3>'+esc(job.title)+'</h3><p>'+esc(job.company)+' · '+esc(job.city)+'</p>'+
        (!company?'<div class="line">'+mark(job.verified?"Empresa verificada":"Empresa não verificada")+reputation(job.reputation)+'</div>':"")+
        '<div class="price">'+money.format(job.salary)+'</div><p>'+esc(job.schedule)+'</p><p>'+esc(job.description)+'</p>'+
        (job.benefits?'<p>Benefícios · '+esc(job.benefits)+'</p>':"")+score(job.match)+
        (company?(job.open?'<div>'+clicked("close_job",job.id,"Encerrar vaga")+'</div>':""):
          existing?'<div>'+mark("Seleção já iniciada")+'</div>':profile?'<div>'+clicked("apply",job.id,"Candidatar-me","primary")+'</div>':'<p>Preencha seu passaporte para se candidatar.</p>'));
    })) : '<div class="stack">'+empty("Nenhuma vaga encontrada.")+'</div>');
}
function talent() {
  const jobs=model.jobs.filter(job=>job.open&&(job.gig?.mode??"employment")===mode && (!job.gig || job.gig.starts > Date.now()/1000));
  const job=jobs.find(item=>String(item.id)===selectedJob) || jobs[0];
  const scores=worker=>job?(job.gig?worker.gig_matches:worker.matches)[job.id]:null;
  const list=model.talent.filter(worker=>fold([worker.name,worker.roles,worker.city,worker.skills].join(" ")).includes(fold(query)))
    .filter(worker=>mode==="employment" || (job ? Boolean(scores(worker)) : worker.worked))
    .sort((a,b)=>job?(scores(b)?.score??0)-(scores(a)?.score??0):Number(b.favorite)-Number(a.favorite));
  return heading("Banco de talentos")+'<div class="stack">'+teamBox()+search("Buscar por função, cidade ou competência")+
    (job?select("job_filter","Compatibilidade para a vaga",jobs.map(item=>[item.id,item.title+" · "+item.city]),job.id):"")+'</div>'+
    grid(list.length?list.map(worker=>card(
      '<h3>'+esc(worker.name)+'</h3><p>'+esc(worker.roles)+' · '+esc(worker.city)+'</p><p>'+esc(worker.experience)+'</p>'+
      '<div class="line">'+mark(worker.availability)+reputation(worker.reputation)+'</div>'+
      (job?score(scores(worker)):"")+checks(...worker.badges.map(label=>mark(label,"good")))+(mode!=="employment"?'<div>'+reputation(mode==="service"?worker.service_reputation:worker.freelance_reputation)+'</div>':"")+'<div class="line">'+clicked("favorite",worker.user_id,worker.favorite?"Remover favorito":"Favoritar")+
      (job&&!model.processes.some(p=>p.job_id===job.id&&p.worker_id===worker.user_id)?clicked("invite",job.id+":"+worker.user_id,"Convidar","primary"):"")+'</div>'+teamOptions(worker))):
      [empty("Nenhum perfil disponível com esses filtros.")]);
}
function transition(item,stage,label) {
  return form("transition",hidden("process",item.id)+hidden("stage",stage)+
    (stage==="interview"?input("interview","Data e hora local da entrevista","","datetime-local"):""),label);
}
function processActions(item) {
  const company=model.user.role==="company";
  const set={
    invited:company?[]:[["accepted","Aceitar convite"],["closed","Recusar convite"]],
    applied:company?[["accepted","Avançar candidatura"],["closed","Encerrar candidatura"]]:[],
    accepted:company?[["interview","Registrar entrevista"]]:[],
    interview:company?[["offer","Enviar proposta"]]:[],
    offer:company?[]:[["agreed","Aceitar proposta"],["closed","Recusar proposta"]],
    agreed:company?[["hired","Confirmar contratação"]]:[],
    hired:company?[["completed","Registrar experiência concluída"]]:[]
  };
  let actions=item.gig?gigActions(item):(set[item.stage]??[]).map(([stage,label])=>stage==="hired"?hireForm(item):transition(item,stage,label)).join("")+employmentExtras(item);
  if(item.stage==="completed"&&!item.reviewed&&item.review_deadline>Date.now()/1000)
    actions+=detail("Avaliar experiência",form("review",hidden("process",item.id)+
      select("stars","Sua avaliação",[5,4,3,2,1].map(n=>[n,"★".repeat(n)+" ("+n+")"]))+
      '<div class="line">'+model.praise.map(tag=>check("praise",tag,false,tag)).join("")+'</div>',"Enviar avaliação"));
  return actions;
}
function processes() {
  return heading("Processos seletivos")+grid(model.processes.length?model.processes.map(item=>card(
    '<div>'+mark(model.stages[item.stage],"good")+'</div><h3>'+esc(item.title)+'</h3><p>'+
    esc(model.user.role==="company"?item.worker:item.company)+'</p>'+
    (item.interview?'<p>Entrevista · '+esc(new Date(item.interview).toLocaleString("pt-BR"))+'</p>':"")+
    processActions(item)+(item.stage!=="closed"?detail("Conversa",item.messages.map(message=>'<p><strong>'+
      (message.author===model.user.id?"Você":esc(model.user.role==="company"?item.worker:item.company))+
      '</strong> · '+esc(message.body)+'</p>').join("")+
      form("message",hidden("process",item.id)+input("body","Mensagem"),"Enviar mensagem")):"")+safety(item)
  )):[empty("Você ainda não tem processos seletivos.")]);
}
function profileProgress(p){const percent=Math.round([p.city,p.roles,p.skills,p.experience,p.salary,p.contract,p.availability].filter(Boolean).length/7*100);return `<p>Seu perfil · ${percent}% preenchido</p><div class="progress" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><progress value="${percent}" max="100"></progress></div>`;}
function profile() {
  const company=model.user.role==="company", p=model.profile??{};
  const phone=input("phone","WhatsApp com DDD (opcional)",model.user.phone||"","tel",false);
  const profileFields=company?fields(input("name","Nome fantasia",model.user.name),input("city","Cidade",p.city),phone,
    select("segment","Segmento",catalog("segment"),p.segment),input("cnpj","CNPJ",p.cnpj,"text",false))+
    area("description","Sobre a empresa",p.description,false)
    :fields(input("name","Nome",model.user.name),input("city","Cidade",p.city),
      rolePicker(p.roles), input("skills","Competências separadas por vírgula",p.skills,"text",false),phone,
      input("salary","Pretensão salarial em reais",p.salary??0,"number"),select("contract","Tipo de contratação",model.contracts,p.contract),
      select("availability","Disponibilidade",model.availability,p.availability))+
      area("experience","Experiência",p.experience,false)+check("visible","Mostrar meu perfil na busca das empresas",p.visible)+
      '<p>O status de empregado aberto a propostas retira o perfil da busca.</p>';
  const publicUrl=model.passport ? location.origin+"/?passaporte="+encodeURIComponent(model.passport) : "";
  const history=model.processes.filter(item=>["hired","completed"].includes(item.stage));
  return heading(company?"Minha empresa":"Vook ID · Passaporte Profissional")+'<div class="stack">'+
    card((company?"":"<p>VOOK-"+String(model.user.id).padStart(6,"0")+"</p>"+profileProgress(p))+form("profile",profileFields,"Salvar perfil"))+
    (!company&&model.profile?card('<h3>Compartilhar passaporte</h3><p>O link inclui nome, cidade, funções, competências e experiência declarada.</p>'+
      (publicUrl?'<a href="'+esc(publicUrl)+'">Abrir passaporte compartilhável</a>':"")+
      '<div>'+clicked("passport",0,publicUrl?"Revogar link":"Criar link")+'</div>'):"")+
    card('<h3>Histórico de contratações</h3>'+(history.length?history.map(item=>'<p>'+esc(item.title)+' · '+esc(company?item.worker:item.company)+(item.gig?' · '+esc(modes[item.gig.mode]):'')+'</p>').join(""):'<p>Nenhuma contratação registrada.</p>'))+
    card('<h3>Reputação</h3><div>'+reputation(model.reputation)+'</div><p>A média aparece a partir de três avaliadores diferentes.</p>'+
      model.reputation.received.map(review=>'<p><strong class="stars">'+("★".repeat(review.stars))+'</strong> '+esc(review.praise.split(",").join(" · "))+'</p>'+
        detail("Contestar avaliação",form("dispute",hidden("review",review.id)+area("reason","Motivo"),"Enviar contestação"))).join(""))+card(detail("Sugerir profissão",form("profession_suggest",input("label","Nova profissão"),"Enviar sugestão")))+(company?"":gigProfile())+shareCard()+card(detail("Conta e segurança",passwordForm()+'<p class="muted">Para exportar ou excluir seus dados, escreva para a equipe Vook (LGPD, art. 18).</p>'))+'</div>';
}
function plans(admin=false) {
  return heading("Planos empresariais")+grid(model.plans.map(plan=>card('<h3>'+esc(plan.name)+'</h3><div class="price">'+money.format(plan.price)+'</div><p>'+esc(plan.terms)+'</p>'+
    (admin?detail("Editar plano",form("plan",hidden("plan",plan.id)+input("name","Nome",plan.name)+input("price","Preço em reais",plan.price,"number")+area("terms","Condições",plan.terms),"Salvar plano")):
    '<p>Cobrança ainda indisponível.</p>'))));
}
function professionAdmin(){return card(heading("Profissões · revisão e categorias")+form("profession_admin",fields(select("operation","Operação",[["approve","Adicionar / aprovar"],["reject","Rejeitar sugestão"],["alias","Associar sinônimo"],["edit","Editar categoria"]]),input("label","Nome da profissão"),input("category","Categoria","","text",false),input("cbo","CBO (referência validada)","","text",false),input("target","Profissão de destino (sinônimo)","","text",false)),"Salvar catálogo")+(model.profession_suggestions||[]).map(s=>`<p>${esc(s.label)} · ${esc(s.status)} · ${esc(s.source)}</p>`).join("")+detail("Catálogo por categoria",(model.profession_meta||[]).map(m=>`<p>${esc(m.label)} · ${esc(m.category)} ${esc(m.cbo||"")}</p>`).join("")));}
function admin() {
  if(page.startsWith("rh_")) return rhPage();
  switch(page) {
    case "scan":case "incidents":case "badges":return adminGigs();
    case "plans":return plans(true);
    case "finance":return adminFinance();
    case "pricing":return adminPricing();
    case "guarantees":return adminGuarantees();
    case "leads":return adminLeads();
    case "founder":return founderPanel();
    case "accounts":return adminAccounts();
    case "catalog":return heading("Catálogo")+'<div class="stack">'+card(form("catalog",fields(select("kind","Tipo",[["segment","Segmento"],["role","Função"],["skill","Competência"]]),input("label","Nome")),"Adicionar"))+
      professionAdmin()+cboImport()+'</div>';
    case "companies":return heading("Empresas")+grid(model.companies.map(company=>card('<h3>'+esc(company.name)+'</h3><p>'+esc(company.segment)+' · '+esc(company.city)+'</p><p>CNPJ · '+esc(company.cnpj||"Não informado")+' · '+company.jobs+' vaga(s) · '+(company.commercial_version?'condições aceitas':'condições não aceitas')+'</p>'+
      '<div>'+clicked("verify",company.user_id,company.verified?"Revogar verificação":"Marcar como verificada")+'</div>')));
    case "disputes":return heading("Contestações")+grid(model.disputes.length?model.disputes.map(item=>card(
      '<h3>Avaliação '+item.review_id+'</h3><p>'+esc(item.reason)+'</p><p>'+item.stars+' de 5 · '+esc(item.praise)+'</p>'+
      (item.status==="pending"?'<div class="line">'+clicked("resolve",item.review_id+":maintained","Manter avaliação")+clicked("resolve",item.review_id+":removed","Remover avaliação")+'</div>':mark(item.status==="removed"?"Removida":"Mantida")))):[empty("Nenhuma contestação registrada.")]);
    default:return hero("Administração","Operação Vook","Acompanhe a atividade do marketplace e modere avaliações.")+
      grid(Object.entries(model.metrics).map(([label,count])=>card('<div class="metric"><strong>'+count+'</strong><p>'+label+'</p></div>')));
  }
}
function render() {
  const user=model.user;
  if(user&&page==="home"&&rhOnly()) page=user.role==="admin"?"rh_dash":user.role==="worker"?"me":"client";
  const tabs=user? navFor(user):null;
  const pages={home:jobs,talent,processes,profile,plans,radar,dashboard,finance:companyFinance,me:rhMe,client:rhClientPage};
  document.title=((model.public||{}).brand||"Vook")+" · App";
  if(rhOnly()){const ic=document.querySelector('link[rel=icon]');if(ic&&!ic.href.includes("icon-rh"))ic.href="/icon-rh.svg";}
  const pilot=model.pilot?'<span class="pilot-badge">Fase piloto</span>':"";
  const verify=user&&!user.email_verified&&user.role!=="admin"?'<div class="verify-banner"><span>Confirme seu e-mail para proteger sua conta'+(model.require_verified?' e liberar publicações e candidaturas':'')+'.</span>'+clicked("verify_resend",0,"Reenviar link")+'</div>':"";
  app.innerHTML='<header><div class="top">'+brandHtml()+(rhOnly()?"":pilot)+(user?'<div class="account"><span>'+esc(user.name)+' · '+roles[user.role]+'</span>'+clicked("logout",0,"Sair")+'</div>':"")+'</div></header>'+VookExperience.settings()+
    (model.demo?'<div class="demo">Demonstração com dados fictícios. Use informações de teste.</div>':"")+verify+
    (tabs&&!model.mfa_pending?'<nav aria-label="Navegação principal"><div class="tabs">'+Object.entries(tabs).map(([key,label])=>
      '<button data-page="'+key+'" class="'+(key===page?"active":"")+'" '+(key===page?'aria-current="page"':"")+'>'+label+'</button>').join("")+'</div></nav>':"")+
    '<main>'+(user&&user.role!=="admin"&&["home","talent"].includes(page)?catalogMode():"")+(user?(model.mfa_pending?mfaGate():user.role==="admin"?admin():(pages[page]||jobs)()):login())+'</main>'+waFab();
}
async function act(action,data) {
  let result;
  try { result=await api(action,data); }
  catch(error) {
    if(action==="login"&&error.data?.mfa){mfaStep=true;loginEmail=data.email;render();}
    throw error;
  }
  lastResult=result;
  if(["login","register","logout"].includes(action)) { page="home";query="";selectedJob="";mode="employment";mfaStep=false;founderData=null; }
  if(action==="register") page=rhOnly()?"me":"profile";
  if(action.startsWith("rh_")||action.startsWith("w_")) rhReset();
  if(action==="reset"){resetToken=null;history.replaceState(null,"","/app");}
  if(action==="password"){page="home";}
  if(action.startsWith("c_")||action.startsWith("l_")) founderData=null;
  await refresh();
  flash(result.message||(["login","logout"].includes(action)?"Pronto.":"Alteração registrada."),true);
  VookExperience.success(action,data,model);
}
app.addEventListener("click",async event=>{
  const target=event.target.closest("button");
  if(!target) return;
  if(target.dataset.page){ page=target.dataset.page;query="";lastResult=null;if(page==="founder")founderData=null;render();window.scrollTo(0,0);return; }
  if(target.dataset.mode){ mode=target.dataset.mode;query="";selectedJob="";render();return; }
  const action=target.dataset.action;
  if(!action) return;
  const [id,extra]=target.dataset.id.split(":");
  const payloads={g_follow:{id},g_scan_remove:{id},g_slot_remove:{id},g_member:{team:id,worker:extra},demo:{email:id+"@vook.test",password:"Vook-demo-2026"},apply:{job:id},
    invite:{job:id,worker:extra},close_job:{job:id},favorite:{worker:id},verify:{company:id},resolve:{review:id,decision:extra},
    start:{process:id},block:{process:id},c_renew:{id},c_agreement_cancel:{id},c_coupon_toggle:{code:id},admin_user:{user:id,op:extra},
    c_invoice:{},mfa_setup:{},mail_test:{},verify_resend:{},g_read:{}};
  target.disabled=true;
  try{await act(action==="demo"?"login":action,payloads[action]??{});}
  catch(error){flash(error.message);target.disabled=false;}
});
app.addEventListener("change",event=>{
  if(event.target.name==="job_filter"){selectedJob=event.target.value;render();}
  if(event.target.name==="lead_filter"){leadFilter=event.target.value;render();}
});
app.addEventListener("submit",async event=>{
  const form=event.target;
  event.preventDefault();
  const data=new FormData(form);
  if(form.id==="search"){query=data.get("query");render();return;}
  if(form.id==="founder-filters"){founderQuery=new URLSearchParams([...data].filter(([,v])=>v)).toString();founderData=null;render();return;}
  const target=event.submitter;
  if(target) target.disabled=true;
  const action=form.dataset.submit;
  const payload=Object.fromEntries(data);
  if(action==="review") payload.praise=data.getAll("praise");
  if(action==="profile") payload.visible=data.has("visible");
  if(action==="job") payload.urgent=data.has("urgent");
  if(action==="register") payload.accept=data.has("accept");
  try{await gigPayload(action,data,payload);commercePayload(action,data,payload);rhPayload(action,data,payload);await act(action,payload);}
  catch(error){flash(error.message);if(target) target.disabled=false;}
});
const passport=params.get("passaporte");
if(params.get("verificado")){setTimeout(()=>flash(params.get("verificado")==="1"?"E-mail confirmado. Obrigado!":"Link de confirmação inválido ou expirado.",params.get("verificado")==="1"),400);history.replaceState(null,"","/app");}
if(passport){
  api("passport/"+encodeURIComponent(passport)).then(p=>{
    app.innerHTML='<header><div class="top">'+brand+'</div></header><main>'+
      hero(esc(p.vook_id),esc(p.name),esc(p.roles)+" · "+esc(p.city))+
      card('<h2>Experiência e competências</h2><p>'+esc(p.experience)+'</p><p>'+esc(p.skills)+'</p><div>'+reputation(p.reputation)+'</div><div class="line">'+
      [...p.badges,...p.reputation.praise].map(tag=>mark(tag,"good")).join("")+'</div>')+'</main>';
  }).catch(error=>app.textContent=error.message);
}else{
  refresh().then(()=>{if(params.get("cadastro")&&!model.user)document.querySelector('[data-submit="register"] input[name="name"]')?.focus();})
    .catch(()=>app.textContent="Conecte-se ao servidor do Vook para continuar.");
}
if("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(()=>{});

function rolePicker(value){
  const chosen=String(value||"").split(",").map(x=>x.trim()).filter(Boolean);
  return '<div class="role-picker"><label>Funções (escolha uma ou mais)<input name="role_search" type="search" autocomplete="off" placeholder="Digite: padeiro, garçom, eletricista..." aria-describedby="role-hint"></label>'+
    '<div class="role-suggest" role="listbox" aria-label="Sugestões de profissões"></div>'+
    '<div class="line role-chips" aria-live="polite">'+chosen.map(r=>'<button type="button" class="chip-btn" data-remove-role="'+esc(r)+'" aria-label="Remover '+esc(r)+'">'+esc(r)+' ✕</button>').join("")+'</div>'+
    '<input type="hidden" name="roles" value="'+esc(chosen.join(", "))+'"><p id="role-hint" class="muted">Busca sem acentos e por sinônimos. Não achou? Digite e tecle Enter para sugerir.</p></div>';
}
function roleMatches(q){
  const f=fold(q).trim(); if(f.length<2) return [];
  const labels=model.catalog.filter(i=>i.kind==="role").map(i=>i.label);
  const direct=labels.filter(l=>fold(l).includes(f));
  const alias=(model.profession_aliases||[]).filter(a=>a.alias.includes(f)).map(a=>a.label);
  const cat=(model.profession_meta||[]).filter(m=>fold(m.category).includes(f)).map(m=>m.label);
  return [...new Set([...direct.sort((a,b)=>fold(a).indexOf(f)-fold(b).indexOf(f)),...alias,...cat])].slice(0,8);
}
function setRoles(box,list){
  box.querySelector('[name="roles"]').value=[...new Set(list)].join(", ");
  box.querySelector(".role-chips").innerHTML=[...new Set(list)].map(r=>'<button type="button" class="chip-btn" data-remove-role="'+esc(r)+'" aria-label="Remover '+esc(r)+'">'+esc(r)+' ✕</button>').join("");
}
function currentRoles(box){return box.querySelector('[name="roles"]').value.split(",").map(x=>x.trim()).filter(Boolean);}
app.addEventListener("input",event=>{
  if(event.target.name!=="role_search") return;
  const box=event.target.closest(".role-picker");
  box.querySelector(".role-suggest").innerHTML=roleMatches(event.target.value).map(r=>'<button type="button" class="suggest" data-add-role="'+esc(r)+'">'+esc(r)+'</button>').join("");
});
app.addEventListener("keydown",event=>{
  if(event.target.name!=="role_search"||event.key!=="Enter") return;
  event.preventDefault();
  const box=event.target.closest(".role-picker"), value=event.target.value.trim();
  if(!value) return;
  const exact=roleMatches(value).find(r=>fold(r)===fold(value));
  setRoles(box,[...currentRoles(box),exact||value]);
  event.target.value="";box.querySelector(".role-suggest").innerHTML="";
});
app.addEventListener("click",event=>{
  const add=event.target.closest("[data-add-role]"), remove=event.target.closest("[data-remove-role]");
  if(!add&&!remove) return;
  const box=event.target.closest(".role-picker");
  if(add){setRoles(box,[...currentRoles(box),add.dataset.addRole]);box.querySelector('[name="role_search"]').value="";box.querySelector(".role-suggest").innerHTML="";box.querySelector('[name="role_search"]').focus();}
  else setRoles(box,currentRoles(box).filter(r=>r!==remove.dataset.removeRole));
},true);
function cboImport(){
  return card(heading("Importar tabela oficial CBO")+'<p>Baixe o arquivo <strong>CBO2002 - Ocupacao.csv</strong> no portal do Ministério do Trabalho e Emprego e envie aqui. Códigos são associados às profissões com nome idêntico; novas sugestões com correspondência exata passam a ser incluídas automaticamente. Referência atual: '+(model.cbo_count||0)+' ocupações.</p>'+
    '<form data-submit="cbo_import"><label>Arquivo CSV (separado por ponto e vírgula)<input name="upload" type="file" accept=".csv,text/csv" required></label><div>'+button("Importar")+'</div></form>'+
    detail("Histórico do catálogo",(model.profession_history||[]).map(h=>'<p>'+new Date(h.created*1000).toLocaleDateString("pt-BR")+' · '+esc(h.label)+' · '+esc(h.operation)+' · '+esc(h.detail)+'</p>').join("")||'<p>Sem alterações.</p>'));
}
