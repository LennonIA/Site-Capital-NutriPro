-- Capital Nutri — Central de Gestão, VISITAS TÉCNICAS
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só adiciona colunas na tabela da Agenda. Pode rodar de novo sem problema.
-- Pré-requisito: a tabela da Agenda (supabase-central-agenda.sql) já deve existir.

alter table public.central_agenda add column if not exists relato        text;
alter table public.central_agenda add column if not exists evidencia     text;
alter table public.central_agenda add column if not exists motivo        text;
alter table public.central_agenda add column if not exists concluida_em  timestamptz;
alter table public.central_agenda add column if not exists concluida_por uuid;
