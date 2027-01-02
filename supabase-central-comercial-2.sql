-- Capital Nutri — Central de Gestão, GESTÃO COMERCIAL (fase 2: funil unificado, prospecção presencial, saídas, leads do site e reunião na Agenda)
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só ADICIONA colunas e uma tabela nova; não apaga nem altera nada que já existe. Pode rodar de novo sem problema.
-- Rode DEPOIS de supabase-central-comercial.sql.

-- 1) Campos novos no lead/estabelecimento
alter table public.central_leads add column if not exists bairro           text not null default '';
alter table public.central_leads add column if not exists primeira_visita  date;
alter table public.central_leads add column if not exists falou_decisor    text not null default '';   -- '', 'sim', 'nao'
alter table public.central_leads add column if not exists falou_decisor_em date;
alter table public.central_leads add column if not exists decisor_nome     text not null default '';
alter table public.central_leads add column if not exists decisor_funcao   text not null default '';
alter table public.central_leads add column if not exists objecao          text not null default '';
alter table public.central_leads add column if not exists origem_ref       text;                       -- protocolo do formulário do site (evita duplicar)
create unique index if not exists central_leads_origem_ref_uq on public.central_leads (origem_ref) where origem_ref is not null;
create index if not exists central_leads_primeira_visita_idx on public.central_leads (primeira_visita);

-- 2) Histórico: data do contato, próxima ação e data
alter table public.central_lead_hist add column if not exists data_contato date;
alter table public.central_lead_hist add column if not exists proxima_acao text not null default '';
alter table public.central_lead_hist add column if not exists proxima_data date;
create index if not exists central_lead_hist_data_idx on public.central_lead_hist (data_contato);

-- 3) Proposta: valor mensal OU valor do projeto
alter table public.central_lead_propostas add column if not exists tipo_valor text not null default '';  -- '', 'mensal', 'projeto'

-- 4) Saídas de prospecção (tempo efetivo: hora de início e fim)
create table if not exists public.central_prospeccao_saidas (
  id              bigint generated always as identity primary key,
  data            date not null,
  responsavel_id  uuid not null,
  hora_inicio     time not null,
  hora_fim        time not null,
  minutos         integer not null default 0,
  observacao      text not null default '',
  criado_por      uuid,
  criado_em       timestamptz not null default now()
);
create index if not exists central_prospeccao_saidas_data_idx on public.central_prospeccao_saidas (data);
alter table public.central_prospeccao_saidas enable row level security;
revoke all on public.central_prospeccao_saidas from anon, authenticated;

-- 5) Agenda: vínculo opcional com o lead (reunião comercial)
alter table public.central_agenda add column if not exists lead_id bigint;
create index if not exists central_agenda_lead_idx on public.central_agenda (lead_id);
