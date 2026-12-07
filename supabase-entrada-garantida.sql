-- Execute uma única vez no SQL Editor do Supabase.
-- O dataset e os metadados são gravados em uma única linha JSONB:
-- a atualização é atômica e uma falha não substitui a última versão válida.

create table if not exists public.entrada_garantida_cache (
  id text primary key check (id = 'entrada-garantida'),
  dataset jsonb not null,
  meta jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.entrada_garantida_cache enable row level security;

-- Não crie políticas públicas. A API da Vercel acessa a tabela usando
-- SUPABASE_SERVICE_ROLE_KEY exclusivamente no servidor.
revoke all on table public.entrada_garantida_cache from anon, authenticated;
grant all on table public.entrada_garantida_cache to service_role;
