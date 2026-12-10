-- Rode UMA vez no SQL Editor do Supabase ANTES de publicar a versão com o Termo de Consentimento.
-- Guarda qual versão do termo a pessoa aceitou e quando (prova do consentimento — LGPD).
alter table public.candidatos add column if not exists termo_versao text;
alter table public.candidatos add column if not exists consentimento_em timestamptz;
