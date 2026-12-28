-- Capital Nutri — Central de Gestão, GESTÃO COMERCIAL (fase 1: leads, funil, histórico, tarefas e propostas)
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só cria tabelas NOVAS (não mexe em nada existente). Pode rodar de novo sem problema.

create table if not exists public.central_leads (
  id                 bigint generated always as identity primary key,
  nome               text not null default '',
  empresa            text not null default '',
  telefone           text not null default '',
  email              text not null default '',
  cidade             text not null default '',
  segmento           text not null default '',
  unidades           text not null default '',
  funcionarios       text not null default '',
  faturamento        text not null default '',
  servico_interesse  text not null default '',
  necessidade        text not null default '',
  tem_assessoria     text not null default '',      -- '', 'sim', 'nao'
  urgencia           text not null default '',      -- '', 'alta', 'media', 'baixa'
  papel_decisao      text not null default '',
  canal              text not null default '',      -- por onde conversamos (whatsapp, telefone...)
  origem             text not null default 'nao identificada',   -- como nos conheceu
  campanha           text not null default '',
  autorizacao_contato text not null default 'nao informada',     -- registro do consentimento, quando existir
  etapa              text not null default 'novo',
  responsavel_id     uuid not null,
  proximo_passo      text not null default '',
  proximo_retorno    date,
  valor_estimado     numeric(12,2),                 -- ESTIMATIVA informada pela equipe
  motivo_perda       text not null default '',
  observacoes        text not null default '',
  ultimo_contato_em  timestamptz,
  fechado_em         timestamptz,
  cliente_id         text,                          -- preenchido só quando a Direção converte em cliente
  criado_por         uuid,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now()
);
create index if not exists central_leads_etapa on public.central_leads (etapa);
create index if not exists central_leads_resp on public.central_leads (responsavel_id);

create table if not exists public.central_lead_hist (
  id         bigint generated always as identity primary key,
  lead_id    bigint not null references public.central_leads(id) on delete cascade,
  tipo       text not null default 'nota',          -- nota, contato, etapa, sistema
  texto      text not null default '',
  de         text,
  para       text,
  por        uuid,
  criado_em  timestamptz not null default now()
);
create index if not exists central_lead_hist_lead on public.central_lead_hist (lead_id, criado_em);

create table if not exists public.central_lead_tarefas (
  id             bigint generated always as identity primary key,
  lead_id        bigint not null references public.central_leads(id) on delete cascade,
  titulo         text not null,
  prazo          date,
  responsavel_id uuid not null,
  feito          boolean not null default false,
  feito_em       timestamptz,
  criado_por     uuid,
  criado_em      timestamptz not null default now()
);
create index if not exists central_lead_tarefas_lead on public.central_lead_tarefas (lead_id);

create table if not exists public.central_lead_propostas (
  id            bigint generated always as identity primary key,
  lead_id       bigint not null references public.central_leads(id) on delete cascade,
  servico       text not null default '',
  valor         numeric(12,2),
  faixa         text not null default '',           -- texto livre quando for faixa ("a partir de...")
  periodicidade text not null default '',
  condicoes     text not null default '',
  status        text not null default 'rascunho',   -- rascunho, enviada, em negociação, aceita, recusada
  enviada_em    date,
  retorno_em    date,
  criado_por    uuid,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists central_lead_propostas_lead on public.central_lead_propostas (lead_id);

-- RLS ligado e nenhum acesso público: só o servidor (service_role) lê e grava.
alter table public.central_leads enable row level security;
alter table public.central_lead_hist enable row level security;
alter table public.central_lead_tarefas enable row level security;
alter table public.central_lead_propostas enable row level security;
revoke all on public.central_leads, public.central_lead_hist, public.central_lead_tarefas, public.central_lead_propostas from anon, authenticated;
