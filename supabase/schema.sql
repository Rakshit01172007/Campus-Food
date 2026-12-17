-- Swiggy Campus: relational schema for the production adapter.
-- The UI currently runs against a persistent-in-session demo adapter when
-- Supabase variables are not configured. Run this in a Supabase project before
-- switching the data layer to live mode.

create extension if not exists "pgcrypto";

create type public.app_role as enum ('student', 'mess_owner', 'admin');
create type public.verification_status as enum ('not_submitted', 'pending', 'verified', 'rejected');
create type public.subscription_status as enum ('pending', 'active', 'paused', 'expired', 'cancelled');
create type public.poll_status as enum ('draft', 'open', 'closed', 'awaiting_confirmation', 'confirmed', 'cancelled');
create type public.fulfilment_mode as enum ('dine_in', 'pickup', 'delivery');
create type public.order_status as enum ('placed', 'accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'student',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.student_profiles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  college text not null,
  course text,
  current_year text,
  campus_name text,
  student_id text,
  college_email text,
  city text,
  preferred_food_type text,
  verification_status public.verification_status not null default 'not_submitted',
  fitness_goal text,
  food_exclusions text[],
  preferred_meal_times text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.mess_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  name text not null,
  description text,
  cuisine_tags text[] default '{}',
  cover_image_url text,
  logo_url text,
  rating numeric(2,1) default 0,
  is_approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.mess_locations (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  address text not null,
  campus_name text,
  city text,
  latitude numeric,
  longitude numeric,
  service_radius_km numeric(4,1),
  dine_in_available boolean not null default false,
  delivery_available boolean not null default false,
  pickup_available boolean not null default true,
  meal_timings jsonb not null default '{}'::jsonb
);

create table public.mess_verification (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid unique not null references public.mess_profiles(id) on delete cascade,
  status public.verification_status not null default 'pending',
  reviewed_by uuid references public.profiles(id),
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.mess_plans (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  name text not null,
  plan_type text not null,
  monthly_price integer not null check (monthly_price >= 0),
  validity_days integer not null default 30 check (validity_days > 0),
  meals_per_day integer not null check (meals_per_day > 0),
  service_days integer not null check (service_days > 0),
  meal_timings jsonb not null default '[]'::jsonb,
  eligible_modes public.fulfilment_mode[] not null default '{dine_in}',
  delivery_fee integer not null default 0,
  capacity integer,
  pause_rules text,
  terms text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.fitmeal_plans (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  name text not null,
  monthly_price integer not null check (monthly_price >= 0),
  meals_per_day integer not null,
  available_days text[],
  meal_schedule jsonb not null default '[]'::jsonb,
  protein_target_g integer,
  delivery_fee integer not null default 0,
  capacity integer,
  nutrition_confirmed boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.plan_meal_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references public.mess_plans(id) on delete cascade,
  fitmeal_plan_id uuid references public.fitmeal_plans(id) on delete cascade,
  name text not null,
  description text,
  image_url text,
  meal_type text not null,
  ingredients text[],
  protein_g numeric,
  calories numeric,
  carbohydrates_g numeric,
  fat_g numeric,
  nutrition_confirmed boolean not null default false,
  check ((plan_id is not null) <> (fitmeal_plan_id is not null))
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  mess_plan_id uuid references public.mess_plans(id),
  fitmeal_plan_id uuid references public.fitmeal_plans(id),
  status public.subscription_status not null default 'pending',
  start_date date not null,
  expiry_date date not null,
  renewal_date date,
  meals_included integer not null check (meals_included >= 0),
  meals_redeemed integer not null default 0 check (meals_redeemed >= 0),
  service_mode public.fulfilment_mode not null,
  delivery_address text,
  created_at timestamptz not null default now(),
  check ((mess_plan_id is not null) <> (fitmeal_plan_id is not null))
);

create table public.subscription_preferences (
  subscription_id uuid primary key references public.subscriptions(id) on delete cascade,
  meal_timings text[],
  food_exclusions text[],
  pause_days date[],
  notes text
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  name text not null,
  description text,
  meal_type text not null check (meal_type in ('breakfast','lunch','dinner')),
  available_meals text[] not null default array['breakfast','lunch','dinner'],
  image_url text,
  price integer,
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  check (cardinality(available_meals) > 0 and available_meals <@ array['breakfast','lunch','dinner']::text[])
);

create table public.daily_menus (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  menu_date date not null,
  meal_type text not null check (meal_type in ('breakfast','lunch','dinner')),
  menu_item_ids uuid[] not null default '{}',
  published boolean not null default false,
  unique (mess_id, menu_date, meal_type)
);

create table public.weekly_menus (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  week_start date not null,
  menu jsonb not null default '{}'::jsonb,
  published boolean not null default false,
  unique (mess_id, week_start)
);

create table public.menu_polls (
  id uuid primary key default gen_random_uuid(),
  mess_id uuid not null references public.mess_profiles(id) on delete cascade,
  question text not null,
  meal_date date not null,
  meal_type text not null check (meal_type in ('breakfast','lunch','dinner')),
  closes_at timestamptz not null,
  status public.poll_status not null default 'draft',
  winner_option_id uuid,
  cancellation_reason text,
  confirmed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.menu_polls(id) on delete cascade,
  label text not null,
  image_url text,
  sort_order integer not null default 0
);

alter table public.menu_polls add constraint menu_polls_winner_fk foreign key (winner_option_id) references public.poll_options(id);

create table public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.menu_polls(id) on delete cascade,
  option_id uuid not null references public.poll_options(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (poll_id, student_id)
);

create table public.confirmed_menus (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.menu_polls(id),
  option_id uuid not null references public.poll_options(id),
  mess_id uuid not null references public.mess_profiles(id),
  meal_date date not null,
  meal_type text not null,
  confirmed_by uuid not null references public.profiles(id),
  confirmed_at timestamptz not null default now()
);

create table public.meal_redemptions (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id),
  student_id uuid not null references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  redemption_code text unique not null,
  meal_date date not null,
  meal_type text not null,
  mode public.fulfilment_mode not null,
  redeemed_at timestamptz,
  redeemed_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (subscription_id, meal_date, meal_type)
);

create table public.meal_orders (
  id uuid primary key default gen_random_uuid(),
  redemption_id uuid unique references public.meal_redemptions(id),
  student_id uuid not null references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  status public.order_status not null default 'placed',
  delivery_address text,
  placed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id),
  mess_id uuid not null references public.mess_profiles(id),
  subscription_id uuid references public.subscriptions(id),
  rating integer not null check (rating between 1 and 5),
  body text,
  created_at timestamptz not null default now()
);

create index subscriptions_student_idx on public.subscriptions(student_id, status);
create index subscriptions_mess_idx on public.subscriptions(mess_id, status);
create index menu_items_mess_idx on public.menu_items(mess_id, meal_type);
create index poll_votes_poll_idx on public.poll_votes(poll_id, option_id);
create index redemptions_code_idx on public.meal_redemptions(redemption_code);

alter table public.profiles enable row level security;
alter table public.student_profiles enable row level security;
alter table public.mess_profiles enable row level security;
alter table public.mess_plans enable row level security;
alter table public.fitmeal_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.poll_votes enable row level security;
alter table public.meal_redemptions enable row level security;

create policy "profiles are readable by owner" on public.profiles for select using (auth.uid() = id);
create policy "profiles are editable by owner" on public.profiles for update using (auth.uid() = id);
create policy "students read own profile" on public.student_profiles for select using (auth.uid() = profile_id);
create policy "students edit own profile" on public.student_profiles for all using (auth.uid() = profile_id) with check (auth.uid() = profile_id);
create policy "approved messes are public" on public.mess_profiles for select using (is_approved = true or auth.uid() = owner_id);
create policy "owners manage own mess" on public.mess_profiles for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "active plans are public" on public.mess_plans for select using (is_active = true);
create policy "owners manage plans" on public.mess_plans for all using (exists (select 1 from public.mess_profiles m where m.id = mess_id and m.owner_id = auth.uid()));
create policy "active fit plans are public" on public.fitmeal_plans for select using (is_active = true);
create policy "owners manage fit plans" on public.fitmeal_plans for all using (exists (select 1 from public.mess_profiles m where m.id = mess_id and m.owner_id = auth.uid()));
create policy "students read own subscriptions" on public.subscriptions for select using (auth.uid() = student_id);
create policy "students create own subscriptions" on public.subscriptions for insert with check (auth.uid() = student_id);
create policy "students vote once" on public.poll_votes for insert with check (auth.uid() = student_id and exists (select 1 from public.subscriptions s where s.student_id = auth.uid() and s.mess_id = (select mess_id from public.menu_polls where id = poll_id) and s.status = 'active'));
create policy "students read own votes" on public.poll_votes for select using (auth.uid() = student_id);
create policy "students read own redemptions" on public.meal_redemptions for select using (auth.uid() = student_id);

-- Create a profile row whenever Supabase Auth creates a user. Role remains
-- student by default; an admin/owner promotion is an explicit server action.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'Campus student'));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
