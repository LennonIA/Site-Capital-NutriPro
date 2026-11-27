"""Catálogo nacional de profissões: busca sem acentos, sinônimos, sugestões, aprovação, fusão,
histórico de alterações e importação da tabela oficial da CBO (arquivo CSV publicado pelo MTE)."""
import csv
import io
import re
import unicodedata

# Catálogo original (163 profissões) preservado integralmente.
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

# Ampliação curada (nomes populares). Códigos CBO só são associados após importação da tabela oficial.
EXTRA={
'Alimentação':'Ajudante de padeiro|Forneiro|Cozinheiro industrial|Cozinheiro de restaurante|Auxiliar de confeitaria|Sommelier|Atendente de lanchonete|Atendente de balcão|Merendeira|Lavador de pratos|Steward|Churrasqueiro|Peixeiro|Tapioqueiro|Pasteleiro|Chocolateiro|Sorveteiro|Gerente de restaurante|Supervisor de cozinha|Estoquista de alimentos|Manipulador de alimentos|Técnico em alimentos|Cumim|Hostess',
'Saúde':'Auxiliar de enfermagem|Técnico em radiologia|Técnico de laboratório|Atendente de farmácia|Auxiliar de farmácia|Socorrista|Agente comunitário de saúde|Auxiliar de saúde bucal|Técnico em saúde bucal|Nutricionista clínico|Instrumentador cirúrgico|Maqueiro|Optometrista|Podólogo|Doula|Acompanhante hospitalar',
'Construção e manutenção':'Ajudante de pedreiro|Armador|Mestre de obras civil|Montador de andaimes|Calheiro|Impermeabilizador|Instalador hidráulico|Instalador de drywall|Pintor de parede|Pintor automotivo|Funileiro|Eletricista predial|Eletricista de manutenção|Técnico em eletrotécnica|Técnico em eletrônica|Técnico de manutenção predial|Faz-tudo|Marmorista|Telhadista|Piscineiro|Chaveiro|Serralheiro de alumínio|Instalador de energia solar|Técnico em telecomunicações|Mecânico de motos|Mecânico diesel|Mecânico de manutenção industrial|Borracheiro|Eletricista automotivo|Montador de móveis|Tapeceiro|Estofador',
'Comércio':'Vendedor externo|Vendedor interno|Representante comercial|Operador de telemarketing|Atendente de loja|Caixa de supermercado|Empacotador|Frentista|Gerente de vendas|Supervisor de vendas|Vitrinista|Consultor de vendas|Feirante|Corretor de imóveis|Corretor de seguros|Açougueiro de supermercado|Operador de loja',
'Tecnologia':'Desenvolvedor front-end|Desenvolvedor back-end|Desenvolvedor full stack|Desenvolvedor mobile|Engenheiro de software|Analista de testes|Analista de infraestrutura|Engenheiro de dados|Product manager|Product designer|Designer UI|Técnico em manutenção de computadores|Técnico em celulares|Gestor de tráfego|Analista de BI|Suporte técnico',
'Administração':'Analista administrativo|Assistente financeiro|Auxiliar financeiro|Analista de departamento pessoal|Assistente de departamento pessoal|Auxiliar de departamento pessoal|Faturista|Auxiliar de escritório|Assistente comercial|Analista de compras|Comprador industrial|Gerente administrativo|Gerente financeiro|Controller|Auditor|Economista|Analista de crédito e cobrança|Assistente jurídico|Paralegal|Secretário executivo|Office boy|Arquivista|Analista de licitações|Consultor empresarial|Gestor de projetos',
'Educação':'Professor de inglês|Professor de matemática|Professor de português|Professor particular|Professor de música|Professor universitário|Tutor|Psicopedagogo|Auxiliar de sala|Cuidador escolar|Intérprete de Libras|Orientador educacional|Diretor escolar|Instrutor de autoescola|Instrutor de cursos livres',
'Logística':'Motorista de aplicativo|Motorista de van|Motorista particular|Motorista de ônibus|Ajudante de motorista|Separador de mercadorias|Almoxarife|Auxiliar de almoxarifado|Analista de logística|Coordenador de logística|Expedidor|Operador de logística|Carregador|Mensageiro|Ciclista entregador|Operador de paleteira|Roteirizador',
'Indústria':'Auxiliar de produção industrial|Ajudante geral|Operador de empilhadeira industrial|Operador de CNC|Operador de injetora|Operador de caldeira|Eletromecânico|Ferramenteiro|Fresador|Caldeireiro|Mecânico de manutenção|Técnico em mecânica|Técnico em química|Químico|Analista de qualidade|Analista de PCP|Encarregado de produção|Embalador|Costureira industrial|Modelista|Cortador de tecidos|Bordadeira|Operador de envase|Operador de abate',
'Hotelaria e eventos':'Recepcionista de eventos|Garçom de eventos|Copeiro de eventos|Bartender de eventos|Promotor de eventos|Produtor de eventos|Técnico de som|Técnico de iluminação|Iluminador|Montador de estandes|Segurança de eventos|Animador de festas|Recreador|Monitor infantil|Mestre de cerimônias|Fotógrafo de eventos|Florista|Confeiteiro de eventos|Mensageiro de hotel|Concierge|Auxiliar de governança|Lavadeira|Guia de turismo|Agente de viagens',
'Beleza':'Trancista|Depilador|Nail designer|Lash designer|Micropigmentador|Tatuador|Podologista|Colorista|Auxiliar de cabeleireiro|Visagista|Terapeuta capilar',
'Segurança e serviços':'Vigia|Segurança patrimonial|Controlador de acesso|Bombeiro civil|Brigadista|Auxiliar de serviços gerais|Copeira|Cozinheira doméstica|Cuidador de crianças|Cuidador de pessoa com deficiência|Passeador de cães|Pet sitter|Tosador|Banhista de pet shop|Jardineiro paisagista|Limpador de vidros|Limpador de piscina|Higienizador de estofados|Lavanderista|Costureira|Sapateiro|Afiador|Motorista de guincho|Mudanças e fretes',
'Engenharia':'Engenheiro ambiental|Engenheiro químico|Engenheiro agrônomo|Engenheiro de segurança do trabalho|Engenheiro eletricista|Engenheiro de computação|Engenheiro florestal|Engenheiro de materiais|Técnico em agrimensura|Desenhista técnico|Projetista|Orçamentista|Arquiteto de interiores|Designer de interiores|Urbanista',
'Comunicação':'Fotógrafo de produtos|Ilustrador|Animador 2D|Motion designer|Copywriter|Revisor de textos|Assessor de imprensa|Relações públicas|Produtor de conteúdo|Influenciador digital|Apresentador|Roteirista|Cinegrafista|Diretor de arte|Analista de marketing|Assistente de marketing',
'Agricultura':'Operador de colheitadeira|Vaqueiro|Ordenhador|Tratador de animais|Avicultor|Suinocultor|Apicultor|Piscicultor|Viveirista|Fruticultor|Horticultor|Capataz rural|Caseiro|Trabalhador da cana|Zootecnista|Técnico agropecuário',
'Saúde e bem-estar':'Educador físico|Instrutor de pilates|Instrutor de ioga|Terapeuta holístico|Quiropraxista|Acupunturista|Nutricionista esportivo|Professor de dança|Professor de natação|Treinador esportivo',
'Serviços especializados':'Contador autônomo|Despachante documentalista|Tradutor juramentado|Perito|Avaliador de imóveis|Leiloeiro|Consultor de segurança alimentar|Consultor de boas práticas|Auditor de qualidade|Técnico em segurança alimentar|Consultor de RH|Coach de carreira|Assistente virtual|Síndico profissional|Administrador de condomínio|Vistoriador',
}
ALIASES={'nutri':'Nutricionista','auxiliar de cozinha':'Auxiliar de cozinha','garçonete':'Garçom','dev':'Desenvolvedor de software','designer de ux':'Designer UX','moto boy':'Motoboy','caixa':'Operador de caixa','eletricista residencial':'Eletricista','barman':'Bartender','padeira':'Padeiro','cozinheira':'Cozinheiro','vendedora':'Vendedor','confeiteira':'Confeiteiro','garcon':'Garçom','garcom':'Garçom','pedreira':'Pedreiro','faxineira':'Faxineiro','diarista domestica':'Diarista','motorista uber':'Motorista de aplicativo','entregador ifood':'Entregador','frontend':'Desenvolvedor front-end','backend':'Desenvolvedor back-end','fullstack':'Desenvolvedor full stack','dp':'Analista de departamento pessoal','rh':'Analista de RH','marido de aluguel':'Faz-tudo','ajudante de cozinha':'Auxiliar de cozinha','auxiliar de padeiro':'Ajudante de padeiro','enfermeira':'Enfermeiro','professora':'Professor','cabeleireira':'Cabeleireiro','camareira':'Camareiro','cozinheira':'Cozinheiro','atendente de padaria':'Atendente de balcão','repositora':'Repositor','tecnico em edificacoes':'Técnico em edificações','personal':'Personal trainer','social midia':'Social media','videomaker':'Videomaker'}
VALID = r'[^\W\d_]+(?:[ /\-][^\W\d_]+)*'


