begin;

-- Membership changes go through the invitation functions.
drop policy if exists "camp_members_insert_own" on public.camp_members;
drop policy if exists "invites_redeem_own" on public.invites;

create or replace function public.join_camp(p_invite_code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_camp_id uuid;
begin
  if v_user_id is null then raise exception 'Pirmiausia prisijunkite.'; end if;
  select id into v_camp_id from public.camps where invite_code = btrim(p_invite_code);
  if v_camp_id is null then
    select id into v_camp_id from public.camps where invite_code = lower(btrim(p_invite_code));
  end if;
  if v_camp_id is null then raise exception 'Pakvietimo kodas nerastas'; end if;
  insert into public.camp_members(camp_id, user_id, role)
    values (v_camp_id, v_user_id, 'participant') on conflict (camp_id, user_id) do nothing;
  return v_camp_id;
end;
$$;

create or replace function public.save_camp(
  p_camp_id uuid, p_create boolean, p_name text, p_starts_on date, p_ends_on date
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if nullif(btrim(p_name), '') is null or p_starts_on is null or p_ends_on is null
    or p_ends_on < p_starts_on then
    raise exception 'Įveskite stovyklos pavadinimą ir teisingas datas.';
  end if;
  if p_create then
    if not exists (
      select 1 from public.camp_members where user_id = v_user_id and role = 'organizer'
    ) then
      raise exception 'Stovyklą gali kurti organizatorius.';
    end if;
    insert into public.camps(id, name, starts_on, ends_on, created_by)
      values (p_camp_id, btrim(p_name), p_starts_on, p_ends_on, v_user_id)
      on conflict (id) do nothing;
    if found then
      insert into public.camp_members(camp_id, user_id, role) values (p_camp_id, v_user_id, 'organizer');
      return p_camp_id;
    end if;
  end if;
  if not public.is_organizer(p_camp_id) then raise exception 'Ši stovykla jums nepriskirta.'; end if;
  perform 1 from public.camps where id = p_camp_id for update;
  if exists (
    select 1 from public.activities
    where camp_id = p_camp_id and (
      (starts_at at time zone 'Europe/Vilnius')::date not between p_starts_on and p_ends_on
      or (ends_at at time zone 'Europe/Vilnius') > (p_ends_on + 1)::timestamp
    )
  ) then
    raise exception 'Pirmiausia perkelkite veiklas, nepatenkančias į naujas stovyklos datas.';
  end if;
  update public.camps set name = btrim(p_name), starts_on = p_starts_on, ends_on = p_ends_on
    where id = p_camp_id;
  return p_camp_id;
end;
$$;

create or replace function public.save_camp_activity(
  p_camp_id uuid, p_activity_id uuid, p_title text, p_location text, p_description text,
  p_starts_local timestamp, p_ends_local timestamp, p_image_url text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_camp public.camps%rowtype;
  v_starts_at timestamptz := p_starts_local at time zone 'Europe/Vilnius';
  v_ends_at timestamptz := p_ends_local at time zone 'Europe/Vilnius';
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Ši stovykla jums nepriskirta.'; end if;
  select * into v_camp from public.camps where id = p_camp_id for update;
  if nullif(btrim(p_title), '') is null or p_starts_local is null
    or (p_ends_local is not null and v_ends_at <= v_starts_at) then
    raise exception 'Įveskite veiklos pavadinimą ir teisingą laiką.';
  end if;
  if (v_starts_at at time zone 'Europe/Vilnius') is distinct from p_starts_local
    or (v_ends_at at time zone 'Europe/Vilnius') is distinct from p_ends_local then
    raise exception 'Pasirinkto laiko tą dieną nėra. Patikrinkite laikrodžio persukimą.';
  end if;
  if p_starts_local::date not between v_camp.starts_on and v_camp.ends_on
    or p_ends_local > (v_camp.ends_on + 1)::timestamp then
    raise exception 'Veikla turi vykti stovyklos datų ribose.';
  end if;
  if p_image_url is not null and p_image_url not like ('storage:' || p_camp_id::text || '/%')
    and not exists (
      select 1 from public.activities
      where id = p_activity_id and camp_id = p_camp_id and image_url = p_image_url
    ) then
    raise exception 'Veiklos nuotrauka nepriklauso šiai stovyklai.';
  end if;
  insert into public.activities(id, camp_id, title, location, description, starts_at, ends_at, image_url, created_by)
    values (p_activity_id, p_camp_id, btrim(p_title), nullif(btrim(p_location), ''),
      nullif(btrim(p_description), ''), v_starts_at, v_ends_at, p_image_url, auth.uid())
    on conflict (id) do update set
      title = excluded.title, location = excluded.location, description = excluded.description,
      starts_at = excluded.starts_at, ends_at = excluded.ends_at, image_url = excluded.image_url
    where activities.camp_id = excluded.camp_id;
  if not found then raise exception 'Veikla nepriklauso šiai stovyklai.'; end if;
  return p_activity_id;
end;
$$;

create or replace function public.create_camp_invite(p_camp_id uuid, p_email text, p_role text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_token text;
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Ši stovykla jums nepriskirta.'; end if;
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_role is null or p_role not in ('participant', 'organizer') then
    raise exception 'Įveskite galiojantį el. pašto adresą.';
  end if;
  if p_role = 'organizer' and not exists (
    select 1 from public.camps where id = p_camp_id and created_by = auth.uid()
  ) then
    raise exception 'Kitus organizatorius gali kviesti stovyklos kūrėjas.';
  end if;
  insert into public.invites(camp_id, email, role, expires_at)
    values (p_camp_id, v_email, p_role, now() + interval '7 days') returning token into v_token;
  return v_token;
end;
$$;

create or replace function public.accept_camp_invite(p_token text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_invite public.invites%rowtype;
begin
  if v_user_id is null then raise exception 'Pirmiausia prisijunkite.'; end if;
  select * into v_invite from public.invites where token = lower(btrim(p_token)) for update;
  if not found then raise exception 'Pakvietimas nerastas.'; end if;
  if v_invite.used_by = v_user_id then return v_invite.camp_id; end if;
  if v_invite.used_by is not null or v_invite.expires_at <= now() then
    raise exception 'Pakvietimas nebegalioja. Paprašykite naujo.';
  end if;
  if not exists (
    select 1 from auth.users
    where id = v_user_id and email_confirmed_at is not null and lower(email) = v_invite.email
  ) then
    raise exception 'Prisijunkite su patvirtintu el. paštu, į kurį gautas pakvietimas.';
  end if;
  insert into public.camp_members(camp_id, user_id, role) values (v_invite.camp_id, v_user_id, v_invite.role)
    on conflict (camp_id, user_id) do update set role = 'organizer'
      where excluded.role = 'organizer' and camp_members.role = 'participant';
  update public.invites set used_by = v_user_id, used_at = now() where id = v_invite.id;
  return v_invite.camp_id;
end;
$$;

create or replace function public.list_camp_members(p_camp_id uuid)
returns table(user_id uuid, display_name text, role text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Ši stovykla jums nepriskirta.'; end if;
  return query
    select m.user_id, p.display_name, m.role from public.camp_members m
      join public.profiles p on p.id = m.user_id
    where m.camp_id = p_camp_id order by m.role, lower(p.display_name), m.user_id;
end;
$$;

revoke execute on function public.join_camp(text),
  public.save_camp(uuid, boolean, text, date, date),
  public.save_camp_activity(uuid, uuid, text, text, text, timestamp, timestamp, text),
  public.create_camp_invite(uuid, text, text), public.accept_camp_invite(text),
  public.list_camp_members(uuid) from public, anon;
grant execute on function public.join_camp(text),
  public.save_camp(uuid, boolean, text, date, date),
  public.save_camp_activity(uuid, uuid, text, text, text, timestamp, timestamp, text),
  public.create_camp_invite(uuid, text, text), public.accept_camp_invite(text),
  public.list_camp_members(uuid) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('activity-photos', 'activity-photos', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

create policy "activity_photos_read_member" on storage.objects for select to authenticated using (
  bucket_id = 'activity-photos' and exists (
    select 1 from public.camp_members m
    where m.user_id = auth.uid() and m.camp_id::text = (storage.foldername(objects.name))[1]
  )
);
create policy "activity_photos_upload_organizer" on storage.objects for insert to authenticated with check (
  bucket_id = 'activity-photos' and exists (
    select 1 from public.camp_members m
    where m.user_id = auth.uid() and m.role = 'organizer' and m.camp_id::text = (storage.foldername(objects.name))[1]
  )
);

commit;
