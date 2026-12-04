-- StovyklaLAA: pirminė schema
-- Viena stovykla, iki ~50 narių. Vaidmenys: participant | organizer.
-- Failas idempotentiškas: gali būti paleidžiamas pakartotinai.

-- ---------- Išvalome senus objektus (jei buvo) ----------
drop table if exists public.messages cascade;
drop table if exists public.push_tokens cascade;
drop table if exists public.invites cascade;
drop table if exists public.participation cascade;
drop table if exists public.activities cascade;
drop table if exists public.camp_members cascade;
drop table if exists public.camps cascade;
drop table if exists public.profiles cascade;
drop function if exists public.join_camp(text);
drop function if exists public.is_organizer(uuid);
drop function if exists public.is_member(uuid);
drop function if exists public.handle_new_user();

create extension if not exists "pgcrypto";

-- ---------- Lentelės ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.camps (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  starts_on date not null,
  ends_on date not null,
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint camps_dates_valid check (ends_on >= starts_on)
);

create table public.camp_members (
  camp_id uuid not null references public.camps (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'participant'
    check (role in ('participant', 'organizer')),
  joined_at timestamptz not null default now(),
  primary key (camp_id, user_id)
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  title text not null,
  location text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  description text,
  image_url text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create index activities_camp_starts_idx on public.activities (camp_id, starts_at);

create table public.participation (
  activity_id uuid not null references public.activities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'going' check (status in ('going', 'not_going')),
  people_count integer not null default 1 check (people_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (activity_id, user_id)
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  email text,
  role text not null default 'participant' check (role in ('participant', 'organizer')),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  expires_at timestamptz,
  used_by uuid references public.profiles (id),
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null,
  sent_at timestamptz not null default now(),
  read_at timestamptz
);

create index messages_camp_sent_idx on public.messages (camp_id, sent_at);

-- ---------- Funkcijos ir triggeris ----------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_member(camp uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.camp_members
    where camp_id = camp and user_id = auth.uid()
  );
$$;

create or replace function public.is_organizer(camp uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.camp_members
    where camp_id = camp
      and user_id = auth.uid()
      and role = 'organizer'
  );
$$;

create or replace function public.join_camp(p_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_camp_id uuid;
begin
  select id into v_camp_id from public.camps where invite_code = p_invite_code;
  if v_camp_id is null then
    raise exception 'Pakvietimo kodas nerastas';
  end if;

  insert into public.camp_members (camp_id, user_id, role)
  values (v_camp_id, auth.uid(), 'participant')
  on conflict (camp_id, user_id) do nothing;

  return v_camp_id;
end;
$$;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.camps enable row level security;
alter table public.camp_members enable row level security;
alter table public.activities enable row level security;
alter table public.participation enable row level security;
alter table public.invites enable row level security;
alter table public.push_tokens enable row level security;
alter table public.messages enable row level security;

-- profiles: autentifikuoti gali skaityti visus (maža bendruomenė), redaguoti tik savo
create policy "profiles_select" on public.profiles
  for select to authenticated using (true);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid());

-- camps: matyti savo stovyklas, kurti gali bet kuris autentifikuotas, redaguoti organizatoriai
create policy "camps_select_member" on public.camps
  for select to authenticated using (is_member(id));
create policy "camps_insert" on public.camps
  for insert to authenticated with check (created_by = auth.uid());
create policy "camps_update_organizer" on public.camps
  for update to authenticated using (is_organizer(id));

-- camp_members: skaityti nariams; save prisijungti; organizatorius gali keisti kitus
create policy "camp_members_select_member" on public.camp_members
  for select to authenticated using (is_member(camp_id));
create policy "camp_members_insert_own" on public.camp_members
  for insert to authenticated with check (user_id = auth.uid() and role = 'participant');
create policy "camp_members_manage_organizer" on public.camp_members
  for all to authenticated
  using (is_organizer(camp_id))
  with check (is_organizer(camp_id));

-- activities: skaityti nariams, rašyti organizatoriams
create policy "activities_select_member" on public.activities
  for select to authenticated using (is_member(camp_id));
create policy "activities_write_organizer" on public.activities
  for all to authenticated
  using (is_organizer(camp_id))
  with check (is_organizer(camp_id));

-- participation: skaityti nariams, savo įrašus redaguoti pats
create policy "participation_select_member" on public.participation
  for select to authenticated
  using (
    exists (
      select 1 from public.activities a
      where a.id = participation.activity_id
        and public.is_member(a.camp_id)
    )
  );
create policy "participation_write_own" on public.participation
  for all to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1 from public.activities a
      where a.id = participation.activity_id
        and public.is_member(a.camp_id)
    )
  )
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.activities a
      where a.id = participation.activity_id
        and public.is_member(a.camp_id)
    )
  );

-- invites: skaityti nariams, valdyti organizatoriams, panaudoti gali pats vartotojas
create policy "invites_select_member" on public.invites
  for select to authenticated using (is_member(camp_id));
create policy "invites_manage_organizer" on public.invites
  for all to authenticated
  using (is_organizer(camp_id))
  with check (is_organizer(camp_id));
create policy "invites_redeem_own" on public.invites
  for update to authenticated
  using (used_by is null)
  with check (used_by = auth.uid());

-- push_tokens: tik savo
create policy "push_tokens_own" on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- messages: skaityti/rašyti nariams, savo žinutes redaguoti (read_at)
create policy "messages_select_member" on public.messages
  for select to authenticated using (is_member(camp_id));
create policy "messages_insert_member" on public.messages
  for insert to authenticated with check (sender_id = auth.uid() and is_member(camp_id));
create policy "messages_update_own" on public.messages
  for update to authenticated using (sender_id = auth.uid());
