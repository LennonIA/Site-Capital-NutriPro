const modes = {employment:"Vook Empregos",freelance:"Vook Freelance",service:"Vook Serviços"};
const when = seconds => new Date(seconds*1000).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"});
const dates = () => fields(input("starts","Início (data e hora local)","","datetime-local"),input("ends","Fim (data e hora local)","","datetime-local"));
const checks = (...parts) => '<div class="line">'+parts.join("")+'</div>';
function catalogMode() {
  return '<div class="mode-picker" aria-label="Modalidades">'+Object.entries(modes).map(([key,label])=>
    '<button data-mode="'+key+'" class="'+(mode===key?"current":"")+'" aria-pressed="'+(mode===key)+'">'+label+'</button>').join("")+'</div>';
}
function gigBoard() {
  const business=model.user.role==="company", isFreelance=mode==="freelance";
  const list=model.jobs.filter(job=>job.gig?.mode===mode && (business || job.gig.starts>Date.now()/1000) &&
    jobSearch(job,query))
    .sort((a,b)=>business?b.id-a.id:(b.match?.score??-1)-(a.match?.score??-1));
  const businessForm=model.profile?detail("Publicar demanda",form("g_job",hidden("mode",mode)+fields(
    catalogInput("title","Função",catalog("role")),input("city","Cidade",model.profile.city),input("region","Bairro ou região"),
    input("salary","Valor oferecido em reais","","number"),select("price_unit","Unidade",Object.entries(model.units)),
    select("contract","Modalidade declarada",model.kinds[mode]),input("skills","Competências","","text",false))+
    dates()+area("description","Atividades")+area("conditions","Condições, local de encontro aproximado e acordos")+
    '<p>Escolha o enquadramento conforme as condições reais da atividade. O trabalho temporário pela Lei nº 6.019 exige uma empresa de trabalho temporário.</p>'+
    check("ack","Confirmo que a modalidade será avaliada antes da contratação"),"Publicar demanda")):
    '<p>Complete o cadastro na aba Empresa para publicar.</p>';
  return hero(modes[mode],business?(isFreelance?"Reforce sua equipe na data certa.":"Encontre quem pode executar seu serviço."):
    (isFreelance?"Escolha trabalhos que cabem na sua agenda.":"Encontre serviços para o seu perfil."),
    business?"Publique uma demanda, confira o Vook Match e combine os detalhes com o profissional.":
    "Confira horários, valor e condições antes de manifestar interesse.")+
    (business?card(businessForm):"")+
    '<div class="stack">'+heading(business?"Demandas publicadas":"Demandas disponíveis")+search("Buscar por função, cidade, empresa ou região")+'</div>'+
    grid(list.length?list.map(job=>{
      const d=job.gig, existing=model.processes.some(item=>item.job_id===job.id);
      return card(checks(mark(job.contract),d.starts<Date.now()/1000+86400&&job.open&&d.starts>Date.now()/1000?mark("Nas próximas 24 h","alert"):"",
          !job.open?mark("Encerrada"):d.starts<=Date.now()/1000?mark("Prazo encerrado"):"")+
        '<h3>'+esc(job.title)+'</h3><p>'+esc(job.company)+' · '+esc(job.city)+' · '+esc(d.region)+'</p>'+
        '<div class="price">'+money.format(job.salary)+' <small>por '+esc(model.units[d.price_unit].toLowerCase())+'</small></div>'+
        '<p>'+when(d.starts)+' → '+when(d.ends)+'</p><p>'+esc(job.description)+'</p>'+
        detail("Condições da atividade",'<p>'+esc(d.conditions)+'</p>')+
        (!business?checks(reputation(job.reputation),job.following?mark("Empresa acompanhada","good"):""):"")+score(job.match)+
        (business?job.open?'<div>'+clicked("close_job",job.id,"Encerrar demanda")+'</div>':"":
          existing?'<div>'+mark("Já está em Minhas seleções")+'</div>':job.eligible?'<div>'+clicked("apply",job.id,"Tenho interesse","primary")+'</div>':
          '<p>Ative a modalidade e informe disponibilidade em Vook ID.</p>'));
    }):[empty("Nenhuma demanda encontrada.")]);
}
function gigProfile() {
  if(!model.profile) return "";
  const g=model.gig_profile, e=model.evidence;
  return card('<h3>Preferências de Freelance e Serviços</h3>'+
      form("g_profile",checks(check("freelance","Participar do Vook Freelance",g.freelance),check("service","Participar do Vook Serviços",g.service),
        check("immediate","Disponível nas próximas 24 h",g.immediate),check("radar","Receber alertas do Vook Radar",g.radar))+
        fields(input("region","Região de atendimento",g.region,"text",false),input("distance","Distância máxima declarada (km)",g.distance??0,"number"),
          input("hourly","Valor pretendido por hora",g.hourly??0,"number"),input("daily","Valor pretendido por diária",g.daily??0,"number"),
          input("project","Valor pretendido por serviço",g.project??0,"number"),input("interests","Horários de interesse",g.interests,"text",false))+
        area("portfolio","Portfólio declarado",g.portfolio,false)+area("references_note","Referências declaradas sem contatos de terceiros",g.references_note,false),
        "Salvar preferências"))+
    card('<h3>Calendário de disponibilidade</h3><p>Cadastre períodos completos em que você pode trabalhar.</p>'+
      model.calendar.map(slot=>checks(mark(when(slot.starts)+" → "+when(slot.ends)),clicked("g_slot_remove",slot.id,"Remover horário"))).join("")+
      form("g_slot",dates(),"Adicionar horário"))+
    card('<h3>Vook Scan</h3><p>Tire uma foto do documento ou escolha um arquivo. A leitura acontece <strong>no seu aparelho</strong>, sem custo e sem enviar a imagem a terceiros. Você confere os dados antes de enviar. Use material fictício nesta versão e oculte dados excedentes.</p>'+
      form("g_scan",fields(select("category","Tipo de evidência",model.evidence_types),input("title","Nome da evidência"))+
        '<div class="fields"><label>Fotografar documento<input name="camera" type="file" accept="image/*" capture="environment"></label>'+
        '<label>Ou escolher arquivo (PDF, PNG ou JPG)<input name="upload" type="file" accept="application/pdf,image/png,image/jpeg"></label></div>'+
        '<div class="scan-read"><button type="button" class="secondary" data-scan-read>Ler dados do documento</button><span class="muted" data-scan-status role="status" aria-live="polite">A leitura funciona com fotos nítidas. PDF e fotos com escrita à mão podem exigir que você preencha os campos.</span></div>'+
        '<div class="fields">'+input("funcao","Função","","text",false)+input("empresa","Empresa","","text",false)+input("periodo","Período (ex.: 03/2021 a 08/2023)","","text",false)+'</div>'+
        '<input type="hidden" name="ocr" value="0">'+
        check("ack","Confirmei que os dados excedentes estão ocultos e que os dados acima conferem com o documento"),"Enviar evidência")+
      '<p class="muted">Níveis: autodeclarada (o que você escreve no perfil) → documento apresentado → documento analisado → experiência confirmada → autenticidade verificada na fonte. Ler um documento não é o mesmo que verificar sua autenticidade. A análise final é manual, feita pela equipe Vook.</p>'+
      e.map(doc=>'<div class="evidence">'+checks(mark(doc.category),'<a href="/api/evidence/'+doc.id+'">'+esc(doc.title)+'</a>',
        mark(docStatus[doc.status],doc.status==="approved"?"good":""),doc.status==="approved"?mark(model.evidence_levels[doc.level]||doc.level,"good"):"",doc.reason?mark(doc.reason):"",clicked("g_scan_remove",doc.id,"Excluir evidência"))+
        extractedBlock(doc)+'</div>').join(""))+
    card('<h3>Reputação Freelance</h3><div>'+reputation(model.freelance_reputation)+'</div>'+
      '<h3>Reputação em Serviços</h3><div>'+reputation(model.service_reputation)+'</div>'+
      '<h3>Experiências concluídas por função</h3>'+(model.by_role.length?model.by_role.map(item=>'<p>'+esc(item.title)+' · '+item.total+'</p>').join(""):'<p>Seu histórico começa após a primeira experiência concluída.</p>')+
      '<h3>Selos</h3><div class="line">'+(model.badges.length?model.badges.map(name=>mark(name,"good")).join(""):mark("Nenhum selo adquirido"))+'</div>');
}
const docStatus={pending:"Em análise",approved:"Aprovada",rejected:"Recusada"};
function gigActions(item) {
  const company=model.user.role==="company", g=item.gig;
  const stages={invited:company?[]:[["interested","Manifestar interesse"]],
    interested:company?[["conditions","Enviar condições publicadas"]]:[],
    conditions:company?[]:[["scheduled","Aceitar condições e agendar"]],
    scheduled:(company?g.company_done:g.worker_done)?[]:[["completed","Confirmar realização"]]};
  const contextual = item.stage==="scheduled" && Date.now()/1000<g.ends ? [] : stages[item.stage]??[];
  return checks(mark(modes[g.mode]),mark(when(g.starts)+" → "+when(g.ends)))+
    detail("Condições da demanda",'<p>'+esc(g.contract)+' · '+money.format(g.salary)+' por '+esc(model.units[g.price_unit].toLowerCase())+
      '</p><p>'+esc(g.description)+'</p><p>'+esc(g.conditions)+'</p>')+
    contextual.map(([stage,label])=>form("g_transition",hidden("process",item.id)+hidden("stage",stage),label)).join("")+
    (["invited","interested","conditions","scheduled"].includes(item.stage) && !(item.stage==="scheduled" && Date.now()/1000>=g.ends)
      ?detail(item.stage==="invited"&&!company?"Recusar convite":"Cancelar processo",
        form("g_transition",hidden("process",item.id)+hidden("stage","closed")+area("reason","Motivo"),"Confirmar encerramento")):"")+
    (g.cancellation?'<p>Encerramento · '+esc(g.cancellation)+'</p>':"")+
    (item.stage==="scheduled" ? '<p>Confirmação da realização · empresa '+(g.company_done?"confirmou":"pendente")+' · profissional '+(g.worker_done?"confirmou":"pendente")+'</p>':"")+
    (item.stage==="completed"&&company?detail("Recontratar com novas datas",form("g_rehire",hidden("process",item.id)+dates(),"Criar demanda e convidar")):"")+
    (item.stage==="completed"&&!company?'<div>'+clicked("g_follow",item.company_id,item.following?"Deixar de acompanhar empresa":"Acompanhar empresa")+'</div>':"")+
    detail("Registrar ocorrência, denúncia ou contestação",form("g_incident",hidden("process",item.id)+
      select("category","Tipo",(model.incident_types||["Ocorrência","Denúncia","Contestação"]).filter(t=>company||!["Não comparecimento","Contestação de cobrança"].includes(t)))+area("body","Descrição para moderação"),"Enviar registro"))+
    (company&&item.billing?'<div class="line">'+statusChip(item.billing.status)+mark(brl(item.billing.unit_cents*item.billing.quantity))+(item.billing.reason?mark(item.billing.reason):"")+'</div>':"")+
    (company&&item.stage==="conditions"?'<p class="muted">Ao confirmar, cobramos '+(g.mode==="freelance"?"a diária":"a conexão")+' conforme sua tabela vigente. Cancelamento pela empresa com menos de '+esc(model.commerce?.settings.gig_free_cancel_hours)+' h do início mantém a cobrança.</p>':"")+
    (item.incident??[]).map(x=>'<p>'+esc(x.category)+' · '+(x.status==="resolved"?"Respondida":"Em análise")+
      (x.response?' · '+esc(x.response):"")+'</p>').join("");
}
function radar() {
  return heading("Vook Radar")+'<div class="stack">'+notifyPrefs()+
    (model.alerts.some(item=>!item.seen)?'<div>'+clicked("g_read",0,"Marcar alertas como lidos")+'</div>':"")+
    (model.alerts.length?model.alerts.map(item=>card(checks(mark(item.seen?"Lido":"Novo",item.seen?"":"good"),mark(when(item.created)))+
      '<p>'+esc(item.text)+'</p>')).join(""):empty("Sem alertas por enquanto."))+'</div>';
}
function dashboard() {
  return heading("Indicadores de demandas")+
    grid(Object.entries(model.dashboard).map(([label,value])=>card('<div class="metric"><strong>'+esc(value)+'</strong><p>'+esc(label)+'</p></div>')));
}
function adminGigs() {
  if(page==="scan") return heading("Revisão do Vook Scan")+grid(model.evidence.length?model.evidence.map(doc=>card(
    '<h3>'+esc(doc.title)+'</h3><p>'+esc(doc.name)+' · '+esc(doc.category)+'</p>'+
    checks(mark(docStatus[doc.status]),'<a href="/api/evidence/'+doc.id+'">Baixar evidência</a>')+
    (doc.status==="pending"?form("g_scan_review",hidden("id",doc.id)+fields(select("decision","Decisão",[["approved","Aprovar"],["rejected","Recusar"]]),
      select("level","Nível de comprovação",Object.entries(model.evidence_levels).filter(([k])=>k!=="apresentado")),
      ...(()=>{const x=doc.extracted?JSON.parse(doc.extracted):{};return [input("funcao","Função extraída",x.funcao||"","text",false),input("empresa","Empresa extraída",x.empresa||"","text",false),input("periodo","Período extraído",x.periodo||"","text",false)]})())+
      (doc.extracted_by?'<p class="good-note">'+esc(doc.extracted_by)+'. Confira com o documento antes de salvar.</p>':'')+
      check("source_checked","Conferi a autenticidade diretamente na fonte emissora (necessário para o nível de autenticidade)")+
      area("reason","Motivo da decisão")+'<p class="muted">Extraia somente o necessário para comprovação profissional. O trabalhador confirma os dados extraídos. Documento recusado tem o arquivo apagado em 30 dias.</p>',"Salvar revisão"):
      '<p>'+esc(doc.reason)+'</p>'+(doc.status==="approved"?'<p>'+esc(model.evidence_levels[doc.level]||"")+(doc.worker_confirmed===1?' · confirmado pelo trabalhador':doc.worker_confirmed===-1?' · trabalhador apontou divergência':'')+'</p>':'')))):[empty("Nenhuma evidência recebida.")]);
  if(page==="incidents") return heading("Registros de atendimento")+grid(model.incidents.length?model.incidents.map(item=>card(
    '<h3>'+esc(item.category)+'</h3><p>Processo '+item.process_id+'</p><p>'+esc(item.body)+'</p>'+
    (item.status==="pending"?form("g_case",hidden("id",item.id)+area("response","Resposta para quem abriu o registro"),"Resolver registro"):
      '<p>'+esc(item.response)+'</p>'))):[empty("Nenhum registro recebido.")]);
  return heading("Regras dos selos")+grid(model.badge_rules.map(rule=>card('<h3>'+esc(rule.label)+'</h3>'+
    form("g_badge",hidden("key",rule.key)+input("minimum","Amostra mínima",rule.minimum,"number")+
      input("days","Janela de recência em dias",rule.days,"number")+check("enabled","Selo ativo",rule.enabled),"Salvar regra"))));
}
function teamBox() {
  return card(detail("Organizar equipes de freelancers",form("g_team",input("name","Nome da equipe"),"Criar equipe")+
    model.teams.map(team=>'<p><strong>'+esc(team.name)+'</strong> · '+team.members.length+' integrante(s)</p>').join("")));
}
function teamOptions(worker) {
  return worker.worked&&model.teams.length?detail("Equipes",model.teams.map(team=>
    clicked("g_member",team.id+":"+worker.user_id,(team.members.includes(worker.user_id)?"Remover de ":"Adicionar a ")+esc(team.name))).join("")):"";
}
function extractedBlock(doc){
  if(doc.status==="rejected"||!doc.extracted) return "";
  const x=JSON.parse(doc.extracted), names={funcao:"Função",empresa:"Empresa",periodo:"Período"};
  return '<div class="extracted"><p><strong>Dados extraídos ('+esc(doc.extracted_by)+')</strong></p>'+Object.entries(x).map(([k,v])=>'<p>'+names[k]+': '+esc(v)+'</p>').join("")+
    (doc.status==="pending"?'<p>Aguardando a análise da equipe Vook.</p>':doc.worker_confirmed===0?'<div class="line">'+form("g_scan_confirm",hidden("id",doc.id)+hidden("confirm","1"),"Confirmar dados")+form("g_scan_confirm",hidden("id",doc.id)+hidden("confirm","0"),"Há um erro")+'</div>':
     '<p>'+(doc.worker_confirmed===1?"Você confirmou estes dados.":"Você apontou divergência; a equipe Vook vai revisar.")+'</p>')+'</div>';
}
async function readText(file){
  const buffer=await file.arrayBuffer();
  try{return new TextDecoder("utf-8",{fatal:true}).decode(buffer);}catch{return new TextDecoder("windows-1252").decode(buffer);}
}
async function gigPayload(action, data, payload) {
  if(action==="cbo_import"){
    const file=data.get("upload");
    if(!file||file.size>3_000_000) throw new Error("Envie o CSV oficial da CBO (até 3 MB).");
    payload.csv=await readText(file);delete payload.upload;return;
  }
  if(["g_job","g_slot","g_rehire"].includes(action)){
    payload.starts=Math.floor(new Date(data.get("starts")).getTime()/1000);
    payload.ends=Math.floor(new Date(data.get("ends")).getTime()/1000);
  }
  if(action==="g_job") payload.ack=data.has("ack");
  if(action==="g_profile") for(const key of ["freelance","service","immediate","radar"]) payload[key]=data.has(key);
  if(action==="g_badge") payload.enabled=data.has("enabled");
  if(action==="g_scan"){
    const file=(data.get("camera")&&data.get("camera").size?data.get("camera"):null)||(data.get("upload")&&data.get("upload").size?data.get("upload"):null);
    if(!file) throw new Error("Fotografe o documento ou escolha um arquivo.");
    let blob=file;
    if(file.type.startsWith("image/")&&window.VookScan) blob=(await VookScan.prepare(file)).blob;
    if(blob.size>1024*1024) throw new Error("Use um PDF, PNG ou JPG de até 1 MB.");
    payload.file=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(",")[1]);
      reader.onerror=()=>reject(new Error("Não foi possível ler o arquivo."));
      reader.readAsDataURL(blob);
    });
    payload.mime=blob.type;
    payload.ack=data.has("ack");
    payload.ocr=data.get("ocr")==="1";
    delete payload.upload;delete payload.camera;
  }

}

