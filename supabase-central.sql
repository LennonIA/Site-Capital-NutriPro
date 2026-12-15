-- Capital Nutri — Central de Gestão, ETAPA 1B (login individual)
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run.
-- Só cria tabelas NOVAS (prefixo central_). Não altera nada que já existe. Pode rodar de novo sem problema.

create table if not exists public.central_perfis (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  usuario        text not null unique,
  nome           text not null,
  cargo          text,
  papel          text not null check (papel in ('direcao','coordenacao','nutricionista','financeiro','comercial')),
  ativo          boolean not null default true,
  trocar_senha   boolean not null default true,
  sessao_versao  int not null default 1,
  criado_em      timestamptz not null default now(),
  ultimo_login   timestamptz
);

create table if not exists public.central_auditoria (
  id        bigserial primary key,
  quando    timestamptz not null default now(),
  user_id   uuid,
  acao      text not null,
  detalhe   jsonb not null default '{}'::jsonb,
  ip_hash   text
);
create index if not exists central_auditoria_falhas_idx on public.central_auditoria (acao, ip_hash, quando);

-- Mesma regra do resto do projeto: RLS ligado, nenhum acesso público. Só o servidor (service_role) lê e grava.
alter table public.central_perfis enable row level security;
alter table public.central_auditoria enable row level security;
revoke all on public.central_perfis from anon, authenticated;
revoke all on public.central_auditoria from anon, authenticated;
revoke all on sequence public.central_auditoria_id_seq from anon, authenticated;
