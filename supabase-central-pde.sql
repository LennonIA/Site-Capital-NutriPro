-- Capital Nutri — Central de Gestão, ETAPA 2 (Plano Diretor Estratégico no banco)
-- Rode UMA vez: Supabase > SQL Editor > New query > colar > Run. Só cria tabela NOVA. Pode rodar de novo sem problema.

create table if not exists public.central_pde_itens (
  id             text primary key,
  status         text not null default 'sem texto' check (status in ('aprovado','em revisão','rascunho','sem texto')),
  texto          text not null default '',
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid
);

-- RLS ligado e nenhum acesso público: só o servidor (service_role) lê e grava.
alter table public.central_pde_itens enable row level security;
revoke all on public.central_pde_itens from anon, authenticated;
