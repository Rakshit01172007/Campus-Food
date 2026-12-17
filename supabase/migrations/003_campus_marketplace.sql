-- Apply after supabase/schema.sql. Existing business rows are preserved.
begin;

create table public.universities (
  id text primary key,
  name text not null,
  address text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180)
);
insert into public.universities values (
  'graphic-era-dehradun','Graphic Era (Deemed to be University)',
  '566/6, Bell Road, Society Area, Clement Town, Dehradun, Uttarakhand 248002, India',
  30.2679993,77.9960119
) on conflict do nothing;
alter table public.mess_profiles add column university_id text references public.universities(id);
alter table public.mess_profiles add column outlet_type text not null default 'mess' check (outlet_type in ('mess','fitness','cafe','proposed_cafe'));
alter table public.subscriptions add constraint subscription_balance_check check (meals_redeemed between 0 and meals_included) not valid;
alter table public.subscriptions add constraint subscription_dates_check check (expiry_date > start_date) not valid;
alter table public.menu_items add column stock integer not null default 0 check (stock >= 0);
alter table public.menu_items add column is_vegetarian boolean;
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id),
  label text not null,
  unique(mess_id,label)
);
alter table public.menu_items add column category_id uuid references public.menu_categories(id);
create table public.campus_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  label text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  source text not null check (source in ('gps','pin','google','demo'))
);
create table public.campus_carts (
  user_id uuid primary key references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  updated_at timestamptz not null default now()
);
create table public.food_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  mode public.fulfilment_mode not null,
  address_id uuid references public.campus_addresses(id),
  status text not null default 'placed' check (status in ('placed','accepted','preparing','ready','rider_assigned','out_for_delivery','delivered','collected','served','cancelled')),
  total_paise bigint not null check (total_paise >= 0),
  created_at timestamptz not null default now(),
  check (mode <> 'delivery' or address_id is not null)
);
create table public.food_order_items (
  order_id uuid not null references public.food_orders(id) on delete cascade,
  item_id uuid not null references public.menu_items(id),
  quantity integer not null check (quantity between 1 and 12),
  unit_paise bigint not null check (unit_paise >= 0),
  primary key(order_id,item_id)
);
create table public.campus_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  idempotency_key text not null,
  food_order_id uuid unique references public.food_orders(id),
  subscription_id uuid unique references public.subscriptions(id),
  provider_order text unique,
  provider_payment text unique,
  amount_paise bigint not null check (amount_paise > 0),
  currency char(3) not null default 'INR' check (currency = 'INR'),
  status text not null default 'pending' check (status in ('pending','captured','failed','cancelled')),
  provider text not null check (provider in ('razorpay_test','simulated')),
  created_at timestamptz not null default now(),
  unique(user_id,idempotency_key),
  check (num_nonnulls(food_order_id,subscription_id) <= 1)
);
create table public.campus_riders (
  id uuid primary key default gen_random_uuid(),
  demo_name text not null,
  available boolean not null default true,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180)
);
create table public.campus_rider_assignments (
  order_id uuid primary key references public.food_orders(id),
  rider_id uuid not null references public.campus_riders(id),
  assigned_at timestamptz not null default now(),
  released_at timestamptz
);
create unique index campus_one_active_rider_order on public.campus_rider_assignments(rider_id) where released_at is null;
create table public.campus_partnerships (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id),
  mess_id uuid not null unique references public.mess_profiles(id),
  label text not null,
  status text not null check (status in ('proposed','approved','inactive'))
);
create table public.internship_applications (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_profiles(profile_id),
  partnership_id uuid not null references public.campus_partnerships(id),
  department text not null,
  details jsonb not null,
  status text not null default 'submitted' check (status in ('submitted','under_review','approved','rejected','enrolled')),
  submitted_at timestamptz not null default now()
);
create unique index campus_one_active_application on public.internship_applications(student_id,partnership_id) where status <> 'rejected';
create table public.campus_internships (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.internship_applications(id),
  student_id uuid not null references public.profiles(id),
  supervisor_id uuid not null references public.profiles(id),
  started_on date not null
);
create table public.campus_intern_tasks (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.campus_internships(id),
  title text not null,
  completed_at timestamptz
);
create table public.campus_intern_shifts (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.campus_internships(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at)
);
create table public.campus_intern_attendance (
  shift_id uuid primary key references public.campus_intern_shifts(id),
  attended_minutes integer not null check (attended_minutes >= 0),
  approved_by uuid not null references public.profiles(id)
);
create table public.campus_stipends (
  internship_id uuid references public.campus_internships(id),
  period date not null,
  earned_paise bigint not null check (earned_paise >= 0),
  paid_paise bigint not null check (paid_paise between 0 and earned_paise),
  primary key(internship_id,period)
);
create table public.campus_intern_claims (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.campus_internships(id),
  note text not null,
  amount_paise bigint not null check (amount_paise > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected'))
);
create table public.campus_intern_reports (
  id uuid primary key default gen_random_uuid(),
  internship_id uuid not null references public.campus_internships(id),
  note text not null,
  reported_at timestamptz not null default now()
);
create table public.campus_outlet_expenses (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id),
  category text not null,
  expense_date date not null,
  note text not null,
  amount_paise bigint not null check (amount_paise > 0)
);
create index campus_food_orders_user on public.food_orders(user_id,created_at desc);
create index campus_food_orders_outlet on public.food_orders(mess_id,created_at desc);
create index campus_expenses_outlet_date on public.campus_outlet_expenses(mess_id,expense_date);
create unique index campus_meal_poll_daily on public.menu_polls(mess_id,meal_date,meal_type) where status in ('open','closed','awaiting_confirmation','confirmed');

