-- X GROWTH OS — 40-agent upgrade
-- Migration 0001: initial shared database schema (additive, single-owner)
--
-- Design:
--  * One owner only. Every row carries owner_id = auth.uid().
--  * Row Level Security is enabled on EVERY table with an owner_full_access
--    policy, so the publishable anon key can never read another user's rows
--    (there is only ever one user, and the policy enforces it in SQL).
--  * App records are stored as `payload` jsonb (the exact JSON the app
--    already persists locally) plus a stable `client_id` for idempotent
--    upserts from PC/Android, and a few queryable summary columns.
--  * This migration is additive only: it creates new tables and never
--    alters or drops existing data. Applied versions are recorded in
--    public.schema_versions. To roll back, restore the pre-migration
--    backup (see docs/BACKUP_RESTORE.md) — tables created here can be
--    dropped without affecting the app's local data.
--
-- Run this file once in the Supabase SQL Editor (Project → SQL Editor),
-- BEFORE first sign-in sync. Safe to re-run (IF NOT EXISTS guards).

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  username text unique,
  created_at timestamptz not null default now()
);

-- Auto-create a profile row when the owner auth user is created.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------- updated_at helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated on public.profiles;

-- ----------------------------------------------------------- shared tables
-- Common shape; extra summary columns are nullable and additive.

