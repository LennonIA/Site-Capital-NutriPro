import tempfile, os, sqlite3
os.environ['VOOK_MODE']='marketplace'
from pathlib import Path
import app, professions
with tempfile.TemporaryDirectory() as tmp:
 app.DB=str(Path(tmp)/'test.sqlite');app.DEMO=True;app.initialize()
 with app.connect() as db:
  assert professions.lookup(db,'NUTRI')=='Nutricionista'
  assert professions.lookup(db,'eletricista')=='Eletricista'
  count=db.execute("SELECT count(*) FROM catalog WHERE kind='role'").fetchone()[0]
  assert count>=140
  worker={'id':1,'role':'worker'};admin={'id':3,'role':'admin'}
  app.mutate(db,worker,'profession_suggest',{'label':'Especialista em fermentação natural'})
  app.mutate(db,worker,'profession_suggest',{'label':'especialista em fermentacao natural'})
  assert db.execute('SELECT count(*) FROM profession_suggestion').fetchone()[0]==1
  assert not professions.lookup(db,'Especialista em fermentação natural')
  app.mutate(db,admin,'profession_admin',{'operation':'approve','label':'Especialista em fermentação natural','category':'Alimentação'})
  assert professions.lookup(db,'especialista em fermentacao natural')=='Especialista em fermentação natural'
  try: app.mutate(db,worker,'profession_admin',{'operation':'approve','label':'Teste'})
  except app.Invalid: pass
  else: raise AssertionError('permission')
 with app.connect() as db: assert professions.lookup(db,'Especialista em fermentação natural')
 app.initialize()
 with app.connect() as db: assert db.execute("SELECT count(*) FROM catalog WHERE kind='role'").fetchone()[0]==count+1
 print(f'Catálogo: {count} funções iniciais; normalização, duplicidade, aprovação, autorização e persistência OK.')