def key(s):
    return ' '.join(''.join(c for c in unicodedata.normalize('NFKD', s.lower()) if not unicodedata.combining(c)).split())


def history(db, label, operation, detail='', author=None):
    db.execute("INSERT INTO profession_history(label,operation,detail,author,created) VALUES (?,?,?,?,unixepoch())",
               (label, operation, detail, author))


def init(db):
    db.executescript('''CREATE TABLE IF NOT EXISTS profession_meta(label TEXT PRIMARY KEY COLLATE NOCASE, category TEXT NOT NULL, cbo TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS profession_alias(alias TEXT PRIMARY KEY,label TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS profession_suggestion(id INTEGER PRIMARY KEY, normalized TEXT UNIQUE, label TEXT NOT NULL, status TEXT DEFAULT 'pending', source TEXT NOT NULL);''')
    existing = {key(r[0]) for r in db.execute("SELECT label FROM catalog WHERE kind='role'")}
    existing |= {r[0] for r in db.execute("SELECT alias FROM profession_alias")}
    for source in (SEED, EXTRA):
        for category, labels in source.items():
            for label in labels.split('|'):
                k = key(label)
                if k in existing and source is EXTRA:
                    continue  # nunca duplica profissão ou sinônimo já existente
                if db.execute("SELECT 1 FROM profession_history WHERE operation='merge' AND label=?", (label,)).fetchone():
                    continue  # profissão fundida pela administração não é recriada
                existing.add(k)
                db.execute("INSERT OR IGNORE INTO catalog VALUES ('role',?)", (label,))
                db.execute('INSERT OR IGNORE INTO profession_meta(label,category) VALUES (?,?)', (label, category))
    labels = {key(r[0]): r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='role'")}
    for alias, label in ALIASES.items():
        if key(label) in labels and key(alias) not in labels:
            db.execute('INSERT OR IGNORE INTO profession_alias VALUES (?,?)', (key(alias), labels[key(label)]))


def lookup(db, s):
    k = key(s)
    a = db.execute('SELECT label FROM profession_alias WHERE alias=?', (k,)).fetchone()
    if a:
        return a[0]
    return next((r[0] for r in db.execute("SELECT label FROM catalog WHERE kind='role'") if key(r[0]) == k), None)


def cbo_match(db, s):
    """Correspondência exata (sem acentos/maiúsculas) com um título da tabela oficial importada."""
    return db.execute("SELECT code,title FROM cbo_reference WHERE normalized=?", (key(s),)).fetchone()


def normalize(db, s, source):
    s = ' '.join(s.split())
    known = lookup(db, s)
    if known:
        return known
    if 3 <= len(s) <= 80 and re.fullmatch(VALID, s, re.UNICODE):
        official = cbo_match(db, s)
        if official:
            # Correspondência confiável com referência validada: inclusão automática e global.
            label = s[:1].upper() + s[1:]
            db.execute("INSERT OR IGNORE INTO catalog VALUES ('role',?)", (label,))
            db.execute("INSERT OR IGNORE INTO profession_meta(label,category,cbo) VALUES (?,?,?)", (label, 'Outras', official['code']))
            history(db, label, 'auto', f'CBO {official["code"]} · origem: {source}')
            return label
        db.execute('INSERT OR IGNORE INTO profession_suggestion(normalized,label,source) VALUES (?,?,?)', (key(s), s, source))
    return s


def apply(db, data, action):
    if action in ('job', 'g_job') and isinstance(data.get('title'), str):
        data['title'] = normalize(db, data['title'], 'vaga')
    if action == 'profile' and isinstance(data.get('roles'), str):
        data['roles'] = ', '.join(dict.fromkeys(normalize(db, s, 'perfil') for s in data['roles'].split(',') if s.strip()))


def admin(db, data, field, require, author=None):
    op = field(data, 'operation')
    label = field(data, 'label', 80)
    category = field(data, 'category', 80, False) or 'Outras'
    cbo = field(data, 'cbo', 12, False)
    require(op in ('approve', 'reject', 'alias', 'edit', 'merge'), 'Operação inválida.', 400)
    require(not cbo or re.fullmatch(r'\d{4}-?\d{2}', cbo), 'Código CBO inválido (formato 0000-00).', 400)
    if op == 'reject':
        require(db.execute("UPDATE profession_suggestion SET status='rejected' WHERE normalized=? AND status='pending'", (key(label),)).rowcount,
                'Sugestão inexistente.', 400)
        history(db, label, 'reject', '', author)
        return
    if op in ('alias', 'merge'):
        target = lookup(db, field(data, 'target', 80))
        require(target, 'Profissão de destino inexistente.', 400)
        current = lookup(db, label)
        if op == 'merge':
            # Fusão não destrutiva: a duplicada vira sinônimo; registros antigos continuam legíveis.
            require(current and current != target, 'Informe uma profissão existente diferente do destino.', 400)
            db.execute("DELETE FROM catalog WHERE kind='role' AND label=?", (current,))
            db.execute("UPDATE profession_alias SET label=? WHERE label=?", (target, current))
            db.execute('INSERT OR REPLACE INTO profession_alias VALUES (?,?)', (key(current), target))
            history(db, current, 'merge', f'→ {target}', author)
            return
        require(not current or current == target, 'Nome já utilizado.', 400)
        db.execute('INSERT OR REPLACE INTO profession_alias VALUES (?,?)', (key(label), target))
        db.execute("UPDATE profession_suggestion SET status='approved' WHERE normalized=?", (key(label),))
        history(db, label, 'alias', f'→ {target}', author)
        return
    canonical = lookup(db, label) or label
    require(bool(re.fullmatch(VALID, canonical, re.UNICODE)), 'Nome inválido.', 400)
    if op == 'approve' and not cbo:
        official = cbo_match(db, canonical)
        cbo = official['code'] if official else ''
    before = db.execute('SELECT category,cbo FROM profession_meta WHERE label=?', (canonical,)).fetchone()
    db.execute("INSERT OR IGNORE INTO catalog VALUES ('role',?)", (canonical,))
    db.execute('INSERT OR REPLACE INTO profession_meta VALUES (?,?,?)', (canonical, category, cbo))
    db.execute("UPDATE profession_suggestion SET status='approved' WHERE normalized=?", (key(label),))
    history(db, canonical, op, f'{tuple(before) if before else "novo"} → ({category}, {cbo})', author)


def import_cbo(db, text, author=None):
    """Importa o CSV oficial 'CBO2002 - Ocupacao' (colunas CODIGO;TITULO, separador ';').
    Atualiza códigos das profissões do catálogo com nome idêntico. Não publica títulos novos sem revisão."""
    reader = csv.reader(io.StringIO(text), delimiter=';')
    rows = []
    for row in reader:
        if len(row) < 2:
            continue
        code, title = row[0].strip().strip('"'), row[1].strip().strip('"')
        if not re.fullmatch(r'\d{6}', code):
            continue  # cabeçalho ou linha inválida
        rows.append((f'{code[:4]}-{code[4:]}', title, key(title)))
    db.executemany('INSERT OR REPLACE INTO cbo_reference VALUES (?,?,?)', rows)
    linked = 0
    for (label,) in db.execute("SELECT label FROM catalog WHERE kind='role'").fetchall():
        match = cbo_match(db, label)
        if match:
            linked += db.execute("UPDATE profession_meta SET cbo=? WHERE label=? AND (cbo IS NULL OR cbo='')", (match['code'], label)).rowcount
    history(db, 'CBO', 'import', f'{len(rows)} ocupações; {linked} profissões vinculadas', author)
    return {'imported': len(rows), 'linked': linked}