create table if not exists public.trends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.competitors (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.content_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.engagement_opportunities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.analytics_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.experiments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.calendar_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  scheduled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.publish_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.sponsorships (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  amount_cents bigint,
  currency text,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  amount_cents bigint,
  currency text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.rate_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.agent_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  agent_id text,
  agent_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.agent_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  agent_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  action_type text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

create table if not exists public.api_usage (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id text,
  payload jsonb not null default '{}'::jsonb,
  status text,
  provider text,
  agent_id text,
  cost_usd numeric(12, 6),
  units bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, client_id)
);

-- ------------------------------------------------------- schema versioning
create table if not exists public.schema_versions (
  version integer primary key,
  name text not null,
  applied_at timestamptz not null default now()
);

insert into public.schema_versions (version, name)
values (1, 'initial_schema')
on conflict (version) do nothing;

-- ------------------------------------------------------------- RLS policies
alter table public.profiles            enable row level security;
alter table public.trends              enable row level security;
alter table public.competitors         enable row level security;
alter table public.drafts              enable row level security;
alter table public.content_history     enable row level security;
alter table public.engagement_opportunities enable row level security;
alter table public.analytics_snapshots enable row level security;
alter table public.experiments         enable row level security;
alter table public.calendar_items      enable row level security;
alter table public.publish_records     enable row level security;
alter table public.sponsorships        enable row level security;
alter table public.campaigns           enable row level security;
alter table public.invoices            enable row level security;
alter table public.payouts             enable row level security;
alter table public.rate_cards          enable row level security;
alter table public.agent_jobs          enable row level security;
alter table public.agent_logs          enable row level security;
alter table public.approvals           enable row level security;
alter table public.api_usage           enable row level security;
alter table public.schema_versions     enable row level security;

drop policy if exists owner_full_access on public.profiles;
create policy owner_full_access on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists owner_full_access on public.trends;
create policy owner_full_access on public.trends
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.competitors;
create policy owner_full_access on public.competitors
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.drafts;
create policy owner_full_access on public.drafts
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.content_history;
create policy owner_full_access on public.content_history
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.engagement_opportunities;
create policy owner_full_access on public.engagement_opportunities
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.analytics_snapshots;
create policy owner_full_access on public.analytics_snapshots
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.experiments;
create policy owner_full_access on public.experiments
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.calendar_items;
create policy owner_full_access on public.calendar_items
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.publish_records;
create policy owner_full_access on public.publish_records
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.sponsorships;
create policy owner_full_access on public.sponsorships
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.campaigns;
create policy owner_full_access on public.campaigns
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.invoices;
create policy owner_full_access on public.invoices
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.payouts;
create policy owner_full_access on public.payouts
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.rate_cards;
create policy owner_full_access on public.rate_cards
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.agent_jobs;
create policy owner_full_access on public.agent_jobs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.agent_logs;
create policy owner_full_access on public.agent_logs
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.approvals;
create policy owner_full_access on public.approvals
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

drop policy if exists owner_full_access on public.api_usage;
create policy owner_full_access on public.api_usage
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- schema_versions is readable by the authenticated owner only.
drop policy if exists owner_read on public.schema_versions;
create policy owner_read on public.schema_versions
  for select using (auth.role() = 'authenticated');

-- ------------------------------------------------------------ updated_at triggers
drop trigger if exists trg_trends_updated on public.trends;
create trigger trg_trends_updated before update on public.trends
  for each row execute function public.set_updated_at();

drop trigger if exists trg_competitors_updated on public.competitors;
create trigger trg_competitors_updated before update on public.competitors
  for each row execute function public.set_updated_at();

drop trigger if exists trg_drafts_updated on public.drafts;
create trigger trg_drafts_updated before update on public.drafts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_content_history_updated on public.content_history;
create trigger trg_content_history_updated before update on public.content_history
  for each row execute function public.set_updated_at();

drop trigger if exists trg_engagement_updated on public.engagement_opportunities;
create trigger trg_engagement_updated before update on public.engagement_opportunities
  for each row execute function public.set_updated_at();

drop trigger if exists trg_analytics_updated on public.analytics_snapshots;
create trigger trg_analytics_updated before update on public.analytics_snapshots
  for each row execute function public.set_updated_at();

drop trigger if exists trg_experiments_updated on public.experiments;
create trigger trg_experiments_updated before update on public.experiments
  for each row execute function public.set_updated_at();

drop trigger if exists trg_calendar_updated on public.calendar_items;
create trigger trg_calendar_updated before update on public.calendar_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_publish_updated on public.publish_records;
create trigger trg_publish_updated before update on public.publish_records
  for each row execute function public.set_updated_at();

drop trigger if exists trg_sponsorships_updated on public.sponsorships;
create trigger trg_sponsorships_updated before update on public.sponsorships
  for each row execute function public.set_updated_at();

drop trigger if exists trg_campaigns_updated on public.campaigns;
create trigger trg_campaigns_updated before update on public.campaigns
  for each row execute function public.set_updated_at();

drop trigger if exists trg_invoices_updated on public.invoices;
create trigger trg_invoices_updated before update on public.invoices
  for each row execute function public.set_updated_at();

drop trigger if exists trg_payouts_updated on public.payouts;
create trigger trg_payouts_updated before update on public.payouts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_rate_cards_updated on public.rate_cards;
create trigger trg_rate_cards_updated before update on public.rate_cards
  for each row execute function public.set_updated_at();

drop trigger if exists trg_agent_jobs_updated on public.agent_jobs;
create trigger trg_agent_jobs_updated before update on public.agent_jobs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_agent_logs_updated on public.agent_logs;
create trigger trg_agent_logs_updated before update on public.agent_logs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_approvals_updated on public.approvals;
create trigger trg_approvals_updated before update on public.approvals
  for each row execute function public.set_updated_at();

drop trigger if exists trg_api_usage_updated on public.api_usage;
create trigger trg_api_usage_updated before update on public.api_usage
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------------- indexes
create index if not exists idx_drafts_owner_updated on public.drafts (owner_id, updated_at desc);
create index if not exists idx_trends_owner_updated on public.trends (owner_id, updated_at desc);
create index if not exists idx_agent_jobs_owner_updated on public.agent_jobs (owner_id, updated_at desc);
create index if not exists idx_approvals_owner_status on public.approvals (owner_id, status);
create index if not exists idx_api_usage_owner_created on public.api_usage (owner_id, created_at desc);
