-- X GROWTH OS — 40-agent upgrade
-- Migration 0002: settings table for PC/Android settings synchronisation.
--
-- Additive only (creates one new table). Settings payloads synced by the
-- app are ALWAYS sanitized first (no Supabase keys, no local-gate hashes,
-- no tokens — those stay per-device). The single row uses
-- client_id = 'owner-settings'; last-write-wins by payload.updatedAt.
--
-- Existing projects: run this once in the Supabase SQL Editor after 0001.
-- Fresh projects: run 0001 then 0002 in order. Safe to re-run.

create table if not exists public.settings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

alter table public.settings enable row level security;

drop policy if exists owner_full_access on public.settings;
create policy owner_full_access on public.settings
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop trigger if exists trg_settings_updated on public.settings;
create trigger trg_settings_updated before update on public.settings
  for each row execute function public.set_updated_at();

create index if not exists idx_settings_owner_updated on public.settings (owner_id, updated_at desc);

insert into public.schema_versions (version, name)
values (2, 'settings_table')
on conflict (version) do nothing;
