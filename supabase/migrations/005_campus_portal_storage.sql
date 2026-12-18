-- Store the existing application workspace in the current Supabase project.
-- The server holds a short lease across each workspace transaction, including checkout verification.
create table if not exists public.campus_workspace_store (
  id integer primary key check (id = 1),
  state jsonb not null default '{"sessions":{},"workspaces":{}}'::jsonb,
  lease uuid,
  lease_until timestamptz
);
alter table public.campus_workspace_store enable row level security;
revoke all on table public.campus_workspace_store from public, anon, authenticated, service_role;
insert into public.campus_workspace_store(id) values (1) on conflict do nothing;

create or replace function public.campus_store_acquire(p_lease uuid)
returns jsonb language sql security definer set search_path = '' as $$
  update public.campus_workspace_store
     set lease = p_lease, lease_until = clock_timestamp() + interval '60 seconds'
   where id = 1 and (lease is null or lease_until < clock_timestamp())
  returning state;
$$;

create or replace function public.campus_store_finish(p_lease uuid, p_state jsonb)
returns boolean language sql security definer set search_path = '' as $$
  with updated as (
    update public.campus_workspace_store
       set state = coalesce(p_state, state), lease = null, lease_until = null
     where id = 1 and lease = p_lease and lease_until >= clock_timestamp()
    returning id
  ) select exists(select 1 from updated);
$$;

revoke all on function public.campus_store_acquire(uuid) from public, anon, authenticated;
revoke all on function public.campus_store_finish(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.campus_store_acquire(uuid) to service_role;
grant execute on function public.campus_store_finish(uuid, jsonb) to service_role;
