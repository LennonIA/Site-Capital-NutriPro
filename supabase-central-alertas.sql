-- Central — alertas da Agenda por e-mail. Rode UMA vez no Supabase > SQL Editor. Só adiciona uma coluna; pode rodar de novo.
alter table public.central_perfis add column if not exists email_contato text;
