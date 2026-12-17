begin;

-- A deleted event must not remove an organizer's entitlement to create their next event.
create table camp_private.event_creators (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table camp_private.event_creators enable row level security;
revoke all on table camp_private.event_creators from public, anon, authenticated;

create function camp_private.keep_event_creation_rights()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into camp_private.event_creators(user_id)
    select user_id from public.camp_members
    where camp_id = old.id and role = 'organizer'
    order by user_id for share
    on conflict (user_id) do nothing;
  return old;
end;
$$;

create trigger keep_event_creation_rights
before delete on public.camps
for each row execute function camp_private.keep_event_creation_rights();

create function public.can_create_camp()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from camp_private.event_creators where user_id = auth.uid())
    or exists (select 1 from public.camp_members where user_id = auth.uid() and role = 'organizer');
$$;

revoke all on function public.can_create_camp() from public, anon, authenticated;
grant execute on function public.can_create_camp() to authenticated;

alter policy "camps_insert" on public.camps with check (
  created_by = auth.uid() and public.can_create_camp()
);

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
    if not public.can_create_camp() then
      raise exception 'Renginį gali kurti organizatorius.';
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

commit;
