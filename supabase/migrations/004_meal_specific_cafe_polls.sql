-- Apply after 003_campus_marketplace.sql.
-- Preserves existing menu rows while making meal availability explicit.
begin;

alter table public.menu_items
  add column if not exists available_meals text[] not null default array['breakfast','lunch','dinner'];

update public.menu_items
set available_meals = array[lower(meal_type)]
where lower(meal_type) in ('breakfast','lunch','dinner')
  and available_meals = array['breakfast','lunch','dinner'];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'menu_items_meal_type_check') then
    alter table public.menu_items add constraint menu_items_meal_type_check
      check (lower(meal_type) in ('breakfast','lunch','dinner')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'menu_items_available_meals_check') then
    alter table public.menu_items add constraint menu_items_available_meals_check
      check (cardinality(available_meals) > 0 and available_meals <@ array['breakfast','lunch','dinner']::text[]) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'daily_menus_meal_type_check') then
    alter table public.daily_menus add constraint daily_menus_meal_type_check
      check (lower(meal_type) in ('breakfast','lunch','dinner')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'menu_polls_meal_type_check') then
    alter table public.menu_polls add constraint menu_polls_meal_type_check
      check (lower(meal_type) in ('breakfast','lunch','dinner')) not valid;
  end if;
end $$;

create or replace function public.campus_cast_vote(p_poll uuid,p_option uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.menu_polls%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into p from public.menu_polls where id=p_poll for update;
  if not found or p.status <> 'open' or p.closes_at <= now() then raise exception 'Voting is closed'; end if;
  if not exists(select 1 from public.poll_options where id=p_option and poll_id=p_poll) then raise exception 'Invalid option'; end if;
  if not exists(
    select 1 from public.student_profiles sp join public.profiles profile on profile.id=sp.profile_id
    where sp.profile_id=auth.uid() and profile.role='student' and sp.verification_status='verified'
      and (
        exists(select 1 from public.mess_profiles outlet where outlet.id=p.mess_id and outlet.outlet_type in ('cafe','proposed_cafe'))
        or exists(
          select 1 from public.subscriptions s
          left join public.mess_plans plan on plan.id=s.mess_plan_id
          left join public.fitmeal_plans fit on fit.id=s.fitmeal_plan_id
          where s.student_id=auth.uid() and s.mess_id=p.mess_id and s.status='active'
            and s.start_date <= (now() at time zone 'Asia/Kolkata')::date and s.expiry_date > p.meal_date
            and (jsonb_path_exists(plan.meal_timings, '$[*] ? (@.meal_type == $slot)', jsonb_build_object('slot',lower(p.meal_type)))
              or jsonb_path_exists(fit.meal_schedule, '$[*] ? (@.meal_type == $slot)', jsonb_build_object('slot',lower(p.meal_type))))
        )
      )
  ) then raise exception 'Verified student with eligible outlet access required'; end if;
  insert into public.poll_votes(poll_id,option_id,student_id) values (p_poll,p_option,auth.uid());
end $$;

commit;
