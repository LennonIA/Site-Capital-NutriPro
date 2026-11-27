/* Vook Start · telas comerciais: Financeiro (empresa e administração), Garantia, Fundadoras, Painel do fundador, Contas e MFA. */
const brl = cents => (Number(cents||0)/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const day = seconds => seconds ? new Date(seconds*1000).toLocaleDateString("pt-BR") : "—";
const toCents = value => Math.round(Number(String(value??"").replace(/\./g,"").replace(",","."))*100);
const STATUS = {
  billable:["Faturável","alert"],pending:["Aguardando início",""],covered:["Coberto por pacote/assinatura","good"],waived:["Sem custo","good"],
  cancelled:["Cancelado",""],disputed:["Em análise",""],paid:["Paga","good"],refunded:["Estornada",""],proposed:["Proposta",""],
  active:["Ativo","good"],expired:["Expirado",""],closed:["Encerrado",""],requested:["Em análise",""],approved:["Aprovada · nova seleção","good"],
  rejected:["Não aprovada",""],used:["Reposição utilizada","good"]
};
const statusChip = key => mark((STATUS[key]||[key])[0],(STATUS[key]||[])[1]||"");
const KINDS = {pacote:"Pacote",assinatura:"Assinatura",negociado:"Condição negociada",cortesia:"Cortesia"};
let founderData=null, founderQuery="", lastResult=null;

function productLabel(key){return (model.commerce?.prices||model.finance?.prices||[]).find(p=>p.product===key)?.label || ({contrata:"Vook Contrata",freelance_diaria:"Vook Freelance · diária",freelance_assinatura:"Assinatura Freelance",freelance_extra:"Freelance excedente",servicos_conexao:"Vook Serviços · conexão"})[key] || key;}
function priceRows(prices){
  return '<div class="table">'+prices.map(p=>'<div class="row"><span>'+(p.product==="contrata"?(p.min_qty===1&&p.max_qty===1?"Avulsa":"Pacote"):esc(p.label))+(p.max_qty===null&&p.min_qty>1?' · '+p.min_qty+' ou mais':p.min_qty>1||p.max_qty>1?' · '+p.min_qty+' a '+p.max_qty:'')+'</span><strong>'+(p.negotiable?'a partir de ':'')+brl(p.unit_cents)+(p.included?' · '+p.included+' confirmações':'')+'</strong></div>').join("")+'</div>';
}
function chargeCard(c,admin){
  const open=c.amount_cents-c.paid_cents;
  return card('<div class="line between"><h3>Cobrança #'+c.id+'</h3>'+(c.overdue?mark("Em atraso","alert"):statusChip(c.status))+'</div>'+
    (admin?'<p>'+esc(c.company)+'</p>':'')+'<p>'+esc(c.description)+'</p><div class="price">'+brl(c.amount_cents)+'</div>'+
    '<p>Vencimento '+day(c.due)+(c.paid_cents&&c.status!=="paid"?' · pago '+brl(c.paid_cents)+' · em aberto '+brl(open):'')+'</p>'+
    detail("Itens",c.lines.map(l=>'<p>'+esc(l.description)+' · '+brl(l.amount_cents)+'</p>').join("")+
      (c.payments.length?'<p><strong>Pagamentos</strong></p>'+c.payments.map(p=>'<p>'+brl(p.amount_cents)+' · '+esc(p.method)+' · '+day(p.received)+' · ref. '+esc(p.reference)+'</p>').join(""):""))+
    (admin&&c.status==="pending"?detail("Registrar pagamento recebido",form("c_payment",hidden("charge",c.id)+fields(
      input("amount","Valor recebido (R$)",(open/100).toFixed(2).replace(".",",")),select("method","Meio",model.finance.methods),
      input("received","Data do recebimento",new Date().toISOString().slice(0,10),"date"),input("reference","Referência (ID Pix / comprovante)")),"Registrar pagamento"))+
      (c.paid_cents===0&&c.kind!=="agreement"?detail("Cancelar cobrança",form("c_charge_cancel",hidden("id",c.id)+select("release","Eventos desta cobrança",[["rebill","Voltam para a próxima fatura"],["waive","Ficam sem custo"]])+area("note","Motivo"),"Cancelar cobrança")):""):"")+
    (admin&&c.status==="paid"?detail("Registrar estorno",form("c_charge_refund",hidden("id",c.id)+area("note","Motivo do estorno"),"Registrar estorno")):""));
}
function eventLine(e,admin){
  return '<div class="row"><span><strong>'+esc(e.title)+'</strong> · '+esc(e.worker)+(admin?' · '+esc(e.company):'')+'<br><small>'+esc(productLabel(e.product))+(e.reason?' · '+esc(e.reason):'')+'</small></span><span>'+statusChip(e.status)+' <strong>'+brl(e.unit_cents*e.quantity)+'</strong>'+(e.charge_id?' <small>cobrança #'+e.charge_id+'</small>':'')+'</span></div>';
}
function guaranteeCard(g,admin){
  const open=["active","rejected"].includes(g.status)&&g.ends*1000>Date.now();
  return card('<div class="line between"><h3>'+esc(g.title)+'</h3>'+statusChip(g.status)+'</div><p>'+esc(g.worker)+(admin?' · '+esc(g.company):'')+'</p>'+
    '<p>Início '+day(g.started)+' · garantia até '+day(g.ends)+' · '+(g.paid?'contratação paga':'pagamento pendente')+'</p>'+
    (g.reason_category?'<p><strong>Motivo:</strong> '+esc(g.reason_category)+(g.reason?' · '+esc(g.reason):'')+'</p>':'')+
    (g.decision?'<p><strong>Análise Vook:</strong> '+esc(g.decision)+'</p>':'')+
    (!admin&&open?detail("Solicitar reposição",form("c_guarantee_request",hidden("id",g.id)+select("category","Motivo",model.commerce.guarantee_reasons)+
      area("reason","Descreva o ocorrido (fica visível somente para a equipe Vook)")+'<p>Não informe dados de saúde, gravidez, religião ou outras informações pessoais sensíveis.</p>',"Enviar solicitação")):"")+
    (admin&&g.status==="requested"?form("c_guarantee_decide",hidden("id",g.id)+select("decision","Decisão",[["approved","Aprovar reposição"],["rejected","Não aprovar"]])+
      area("note","Fundamento da decisão")+check("checked","Verifiquei prazo, pagamento, condições equivalentes e ausência de motivo discriminatório"),"Registrar decisão"):""));
}
function termsCard(cv){
  return card('<span class="eyebrow-dark">Condições comerciais</span><h3>Antes da primeira contratação</h3><p>Publicar vagas é gratuito. A Vook cobra por contratação efetivada (após a confirmação de início), por diária freelance confirmada ou por serviço confirmado. Os valores aceitos ficam registrados e não mudam depois.</p>'+
    '<p><a href="/legal/condicoes-comerciais" target="_blank" rel="noopener">Ler condições comerciais</a> · <a href="/legal/garantia-e-reposicao" target="_blank" rel="noopener">Garantia Vook</a> · <a href="/legal/politica-de-cancelamento" target="_blank" rel="noopener">Cancelamentos</a></p>'+
    form("c_accept_terms",check("accept","Li e aceito as condições comerciais (versão "+esc(cv.terms_version)+")"),"Aceitar condições"));
}
function companyFinance(){
  const cv=model.commerce;
  if(!model.profile) return heading("Financeiro")+empty("Complete o cadastro na aba Empresa para ver planos e cobranças.");
  const contrata=cv.prices.filter(p=>p.product==="contrata"&&!p.negotiable&&p.min_qty>1);
  const sub=cv.prices.find(p=>p.product==="freelance_assinatura");
  const active=cv.agreements.filter(a=>a.status==="active");
  const credits=active.filter(a=>a.quantity).map(a=>card('<div class="line between"><h3>'+KINDS[a.kind]+'</h3>'+statusChip(a.status)+'</div><p>'+esc(productLabel(a.product))+'</p><div class="price">'+a.remaining+' <small>de '+a.quantity+' disponíveis</small></div><p>'+(a.unit_cents?brl(a.unit_cents)+' por unidade · ':'')+(a.period_end?'válido até '+day(a.period_end):'sem prazo')+'</p>'+
    (a.kind==="assinatura"?'<div>'+clicked("c_renew",a.id,"Renovar assinatura")+'</div>':'')));
  const proposals=cv.agreements.filter(a=>a.status==="proposed").map(a=>card('<h3>Proposta Vook #'+a.id+'</h3><p>'+esc(KINDS[a.kind])+' · '+esc(productLabel(a.product))+'</p><p>'+(a.quantity?a.quantity+' × ':'')+brl(a.unit_cents)+(a.total_cents?' · total '+brl(a.total_cents):' por evento')+'</p><p>'+esc(a.terms)+'</p>'+
    form("c_agreement_accept",hidden("id",a.id)+check("accept","Aceito esta proposta comercial"),"Aceitar proposta")));
  const pendingCharges=cv.charges.filter(c=>c.status==="pending");
  return hero("Financeiro","Pague só quando contratar.","Acompanhe créditos, cobranças, uso e a Garantia Vook das suas contratações.")+
    '<div class="stack">'+(cv.terms_ok?"":termsCard(cv))+
    (pendingCharges.length?card('<h3>Como pagar</h3><p>'+esc(cv.payment.payment_instructions)+'</p>'+(cv.payment.pix_key?'<p><strong>Chave Pix:</strong> '+esc(cv.payment.pix_key)+(cv.payment.pix_holder?' · '+esc(cv.payment.pix_holder):'')+'</p>':'<p>A chave Pix é enviada pela equipe Vook junto com a cobrança.</p>')+'<p>Informe o número da cobrança no comprovante.</p>'):"")+
    proposals.join("")+'</div>'+
    heading("Créditos e planos")+grid([
      ...credits,
      card('<h3>Pacotes Vook Contrata</h3><p>Desconto por volume ao comprar antes. Os créditos valem para contratações efetivadas e voltam se a contratação for cancelada antes do início.</p>'+priceRows(cv.prices.filter(p=>p.product==="contrata"))+
        form("c_buy",hidden("product","contrata")+fields(select("quantity","Quantidade",contrata.flatMap(t=>Array.from({length:(t.max_qty||t.min_qty)-t.min_qty+1},(_,i)=>t.min_qty+i)).map(q=>{const t=contrata.find(r=>q>=r.min_qty&&q<=(r.max_qty||q));return [q,q+" contratações · "+brl(t.unit_cents)+" cada · total "+brl(t.unit_cents*q)]})),
          input("coupon","Cupom de desconto (opcional)","","text",false))+check("accept","Aceito as condições comerciais e a emissão da cobrança deste pacote"),"Comprar pacote")+
        '<p>20 ou mais contratações: fale com a equipe Vook para uma proposta.</p>'),
      sub?card('<h3>Assinatura Vook Freelance</h3><div class="price">'+brl(sub.unit_cents)+' <small>/mês</small></div><p>Inclui até '+sub.included+' confirmações de profissionais por diária. Excedentes pelo valor avulso vigente.</p>'+
        (active.some(a=>a.kind==="assinatura")?mark("Assinatura ativa","good"):form("c_buy",hidden("product","freelance_assinatura")+input("coupon","Cupom de desconto (opcional)","","text",false)+check("accept","Aceito as condições da assinatura mensal"),"Assinar"))):"",
      card('<h3>Tem um cupom de créditos?</h3><p>Programa Empresas Fundadoras e ações promocionais.</p>'+form("c_redeem",input("code","Código do cupom"),"Resgatar cupom"))
    ].filter(Boolean))+
    heading("Cobranças")+grid(cv.charges.length?cv.charges.map(c=>chargeCard(c,false)):[empty("Nenhuma cobrança emitida.")])+
    heading("Garantia Vook")+'<p class="muted">'+esc(cv.settings.guarantee_days)+' dias corridos a partir do início efetivo, com uma reposição gratuita por contratação paga.</p>'+
    grid(cv.guarantees.length?cv.guarantees.map(g=>guaranteeCard(g,false)):[empty("As garantias aparecem após a confirmação de início das contratações.")])+
    heading("Uso registrado")+card(cv.events.length?'<div class="table">'+cv.events.map(e=>eventLine(e,false)).join("")+'</div>':'<p>Nenhum uso registrado.</p>');
}
function hireForm(item){
  const cv=model.commerce, avulso=cv.prices.find(p=>p.product==="contrata"&&p.min_qty===1);
  const credit=cv.agreements.find(a=>a.status==="active"&&a.product==="contrata"&&(a.remaining>0||a.kind==="negociado"&&!a.quantity));
  const priceNote=item.replacement_of?'<p class="good-note">Reposição pela Garantia Vook · sem custo.</p>':
    credit?'<p class="good-note">Será usado 1 crédito de '+KINDS[credit.kind].toLowerCase()+' ('+(credit.remaining??"sem limite")+' disponível).</p>':
    '<p class="good-note">Valor desta contratação: <strong>'+brl(avulso?.unit_cents)+'</strong>, cobrado somente após a confirmação de início. Inclui Garantia Vook de '+esc(cv.settings.guarantee_days)+' dias.</p>';
  return form("transition",hidden("process",item.id)+hidden("stage","hired")+priceNote+input("start_date","Data prevista de início",new Date().toISOString().slice(0,10),"date")+
    (cv.terms_ok?"":check("accept_commercial","Aceito as condições comerciais do Vook Contrata")),"Confirmar contratação");
}
function employmentExtras(item){
  const company=model.user.role==="company";
  let html="";
  if(item.stage==="hired"||item.stage==="completed"){
    if(!item.started_at){
      const ready=!item.start_date||item.start_date<=new Date().toISOString().slice(0,10);
      html+=ready?'<div>'+clicked("start",item.id,company?"Confirmar início do trabalho":"Comecei a trabalhar","primary")+'</div>':'<p>Início previsto: '+esc(new Date(item.start_date+"T12:00").toLocaleDateString("pt-BR"))+'</p>';
      if(company&&item.stage==="hired") html+=detail("Cancelar contratação antes do início",form("cancel_hire",hidden("process",item.id)+area("reason","Motivo"),"Cancelar contratação"));
    } else html+='<p>Início confirmado em '+day(item.started_at)+'</p>';
  }
  if(company&&item.billing) html+='<div class="line">'+statusChip(item.billing.status)+mark(brl(item.billing.unit_cents*item.billing.quantity))+'</div>';
  return html;
}
function safety(item){
  const blockedNow=(model.blocked||[]).includes(model.user.role==="company"?item.worker_id:item.company_id);
  return detail("Segurança e denúncia",'<p>Bloquear impede novas mensagens, convites e candidaturas entre as contas.</p><div>'+clicked("block",item.id,blockedNow?"Desbloquear":"Bloquear contato")+'</div>'+
    form("report",hidden("process",item.id)+area("body","Denunciar conduta (vai para a moderação Vook)"),"Enviar denúncia"));
}
function adminFinance(){
  const f=model.finance, s=f.summary;
  const metrics=Object.entries(s).filter(([k])=>!k.startsWith("_"));
  const disputed=f.events.filter(e=>e.status==="disputed");
  return hero("Financeiro","Receita da Vook","Cobranças manuais (Pix/transferência). Nenhuma cobrança automática está ativa.")+
    grid(metrics.map(([label,value])=>card('<div class="metric"><strong>'+esc(value)+'</strong><p>'+esc(label)+'</p></div>')))+
    '<div class="grid">'+card('<h3>Receita por modalidade</h3>'+(Object.keys(s._by_modality).length?Object.entries(s._by_modality).map(([k,v])=>'<p>'+esc(({employment:"Empregos",freelance:"Freelance",service:"Serviços"})[k])+' · <strong>'+esc(v)+'</strong></p>').join(""):'<p>Sem receita no período.</p>'))+
      card('<h3>Receita por empresa</h3>'+(s._by_company.length?s._by_company.map(([n,v])=>'<p>'+esc(n)+' · <strong>'+esc(v)+'</strong></p>').join(""):'<p>Sem receita no período.</p>'))+
      card('<h3>Fechar faturas</h3><p>Consolida eventos faturáveis já realizados (início confirmado ou data do trabalho passada) em uma cobrança por empresa. Repetir não duplica cobranças.</p><div>'+clicked("c_invoice",0,"Gerar faturas pendentes","primary")+'</div>')+'</div>'+
    (disputed.length?heading("Contestações de cobrança")+grid(disputed.map(e=>card('<h3>'+esc(e.title)+'</h3><p>'+esc(e.company)+' · '+esc(e.worker)+'</p><p>'+esc(e.reason)+'</p>'+
      form("c_event_decide",hidden("id",e.id)+select("decision","Decisão",[["waive","Cancelar a cobrança"],["maintain","Manter a cobrança"]])+area("note","Fundamento"),"Decidir")))):"")+
    heading("Cobranças")+grid(f.charges.length?f.charges.map(c=>chargeCard(c,true)):[empty("Nenhuma cobrança emitida.")])+
    heading("Compromissos comerciais")+grid([card('<h3>Nova proposta, pacote negociado ou cortesia</h3>'+form("c_agreement_create",fields(
      select("company","Empresa",model.companies.map(c=>[c.user_id,c.name])),select("product","Produto",Object.entries(f.products)),
      select("kind","Tipo",[["negociado","Condição negociada (por evento)"],["pacote","Pacote pré-pago"],["assinatura","Assinatura"],["cortesia","Cortesia (crédito gratuito)"]]),
      input("quantity","Quantidade (0 = sem limite, só negociado)","1","number"),input("unit","Valor unitário (R$)","0,00"),input("days","Validade em dias (0 = sem prazo)","90","number"))+
      area("terms","Condições registradas na proposta"),"Criar")),
      ...f.agreements.map(a=>card('<div class="line between"><h3>'+KINDS[a.kind]+' #'+a.id+'</h3>'+statusChip(a.status)+'</div><p>'+esc(model.companies.find(c=>c.user_id===a.company_id)?.name||"")+' · '+esc(productLabel(a.product))+'</p><p>'+(a.quantity?a.used+' de '+a.quantity+' usados · ':'uso: '+a.used+' · ')+brl(a.unit_cents)+'/un.'+(a.period_end?' · até '+day(a.period_end):'')+'</p>'+
        (["proposed","active"].includes(a.status)&&!a.used?'<div>'+clicked("c_agreement_cancel",a.id,"Cancelar compromisso")+'</div>':'')))])+
    heading("Uso registrado")+card(f.events.length?'<div class="table">'+f.events.slice(0,200).map(e=>eventLine(e,true)).join("")+'</div>':'<p>Nenhum evento.</p>');
}
function adminPricing(){
  const f=model.finance;
  const labels={guarantee_days:"Prazo da garantia (dias)",guarantee_replacements:"Reposições por contratação",guarantee_on_courtesy:"Garantia em cortesias (0/1)",gig_free_cancel_hours:"Cancelamento gratuito até (horas antes)",invoice_due_days:"Vencimento das cobranças (dias)",subscription_days:"Período da assinatura (dias)",pix_key:"Chave Pix",pix_holder:"Titular da chave Pix",payment_instructions:"Instruções de pagamento",commercial_terms_version:"Versão das condições comerciais (alterar exige novo aceite)",billing_provider:"Provedor de cobrança",company_trade_name:"Nome fantasia",company_legal_name:"Razão social (como consta no CNPJ)",company_cnpj:"CNPJ",company_address:"Endereço da sede",privacy_email:"E-mail de privacidade (LGPD)",support_email:"E-mail de atendimento",support_whatsapp:"WhatsApp da Vook (DDD + número)"};
  return heading("Tabela de preços")+'<p class="muted">Cada alteração cria uma nova vigência. Contratações já registradas mantêm o valor original.</p>'+
    grid(f.prices.map(p=>card('<h3>'+esc(p.label)+'</h3><p>'+(p.max_qty===null?p.min_qty+' ou mais':p.min_qty===p.max_qty?p.min_qty+' unidade':p.min_qty+' a '+p.max_qty)+'</p><div class="price">'+brl(p.unit_cents)+'</div>'+(p.note?'<p>'+esc(p.note)+'</p>':'')+
      detail("Nova vigência",form("c_price",hidden("product",p.product)+hidden("min_qty",p.min_qty)+hidden("max_qty",p.max_qty??"")+fields(input("unit","Novo valor (R$)",(p.unit_cents/100).toFixed(2).replace(".",",")),
        p.product==="freelance_assinatura"?input("included","Confirmações incluídas",p.included,"number"):"",input("valid_from_date","Vigência a partir de",new Date().toISOString().slice(0,10),"date"))+
        (p.negotiable?check("negotiable","Negociável",true):"")+input("note","Observação",p.note,"text",false),"Salvar nova vigência")))))+
    card(detail("Histórico de preços",f.price_history.map(h=>'<p>'+esc(productLabel(h.product))+' · '+h.min_qty+(h.max_qty?'–'+h.max_qty:'+')+' · '+brl(h.unit_cents)+' · de '+day(h.valid_from)+' até '+(h.valid_to?day(h.valid_to):'hoje')+(h.note?' · '+esc(h.note):'')+'</p>').join("")))+
    heading("Regras comerciais")+grid(Object.entries(f.settings).map(([k,v])=>card('<h3>'+esc(labels[k]||k)+'</h3>'+
      (k==="billing_provider"?'<p>'+esc(v)+' · integração com Asaas/Mercado Pago preparada, ativação somente com aprovação do fundador.</p>':
      form("c_setting",hidden("key",k)+(k==="payment_instructions"?area("value","Valor",v,false):input("value","Valor",v,"text",false)),"Salvar")))))+
    card(detail("Histórico de alterações",f.setting_history.map(h=>'<p>'+day(h.created)+' · '+esc(labels[h.key]||h.key)+': '+esc(h.old)+' → '+esc(h.new)+'</p>').join("")||'<p>Sem alterações.</p>'))+
    heading("Cupons")+grid([card('<h3>Novo cupom</h3>'+form("c_coupon",fields(input("code","Código"),input("description","Descrição"),
      select("kind","Tipo",[["credits","Créditos gratuitos"],["percent","Desconto percentual em pacote/assinatura"]]),select("product","Produto",Object.entries(f.products)),
      input("value","Créditos ou %","1","number"),input("max_uses","Usos máximos","10","number"),input("valid_until","Válido até","","date",false)),"Salvar cupom")),
      ...f.coupons.map(c=>card('<div class="line between"><h3>'+esc(c.code)+'</h3>'+mark(c.active?"Ativo":"Inativo",c.active?"good":"")+'</div><p>'+esc(c.description)+'</p><p>'+(c.kind==="credits"?c.value+' crédito(s)':c.value+'% de desconto')+' · '+esc(productLabel(c.product))+' · '+c.uses+'/'+c.max_uses+' usos'+(c.valid_until?' · até '+day(c.valid_until):'')+'</p><div>'+clicked("c_coupon_toggle",c.code,c.active?"Desativar":"Reativar")+'</div>'))])+
    heading("Custos operacionais")+grid([card('<h3>Lançar custo</h3><p>Usado no custo por contratação e na margem por modalidade.</p>'+form("c_cost",fields(input("month","Mês (AAAA-MM)",new Date().toISOString().slice(0,7)),
      select("modality","Modalidade",[["employment","Empregos"],["freelance","Freelance"],["service","Serviços"],["geral","Geral (não alocado)"]]),input("amount","Valor (R$)"),input("description","Descrição")),"Lançar")),
      card('<h3>Lançamentos</h3>'+(f.costs.map(c=>'<p>'+esc(c.month)+' · '+esc(c.modality)+' · '+brl(c.amount_cents)+' · '+esc(c.description)+'</p>').join("")||'<p>Nenhum custo lançado.</p>'))]);
}
function adminGuarantees(){
  const list=model.finance.guarantees, waiting=list.filter(g=>g.status==="requested");
  return heading("Garantia Vook · solicitações")+'<p class="muted">Motivos de desligamento ficam restritos à administração e à empresa. Não altere reputação de trabalhadores com base nesta análise.</p>'+
    grid(waiting.length?waiting.map(g=>guaranteeCard(g,true)):[empty("Nenhuma solicitação aguardando análise.")])+
    heading("Todas as garantias")+grid(list.length?list.map(g=>guaranteeCard(g,true)):[empty("Nenhuma garantia registrada.")]);
}
let leadFilter="todos";
function adminLeads(){
  const L=model.leads, label={novo:"Novo",contatado:"Contatado",reuniao:"Reunião",proposta:"Proposta",fundadora:"Fundadora",convertida:"Convertida",perdida:"Perdida"};
  const items=L.items.filter(i=>leadFilter==="todos"||i.kind===leadFilter||i.status===leadFilter);
  const wa=p=>p?'<a href="https://wa.me/55'+esc(p)+'" target="_blank" rel="noopener">WhatsApp '+esc(p)+'</a>':'';
  return hero("Programa Empresas Fundadoras","Primeiras empresas, primeiras contratações.","Acompanhe o pré-cadastro da landing page, contatos, reuniões, benefícios e conversão.")+
    grid([...Object.entries(L.funnel).map(([k,v])=>card('<div class="metric"><strong>'+v+'</strong><p>'+label[k]+'</p></div>')),card('<div class="metric"><strong>'+esc(L.conversion)+'</strong><p>Conversão em conta</p></div>')])+
    '<div class="stack">'+select("lead_filter","Filtrar",[["todos","Todos"],["company","Empresas"],["worker","Profissionais"],...Object.entries(label)],leadFilter)+
    card(detail("Cadastrar contato manualmente",form("l_create",fields(select("kind","Tipo",[["company","Empresa"],["worker","Profissional"]]),input("name","Nome"),input("company","Empresa","","text",false),input("phone","WhatsApp","","text",false),input("email","E-mail","","email",false),input("city","Cidade"),input("segment","Segmento","","text",false)),"Cadastrar")))+'</div>'+
    grid(items.length?items.map(i=>card('<div class="line between"><h3>'+esc(i.kind==="company"?i.company||i.name:i.name)+'</h3>'+mark(label[i.status],i.founder?"good":"")+'</div>'+
      '<p>'+(i.kind==="company"?'Empresa · '+esc(i.name)+(i.segment?' · '+esc(i.segment):''):'Profissional'+(i.roles?' · '+esc(i.roles):''))+' · '+esc(i.city)+'</p>'+
      '<p>'+wa(i.phone)+(i.email?' · '+esc(i.email):'')+'</p>'+waPanel(i)+
      (i.kind==="company"?'<p>Contratações em 90 dias: '+i.hires_90d+(i.modalities?' · '+esc(i.modalities):'')+'</p>':'')+(i.needs?'<p>'+esc(i.needs)+'</p>':'')+
      '<p class="muted">Origem: '+esc(i.source||"—")+' · desde '+day(i.created)+(i.user_id?' · conta vinculada':'')+'</p>'+
      detail("Atualizar status",form("l_status",hidden("id",i.id)+select("status","Status",L.statuses.map(s=>[s,label[s]]),i.status)+check("founder","Empresa fundadora",!!i.founder),"Salvar"))+
      detail("Registrar contato, reunião ou feedback",form("l_event",hidden("id",i.id)+fields(select("kind","Tipo",L.event_kinds.map(k=>[k,k])),input("at","Data e hora (reunião)","","datetime-local",false))+area("body","Registro"),"Registrar"))+
      (i.user_id?"":detail("Vincular a uma conta",form("l_link",hidden("id",i.id)+input("email","E-mail da conta",i.email,"email"),"Vincular")))+
      (i.kind==="company"&&i.user_id?detail("Liberar benefício promocional",form("l_grant",hidden("id",i.id)+fields(select("product","Produto",Object.entries(model.finance.products)),input("quantity","Créditos","1","number"),input("days","Validade (dias)","90","number"))+input("note","Observação","","text",false),"Liberar créditos")):"")+
      (i.events.length?detail("Histórico ("+i.events.length+")",i.events.map(e=>'<p>'+day(e.created)+' · <strong>'+esc(e.kind)+'</strong> · '+esc(e.body)+(e.at?' · '+new Date(e.at*1000).toLocaleString("pt-BR"):'')+'</p>').join("")):"")
    )):[empty("Nenhum pré-cadastro ainda. Divulgue a página inicial.")])+templateEditor();
}
async function loadFounder(){
  try{founderData=await api("founder?"+founderQuery);}catch(e){founderData={error:e.message};}
  if(page==="founder") render();
}
function founderPanel(){
  if(!founderData){loadFounder();return heading("Painel do fundador")+'<div class="skeleton"></div><div class="skeleton"></div>';}
  if(founderData.error) return heading("Painel do fundador")+empty(esc(founderData.error));
  const q=Object.fromEntries(new URLSearchParams(founderQuery)), F=founderData.filters;
  return hero("Painel do fundador","Números reais da operação.","Somente dados registrados na plataforma. Custos são lançados em Preços e regras.")+
    card('<form id="founder-filters">'+fields(input("from","De",q.from||"","date",false),input("to","Até",q.to||"","date",false),
      select("city","Cidade",[["","Todas"],...F.cities.map(c=>[c,c])],q.city||""),select("segment","Setor",[["","Todos"],...F.segments.map(s=>[s,s])],q.segment||""),
      select("company","Empresa",[["","Todas"],...F.companies],q.company||""),select("modality","Modalidade",[["","Todas"],...Object.entries(F.modalities)],q.modality||""),
      catalogInput("role","Profissão",catalog("role"),q.role||"",false))+'<div>'+button("Aplicar filtros")+'</div></form>')+
    grid(Object.entries(founderData.kpis).map(([k,v])=>card('<div class="metric"><strong>'+esc(v)+'</strong><p>'+esc(k)+'</p></div>')))+
    heading("Margem de contribuição por modalidade")+grid(Object.entries(founderData.margin).map(([k,m])=>card('<h3>'+esc(k)+'</h3><p>Receita '+esc(m.receita)+'</p><p>Custos '+esc(m.custos)+'</p><div class="price">'+esc(m.margem)+' <small>'+esc(m.percentual)+'</small></div>')))+
    '<p class="muted">Custos gerais não alocados no período: '+esc(founderData.unallocated_cost)+'</p>';
}
function adminAccounts(){
  return heading("Contas")+(lastResult?.link?card('<h3>Link de redefinição gerado</h3><p>Envie somente ao titular da conta, por canal seguro. Vale por 24 horas.</p><p class="mono">'+esc(lastResult.link)+'</p>'):"")+
    card('<div class="table">'+model.accounts.map(a=>'<div class="row"><span><strong>'+esc(a.name)+'</strong> · '+esc(a.email)+'<br><small>'+esc(roles[a.role])+' · desde '+day(a.created)+(a.email_verified?' · e-mail confirmado':' · e-mail não confirmado')+(a.totp_enabled?' · 2 etapas':'')+'</small></span><span class="line">'+
      (a.id===model.user.id?mark("Você"):clicked("admin_user",a.id+":"+(a.active?"deactivate":"activate"),a.active?"Desativar":"Reativar")+(a.role!=="admin"?clicked("admin_user",a.id+":reset_link","Gerar link de senha"):"")+(a.email_verified?"":clicked("admin_user",a.id+":verify_email","Marcar e-mail confirmado")))+'</span></div>').join("")+'</div>')+
    heading("E-mails transacionais")+'<p class="muted">'+(model.mail?'Envio ativo via '+(model.mail==="brevo"?"Brevo (API)":"SMTP")+'. <button class="secondary" data-action="mail_test" data-id="0">Enviar e-mail de teste para mim</button>':'Envio não configurado: os e-mails ficam na fila. No servidor, defina BREVO_API_KEY e VOOK_MAIL_FROM.')+'</p>'+
    card(model.outbox.length?'<div class="table">'+model.outbox.map(o=>'<div class="row"><span>'+esc(o.subject)+'<br><small>'+esc(o.recipient)+' · '+day(o.created)+'</small></span>'+mark(o.status,o.status==="sent"?"good":"")+'</div>').join("")+'</div>':'<p>Nenhum e-mail.</p>')+
    heading("Segurança da sua conta")+card(model.mfa_enabled?'<p>Verificação em duas etapas ativa.</p>':mfaBox())+card(passwordForm());
}
function mfaBox(){
  return '<h3>Verificação em duas etapas</h3><p>Obrigatória para administradores em produção. Use Google Authenticator, Microsoft Authenticator ou similar.</p>'+
    (lastResult?.secret?'<p>Adicione manualmente no aplicativo autenticador a chave:</p><p class="mono">'+esc(lastResult.secret.match(/.{1,4}/g).join(" "))+'</p><p class="muted">Tipo: baseada em tempo · 6 dígitos · conta '+esc(model.user.email)+'</p>'+
      form("mfa_enable",input("code","Código de 6 dígitos do aplicativo","","text"),"Ativar verificação"):'<div>'+clicked("mfa_setup",0,"Gerar chave","primary")+'</div>');
}
function mfaGate(){
  return hero("Administração","Proteja o acesso administrativo.","Antes de continuar, ative a verificação em duas etapas desta conta.")+card(mfaBox());
}
function passwordForm(){
  return '<h3>Alterar senha</h3>'+form("password",fields(input("current","Senha atual","","password"),input("new","Nova senha (mínimo 12 caracteres)","","password")),"Alterar senha")+'<p class="muted">Ao alterar a senha, todas as sessões são encerradas.</p>';
}
function notifyPrefs(){
  const p=model.notify_pref||{}, muted=(p.muted||"").split(",");
  const names={convite:"Convites",candidatura:"Candidaturas",entrevista:"Entrevistas",proposta:"Propostas",contratacao:"Contratações",garantia:"Garantia",cobranca:"Cobranças",scan:"Vook Scan",conta:"Conta"};
  const kinds=(model.email_kinds||[]).filter(k=>model.user.role==="company"||!["garantia","cobranca"].includes(k));
  return card(detail("Preferências de aviso",form("notify_pref",check("email","Receber avisos importantes por e-mail",!!p.email)+'<p>Silenciar por e-mail:</p><div class="line">'+kinds.map(k=>check("muted",names[k],muted.includes(k),k)).join("")+'</div>'+
    '<p class="muted">Avisos no Vook Radar continuam aparecendo no aplicativo. WhatsApp e notificações push ainda não estão disponíveis.</p>',"Salvar preferências")));
}
function commercePayload(action,data,payload){
  const bool=k=>{payload[k]=data.has(k);};
  if(["c_accept_terms","c_buy","c_agreement_accept"].includes(action)) bool("accept");
  if(action==="transition"&&data.has("accept_commercial")) payload.accept_commercial=true;
  if(action==="c_guarantee_decide") bool("checked");
  if(action==="c_payment"){payload.amount_cents=toCents(data.get("amount"));delete payload.amount;}
  if(action==="c_agreement_create"){payload.unit_cents=toCents(data.get("unit"));delete payload.unit;}
  if(action==="c_price"){payload.unit_cents=toCents(data.get("unit"));delete payload.unit;payload.negotiable=data.has("negotiable");
    const d=data.get("valid_from_date");if(d)payload.valid_from=Math.floor(new Date(d+"T00:00").getTime()/1000);delete payload.valid_from_date;}
  if(action==="c_cost"){payload.amount_cents=toCents(data.get("amount"));delete payload.amount;}
  if(action==="l_status") bool("founder");
  if(action==="notify_pref"){payload.email=data.has("email");payload.muted=data.getAll("muted");}
  if(action==="g_scan_review") payload.source_checked=data.has("source_checked");
  if(action==="g_scan_confirm") payload.confirm=data.get("confirm")==="1";
}

/* ---------- WhatsApp (click-to-chat): envio sempre manual, uma pessoa por vez ---------- */
const waNumber = phone => { const d=String(phone||"").replace(/\D/g,""); return d.length>=12?d:(d?"55"+d:""); };
const waUrl = (phone,text) => "https://wa.me/"+waNumber(phone)+"?text="+encodeURIComponent(text);
function waFill(body,lead){
  const link=location.origin+"/?utm_source=whatsapp&utm_medium=convite&utm_campaign="+(lead.kind==="company"?"empresas":"profissionais");
  const first=(lead.name||"").split(" ")[0]||"tudo bem";
  return body.replaceAll("{nome}",first).replaceAll("{empresa}",lead.company||"sua empresa").replaceAll("{funcao}",(lead.roles||"sua área").split(",")[0].trim()).replaceAll("{link}",link);
}
function waTemplatesFor(lead){return (model.templates||[]).filter(t=>t.key!=="suporte"&&t.key!=="indicacao"&&(t.audience==="geral"||t.audience===lead.kind));}
function waPanel(lead){
  if(!lead.phone) return "";
  const list=waTemplatesFor(lead); if(!list.length) return "";
  const first=list[0];
  return detail("Enviar mensagem no WhatsApp",'<div class="wa-box" data-wa-lead="'+lead.id+'">'+
    '<label>Modelo<select data-wa-select>'+list.map(t=>'<option value="'+esc(t.key)+'">'+esc(t.title)+'</option>').join("")+'</select></label>'+
    '<label>Mensagem (você pode editar antes de enviar)<textarea data-wa-text rows="6">'+esc(waFill(first.body,lead))+'</textarea></label>'+
    '<div class="line"><button type="button" class="primary" data-wa-open>Abrir no WhatsApp</button><button type="button" class="secondary" data-wa-copy>Copiar mensagem</button></div>'+
    '<p class="muted">O WhatsApp abre com o texto pronto e você toca em enviar. Nada é enviado automaticamente. Só envie para quem pediu contato ou fez o pré-cadastro e respeite quem pedir para parar.</p></div>');
}
function templateEditor(){
  const names={company:"Empresas",worker:"Profissionais",geral:"Gerais"};
  return heading("Modelos de mensagem")+'<p class="muted">Variáveis: {nome} {empresa} {funcao} {link}. Alterações valem para os próximos envios.</p>'+
    grid((model.templates||[]).map(t=>card('<span class="eyebrow-dark">'+names[t.audience]+'</span>'+
      detail(t.title,form("w_template",hidden("key",t.key)+input("title","Título",t.title)+area("body","Texto",t.body),"Salvar modelo")))));
}
function waFab(){
  const p=model.public||{}; if(!p.whatsapp) return "";
  return '<a class="wa-fab" href="'+esc(waUrl(p.whatsapp,p.support_text||""))+'" target="_blank" rel="noopener" aria-label="Falar com a Vook no WhatsApp">'+
    '<svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true"><path fill="#39FF88" d="M16 4C9.4 4 4 8.9 4 15c0 2.4.8 4.6 2.2 6.4L4.8 27l5.8-1.7c1.6.8 3.4 1.2 5.4 1.2 6.6 0 12-4.9 12-11S22.6 4 16 4z"/></svg>'+
    '<span>Falar com a Vook</span></a>';
}
function shareCard(){
  const p=model.public||{};
  return card('<h3>Indique a Vook</h3><p>Conhece alguém que contrata ou procura trabalho? Mande o convite pelo WhatsApp, é só tocar em enviar.</p>'+
    '<div><a class="btn-link" href="'+esc("https://wa.me/?text="+encodeURIComponent(p.share_text||""))+'" target="_blank" rel="noopener">Compartilhar no WhatsApp</a></div>');
}
document.addEventListener("change",event=>{
  const select=event.target.closest("[data-wa-select]"); if(!select) return;
  const box=select.closest(".wa-box"), lead=(model.leads?.items||[]).find(l=>String(l.id)===box.dataset.waLead);
  const tpl=(model.templates||[]).find(t=>t.key===select.value);
  if(lead&&tpl) box.querySelector("[data-wa-text]").value=waFill(tpl.body,lead);
});
document.addEventListener("click",async event=>{
  const open=event.target.closest("[data-wa-open]"), copy=event.target.closest("[data-wa-copy]"); if(!open&&!copy) return;
  const box=(open||copy).closest(".wa-box"), lead=(model.leads?.items||[]).find(l=>String(l.id)===box.dataset.waLead);
  const text=box.querySelector("[data-wa-text]").value;
  if(copy){try{await navigator.clipboard.writeText(text);flash("Mensagem copiada.",true);}catch{flash("Não foi possível copiar. Selecione o texto e copie manualmente.");}return;}
  window.open(waUrl(lead.phone,text),"_blank","noopener");
  try{await api("w_log",{id:lead.id,title:box.querySelector("[data-wa-select]").selectedOptions[0].textContent});await refresh();}catch{}
});