document.addEventListener("click",async event=>{
  const button=event.target.closest("[data-scan-read]"); if(!button) return;
  const form=button.closest("form"), status=form.querySelector("[data-scan-status]");
  const picked=[form.elements.camera,form.elements.upload].map(i=>i.files[0]).find(Boolean);
  if(!picked){status.textContent="Fotografe ou escolha o documento primeiro.";return;}
  if(!picked.type.startsWith("image/")){status.textContent="A leitura automática funciona com fotos (PNG ou JPG). Para PDF, preencha os campos abaixo.";return;}
  button.disabled=true;
  try{
    status.textContent="Preparando a imagem...";
    const prepared=await VookScan.prepare(picked);
    const labels={"loading tesseract core":"Carregando o leitor","initializing tesseract":"Iniciando","loading language traineddata":"Carregando o idioma","initializing api":"Iniciando","recognizing text":"Lendo o documento"};
    const text=await VookScan.recognize(prepared.ocr,(s,p)=>{status.textContent=(labels[s]||"Processando")+(p?" · "+Math.round(p*100)+"%":"...");});
    const catalog=[...(model.catalog||[]).filter(i=>i.kind==="role").map(i=>[i.label,i.label]),...(model.profession_aliases||[]).map(a=>[a.alias,a.label])];
    const found=VookScan.parse(text,catalog);
    for(const key of ["funcao","empresa","periodo"]) if(found[key]) form.elements[key].value=found[key];
    form.elements.ocr.value="1";
    const count=["funcao","empresa","periodo"].filter(k=>found[k]).length;
    status.textContent=count?"Lemos "+count+" de 3 campos. Confira e corrija antes de enviar. Isto é uma leitura automática, não uma verificação do documento.":"Não conseguimos ler dados nesta foto. Tente com mais luz e o documento reto, ou preencha os campos.";
  }catch(error){status.textContent=error.message||"Não foi possível ler o documento. Preencha os campos manualmente.";}
  finally{button.disabled=false;}
});