-- Prevent self-assignment of sensitive columns through existing policies.
revoke update on public.profiles from authenticated, anon;
grant update(full_name,avatar_url) on public.profiles to authenticated;
revoke insert,update on public.student_profiles from authenticated, anon;
revoke insert,update on public.mess_profiles from authenticated, anon;
revoke insert,update on public.subscriptions from authenticated, anon;
revoke insert,update,delete on public.poll_votes from authenticated, anon;
revoke insert,update,delete on public.meal_redemptions from authenticated, anon;

create function public.campus_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;
create function public.campus_owns(uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.mess_profiles m join public.profiles p on p.id=m.owner_id
    where m.id=$1 and p.id=auth.uid() and p.role='mess_owner')
$$;
create function public.campus_can_read_intern(uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.campus_is_admin() or exists(select 1 from public.campus_internships
    where id=$1 and auth.uid() in (student_id,supervisor_id))
$$;

do $$
declare item text;
begin
  foreach item in array array['universities','menu_categories','campus_addresses','campus_carts','food_orders',
    'food_order_items','campus_payments','campus_riders','campus_rider_assignments','campus_partnerships',
    'internship_applications','campus_internships','campus_intern_tasks','campus_intern_shifts','campus_intern_attendance',
    'campus_stipends','campus_intern_claims','campus_intern_reports','campus_outlet_expenses',
    'mess_locations','mess_verification','plan_meal_items','subscription_preferences','menu_items','daily_menus',
    'weekly_menus','menu_polls','poll_options','confirmed_menus','meal_orders','reviews']
  loop
    execute format('alter table public.%I enable row level security',item);
  end loop;
end $$;

create policy campus_university_read on public.universities for select using (true);
create policy campus_address_owner on public.campus_addresses for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy campus_cart_owner on public.campus_carts for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
create policy campus_food_order_read on public.food_orders for select to authenticated using (auth.uid()=user_id or public.campus_owns(mess_id));
create policy campus_food_line_read on public.food_order_items for select to authenticated using (exists(select 1 from public.food_orders o where o.id=order_id));
create policy campus_payments_read on public.campus_payments for select to authenticated using (auth.uid()=user_id);
create policy campus_partnership_read on public.campus_partnerships for select using (status <> 'inactive' or public.campus_is_admin());
create policy campus_application_read on public.internship_applications for select to authenticated using (auth.uid()=student_id or public.campus_is_admin());
create policy campus_intern_read on public.campus_internships for select to authenticated using (public.campus_can_read_intern(id));
create policy campus_intern_task_read on public.campus_intern_tasks for select to authenticated using (public.campus_can_read_intern(internship_id));
create policy campus_intern_shift_read on public.campus_intern_shifts for select to authenticated using (public.campus_can_read_intern(internship_id));
create policy campus_attendance_read on public.campus_intern_attendance for select to authenticated using (exists(select 1 from public.campus_intern_shifts s where s.id=shift_id));
create policy campus_stipend_read on public.campus_stipends for select to authenticated using (public.campus_can_read_intern(internship_id));
create policy campus_claim_read on public.campus_intern_claims for select to authenticated using (public.campus_can_read_intern(internship_id));
create policy campus_report_read on public.campus_intern_reports for select to authenticated using (public.campus_can_read_intern(internship_id));
create policy campus_expenses_owner on public.campus_outlet_expenses for all to authenticated using (public.campus_owns(mess_id)) with check (public.campus_owns(mess_id));
create policy campus_owner_subscription_read on public.subscriptions for select to authenticated using (public.campus_owns(mess_id));
create policy campus_menu_read on public.menu_items for select using (public.campus_owns(mess_id) or exists(select 1 from public.mess_profiles m where m.id=mess_id and m.is_approved));
create policy campus_menu_owner on public.menu_items for all to authenticated using (public.campus_owns(mess_id)) with check (public.campus_owns(mess_id));
create policy campus_poll_read on public.menu_polls for select using (public.campus_owns(mess_id) or status not in ('draft','cancelled') and exists(select 1 from public.mess_profiles m where m.id=mess_id and m.is_approved));
create policy campus_option_read on public.poll_options for select using (exists(select 1 from public.menu_polls p where p.id=poll_id));
create policy campus_daily_read on public.daily_menus for select using (public.campus_owns(mess_id) or published and exists(select 1 from public.mess_profiles m where m.id=mess_id and m.is_approved));
create policy campus_weekly_read on public.weekly_menus for select using (public.campus_owns(mess_id) or published and exists(select 1 from public.mess_profiles m where m.id=mess_id and m.is_approved));

create function public.campus_cast_vote(p_poll uuid,p_option uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.menu_polls%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into p from public.menu_polls where id=p_poll for update;
  if not found or p.status <> 'open' or p.closes_at <= now() then raise exception 'Voting is closed'; end if;
  if not exists(select 1 from public.poll_options where id=p_option and poll_id=p_poll) then raise exception 'Invalid option'; end if;
  if not exists(select 1 from public.subscriptions s join public.student_profiles u on u.profile_id=s.student_id
    left join public.mess_plans plan on plan.id=s.mess_plan_id left join public.fitmeal_plans fit on fit.id=s.fitmeal_plan_id
    where s.student_id=auth.uid() and u.verification_status='verified' and s.mess_id=p.mess_id and s.status='active'
      and s.start_date <= (now() at time zone 'Asia/Kolkata')::date and s.expiry_date > p.meal_date
      and (jsonb_path_exists(plan.meal_timings, '$[*] ? (@.meal_type == $slot)', jsonb_build_object('slot',lower(p.meal_type)))
        or jsonb_path_exists(fit.meal_schedule, '$[*] ? (@.meal_type == $slot)', jsonb_build_object('slot',lower(p.meal_type)))))
    then raise exception 'Eligible membership required'; end if;
  insert into public.poll_votes(poll_id,option_id,student_id) values (p_poll,p_option,auth.uid());
end $$;
revoke all on function public.campus_cast_vote(uuid,uuid) from public;
grant execute on function public.campus_cast_vote(uuid,uuid) to authenticated;

alter table public.meal_redemptions add column code_expires_at timestamptz;
create function public.campus_verify_redemption(p_mess uuid,p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.meal_redemptions%rowtype;
begin
  if not public.campus_owns(p_mess) then raise exception 'Outlet authorization required'; end if;
  select * into r from public.meal_redemptions where mess_id=p_mess and redemption_code=p_code for update;
  if not found or r.redeemed_at is not null or r.code_expires_at is null or r.code_expires_at<=now()
    or r.meal_date<>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Invalid or expired code'; end if;
  update public.subscriptions set meals_redeemed=meals_redeemed+1 where id=r.subscription_id and mess_id=p_mess
    and student_id=r.student_id and status='active' and meals_redeemed<meals_included
    and start_date<=r.meal_date and expiry_date>r.meal_date;
  if not found then raise exception 'No active entitlement'; end if;
  update public.meal_redemptions set redeemed_at=now(),redeemed_by=auth.uid() where id=r.id;
end $$;
revoke all on function public.campus_verify_redemption(uuid,text) from public;
grant execute on function public.campus_verify_redemption(uuid,text) to authenticated;

create view public.campus_outlet_daily_expenses with (security_invoker=true) as
  select mess_id,expense_date,sum(amount_paise) as expense_paise
  from public.campus_outlet_expenses group by mess_id,expense_date;

commit;
