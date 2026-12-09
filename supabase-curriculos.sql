-- Capital Nutri — Banco de currículos (rode UMA vez no Supabase: SQL Editor > New query > colar > Run)

create table if not exists public.candidatos (
  id            text primary key,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz,
  expira_em     timestamptz,
  status        text not null default 'novo',
  nome          text not null,
  whatsapp      text not null,
  email         text,
  cidade        text,
  uf            text,
  cargos        jsonb not null default '[]'::jsonb,
  anos          int,
  empresas      text,
  resumo        text,
  imediato      boolean not null default false,
  temporario    boolean not null default false,
  banco_talentos boolean not null default false,
  arquivo_path  text,
  arquivo_nome  text,
  arquivo_tipo  text,
  notas         text not null default '',
  ip_hash       text,
  termo_versao  text,
  consentimento_em timestamptz
);

create index if not exists candidatos_criado_idx on public.candidatos (criado_em desc);
create index if not exists candidatos_ip_idx on public.candidatos (ip_hash, criado_em);

-- Mesma regra do site: RLS ligado e nenhum acesso público. Só o servidor (service_role) lê e grava.
alter table public.candidatos enable row level security;
revoke all on public.candidatos from anon, authenticated;

-- Pasta privada para os arquivos dos currículos.
insert into storage.buckets (id, name, public, file_size_limit)
values ('curriculos', 'curriculos', false, 5242880)
on conflict (id) do nothing;
