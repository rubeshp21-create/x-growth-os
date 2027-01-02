-- X GROWTH OS — mandatory TOTP MFA / AAL2 enforcement
--
-- This migration hardens existing owner policies. It does not create or modify
-- Supabase MFA factors; factors are enrolled by the owner through Supabase Auth.
-- Run only after the owner has successfully enrolled TOTP MFA.

create or replace function public.is_owner_aal2(required_owner uuid)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    auth.role() = 'authenticated'
    and auth.jwt() ->> 'aal' = 'aal2'
    and auth.uid() = required_owner
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'trends','competitors','drafts','content_history','engagement_opportunities',
    'analytics_snapshots','experiments','calendar_items','publish_records',
    'sponsorships','campaigns','invoices','payouts','rate_cards','agent_jobs',
    'agent_logs','approvals','api_usage','settings'
  ]
  loop
    execute format('drop policy if exists owner_full_access on public.%I', table_name);
    execute format(
      'create policy owner_full_access on public.%I for all using (public.is_owner_aal2(owner_id)) with check (public.is_owner_aal2(owner_id))',
      table_name
    );
  end loop;
end;
$$;

drop policy if exists owner_full_access on public.profiles;
create policy owner_full_access on public.profiles
  for all
  using (
    auth.role() = 'authenticated'
    and auth.jwt() ->> 'aal' = 'aal2'
    and auth.uid() = id
  )
  with check (
    auth.role() = 'authenticated'
    and auth.jwt() ->> 'aal' = 'aal2'
    and auth.uid() = id
  );

drop policy if exists owner_read on public.schema_versions;
create policy owner_read on public.schema_versions
  for select using (
    auth.role() = 'authenticated'
    and auth.jwt() ->> 'aal' = 'aal2'
  );

insert into public.schema_versions (version, name)
values (3, 'owner_mfa_aal2')
on conflict (version) do nothing;
