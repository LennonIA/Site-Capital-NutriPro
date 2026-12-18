-- Capital Nutri — Central de Gestão, ETAPA 3 (Clientes, Contratos e Financeiro)
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só cria tabelas NOVAS. Pode rodar de novo sem problema.

create table if not exists public.central_clientes (
  id              text primary key,
  nome            text not null,
  razao_social    text not null default '',
  cnpj            text not null default '',
  cidade          text not null default '',
  status          text not null default 'ativo' check (status in ('ativo','a iniciar','ex-cliente')),
  inicio          date,
  fim             date,
  nutricionista_id uuid,
  observacoes     text not null default '',
  atualizado_em   timestamptz not null default now(),
  atualizado_por  uuid
);

create table if not exists public.central_contratos (
  cliente_id      text primary key references public.central_clientes(id) on delete cascade,
  contratante     text not null default '',
  valor_mensal    numeric(12,2),
  dia_pagamento   int check (dia_pagamento between 1 and 31),
  vigencia_inicio date,
  vigencia_fim    date,
  renovacao       text not null default '',
  visitas         text not null default '',
  aviso_dias      int,
  multa           text not null default '',
  foro            text not null default '',
  observacoes     text not null default '',
  atualizado_em   timestamptz not null default now()
);

create table if not exists public.central_receitas (
  id           bigint generated always as identity primary key,
  competencia  date not null,
  cliente_id   text,
  cliente_nome text not null,
  descricao    text not null default '',
  valor        numeric(12,2) not null,
  pago         boolean not null default true,
  origem       text not null default 'manual'
);
create index if not exists central_receitas_comp on public.central_receitas (competencia);

create table if not exists public.central_despesas (
  id          bigint generated always as identity primary key,
  competencia date not null,
  categoria   text not null default '',
  descricao   text not null default '',
  valor       numeric(12,2) not null,
  origem      text not null default 'manual'
);
create index if not exists central_despesas_comp on public.central_despesas (competencia);

-- RLS ligado e nenhum acesso público: só o servidor (service_role) lê e grava.
alter table public.central_clientes  enable row level security;
alter table public.central_contratos enable row level security;
alter table public.central_receitas  enable row level security;
alter table public.central_despesas  enable row level security;
revoke all on public.central_clientes, public.central_contratos, public.central_receitas, public.central_despesas from anon, authenticated;
