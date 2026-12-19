-- Capital Nutri — Central de Gestão, AGENDA
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só cria uma tabela NOVA. Pode rodar de novo sem problema.

create table if not exists public.central_agenda (
  id             bigint generated always as identity primary key,
  titulo         text not null,
  descricao      text not null default '',
  tipo           text not null default 'tarefa' check (tipo in ('tarefa','reunião','visita','outro')),
  data           date not null,
  hora_inicio    time,
  hora_fim       time,
  responsavel_id uuid not null,
  cliente_id     text,
  status         text not null default 'a fazer' check (status in ('a fazer','feito','cancelado')),
  criado_por     uuid,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);
create index if not exists central_agenda_data on public.central_agenda (data);
create index if not exists central_agenda_resp on public.central_agenda (responsavel_id, data);

-- RLS ligado e nenhum acesso público: só o servidor (service_role) lê e grava.
alter table public.central_agenda enable row level security;
revoke all on public.central_agenda from anon, authenticated;
