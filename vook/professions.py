import re, unicodedata, difflib
SEED={
'Alimentação':'Padeiro|Confeiteiro|Salgadeiro|Cozinheiro|Auxiliar de cozinha|Chef de cozinha|Garçom|Chapeiro|Pizzaiolo|Açougueiro|Barista|Sushiman|Nutricionista|Técnico em nutrição|Auxiliar de produção|Doceiro|Copeiro',
'Saúde':'Enfermeiro|Técnico de enfermagem|Médico|Dentista|Fisioterapeuta|Farmacêutico|Psicólogo|Fonoaudiólogo|Terapeuta ocupacional|Cuidador de idosos|Recepcionista hospitalar|Biomédico|Veterinário',
'Construção e manutenção':'Eletricista|Eletricista industrial|Encanador|Pedreiro|Servente de obras|Pintor|Marceneiro|Carpinteiro|Soldador|Serralheiro|Gesseiro|Mestre de obras|Técnico de refrigeração|Mecânico|Mecânico de automóveis|Instalador de ar condicionado|Jardineiro|Vidraçeiro|Azulejista',
'Comércio':'Atendente|Operador de caixa|Vendedor|Repositor|Estoquista|Promotor de vendas|Gerente de loja|Fiscal de loja|Balconista|Comprador|Consultor comercial',
'Tecnologia':'Programador|Desenvolvedor de software|Analista de sistemas|Analista de dados|Cientista de dados|Técnico de informática|Designer UX|Analista de segurança da informação|Administrador de redes|Analista de suporte',
'Administração':'Assistente administrativo|Auxiliar administrativo|Secretário|Contador|Analista financeiro|Analista de RH|Recrutador|Recepcionista|Administrador|Assistente contábil|Assistente de compras|Gerente comercial|Advogado',
'Educação':'Professor|Pedagogo|Monitor escolar|Instrutor|Bibliotecário|Professor de educação física|Auxiliar de creche|Coordenador pedagógico',
'Logística':'Motorista|Motoboy|Entregador|Auxiliar de logística|Conferente|Operador de empilhadeira|Despachante|Motorista de caminhão|Auxiliar de carga e descarga',
'Indústria':'Operador de máquinas|Operador de produção|Técnico de qualidade|Técnico de segurança do trabalho|Inspetor de qualidade|Torneiro mecânico|Costureiro|Montador|Supervisor de produção|Técnico de manutenção',
'Hotelaria e eventos':'Camareiro|Recepcionista de hotel|Governanta|Organizador de eventos|Cerimonialista|Fotógrafo|Videomaker|DJ|Bartender|Maître|Decorador',
'Beleza':'Cabeleireiro|Barbeiro|Manicure|Pedicure|Esteticista|Maquiador|Designer de sobrancelhas|Massoterapeuta',
'Segurança e serviços':'Porteiro|Vigilante|Auxiliar de limpeza|Faxineiro|Diarista|Zelador|Lavador de veículos|Passadeira|Babá|Empregado doméstico|Dedetizador|Personal trainer',
'Engenharia':'Engenheiro civil|Engenheiro elétrico|Engenheiro de produção|Engenheiro mecânico|Engenheiro de alimentos|Arquiteto|Topógrafo|Técnico em edificações',
'Comunicação':'Designer gráfico|Jornalista|Redator|Social media|Editor de vídeo|Publicitário|Tradutor|Locutor',
'Agricultura':'Agricultor|Trabalhador rural|Agrônomo|Tratorista|Técnico agrícola|Operador de máquinas agrícolas'}
ALIASES={'nutri':'Nutricionista','auxiliar de cozinha':'Auxiliar de cozinha','garçonete':'Garçom','dev':'Desenvolvedor de software','designer de ux':'Designer UX','moto boy':'Motoboy','caixa':'Operador de caixa','eletricista residencial':'Eletricista','barman':'Bartender','padeira':'Padeiro','cozinheira':'Cozinheiro','vendedora':'Vendedor','confeiteira':'Confeiteiro'}
def key(s): return ' '.join(''.join(c for c in unicodedata.normalize('NFKD',s.lower()) if not unicodedata.combining(c)).split())
def init(db):
 db.executescript('''CREATE TABLE IF NOT EXISTS profession_meta(label TEXT PRIMARY KEY COLLATE NOCASE, category TEXT NOT NULL, cbo TEXT DEFAULT ''); CREATE TABLE IF NOT EXISTS profession_alias(alias TEXT PRIMARY KEY,label TEXT NOT NULL); CREATE TABLE IF NOT EXISTS profession_suggestion(id INTEGER PRIMARY KEY, normalized TEXT UNIQUE, label TEXT NOT NULL, status TEXT DEFAULT 'pending', source TEXT NOT NULL);''')
 for category,labels in SEED.items():
  for label in labels.split('|'):
   db.execute("INSERT OR IGNORE INTO catalog VALUES ('role',?)",(label,)); db.execute('INSERT OR IGNORE INTO profession_meta(label,category) VALUES (?,?)',(label,category))
 for alias,label in ALIASES.items(): db.execute('INSERT OR IGNORE INTO profession_alias VALUES (?,?)',(key(alias),label))
def lookup(db,s):
 k=key(s); a=db.execute('SELECT label FROM profession_alias WHERE alias=?',(k,)).fetchone()
 if a:return a[0]
 return next((r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='role'") if key(r[0])==k),None)
def normalize(db,s,source):
 s=' '.join(s.split()); known=lookup(db,s)
 if known:return known
 if 3<=len(s)<=80 and re.fullmatch(r'[^\W\d_]+(?:[ /\-][^\W\d_]+)*',s,re.UNICODE):
  db.execute('INSERT OR IGNORE INTO profession_suggestion(normalized,label,source) VALUES (?,?,?)',(key(s),s,source))
 return s
def apply(db,data,action):
 if action in ('job','g_job') and isinstance(data.get('title'),str): data['title']=normalize(db,data['title'],'vaga')
 if action=='profile' and isinstance(data.get('roles'),str): data['roles']=', '.join(dict.fromkeys(normalize(db,s,'perfil') for s in data['roles'].split(',') if s.strip()))
def admin(db,data,field,require):
 op=field(data,'operation'); label=field(data,'label',80); category=field(data,'category',80,False) or 'Outras'; cbo=field(data,'cbo',12,False)
 require(op in ('approve','reject','alias','edit'),'Operação inválida.',400)
 if op=='reject':
  require(db.execute("UPDATE profession_suggestion SET status='rejected' WHERE normalized=? AND status='pending'",(key(label),)).rowcount,'Sugestão inexistente.',400);return
 if op=='alias':
  target=lookup(db,field(data,'target',80)); require(target,'Profissão de destino inexistente.',400)
  require(not lookup(db,label) or lookup(db,label)==target,'Nome já utilizado.',400)
  db.execute('INSERT OR REPLACE INTO profession_alias VALUES (?,?)',(key(label),target)); db.execute("UPDATE profession_suggestion SET status='approved' WHERE normalized=?",(key(label),));return
 canonical=lookup(db,label) or label
 require(bool(re.fullmatch(r'[^\W\d_]+(?:[ /\-][^\W\d_]+)*',canonical,re.UNICODE)),'Nome inválido.',400)
 db.execute("INSERT OR IGNORE INTO catalog VALUES ('role',?)",(canonical,));db.execute('INSERT OR REPLACE INTO profession_meta VALUES (?,?,?)',(canonical,category,cbo));db.execute("UPDATE profession_suggestion SET status='approved' WHERE normalized=?",(key(label),))
