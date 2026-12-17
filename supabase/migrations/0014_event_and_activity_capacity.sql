begin;

alter table public.camps
  add column participant_limit integer check (participant_limit > 0),
  add column requires_event_registration boolean not null default false;
alter table public.activities add column participant_limit integer check (participant_limit > 0);

create table camp_private.event_registrations (
  camp_id uuid not null,
  user_id uuid not null,
  status text not null check (status in ('going', 'not_going')),
  adult_count integer not null check (adult_count >= 0),
  child_ages integer[] not null,
  primary key (camp_id, user_id),
  foreign key (camp_id, user_id) references public.camp_members(camp_id, user_id) on delete cascade
);
alter table camp_private.event_registrations enable row level security;
revoke all on table camp_private.event_registrations from public, anon, authenticated;

alter table public.activity_registration_details
  add column adult_positions integer[],
  add column child_positions integer[];

-- A common event lock serializes changes to its limits, registrations and membership.
-- Table writes from the clients must go through the checked RPCs.
revoke insert, update, delete on public.camps, public.activities, public.participation
  from public, anon, authenticated;

create function camp_private.activity_people(p_activity_id uuid, p_except_user uuid)
returns bigint language sql stable set search_path = ''
as $$
  select coalesce(sum(p.people_count), 0)
    from public.participation p
    join public.activities a on a.id = p.activity_id
    join public.camp_members m on m.camp_id = a.camp_id and m.user_id = p.user_id
    where p.activity_id = p_activity_id and p.status = 'going'
      and p.user_id is distinct from p_except_user;
$$;

create function camp_private.event_people(p_camp_id uuid, p_except_user uuid)
returns bigint language sql stable set search_path = ''
as $$
  select coalesce(sum(r.adult_count::bigint + cardinality(r.child_ages)), 0)::bigint
  from camp_private.event_registrations r
  where r.camp_id = p_camp_id and r.status = 'going' and r.user_id is distinct from p_except_user;
$$;

create function public.save_camp_with_capacity(
  p_camp_id uuid, p_create boolean, p_name text, p_starts_on date, p_ends_on date, p_participant_limit integer
)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  perform public.save_camp(p_camp_id, p_create, p_name, p_starts_on, p_ends_on);
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  if p_participant_limit <= 0 then raise exception 'Vietų limitas turi būti didesnis už nulį.'; end if;
  if p_participant_limit < camp_private.event_people(p_camp_id, null) then
    raise exception 'Renginio limitas negali būti mažesnis už jau užregistruotų žmonių skaičių.';
  end if;
  update public.camps set participant_limit = p_participant_limit,
    requires_event_registration = true where id = p_camp_id;
  return p_camp_id;
end;
$$;

create function public.save_camp_activity_with_capacity(
  p_camp_id uuid, p_activity_id uuid, p_title text, p_location text, p_description text,
  p_starts_local timestamp, p_ends_local timestamp, p_image_url text, p_participant_limit integer
)
returns uuid language plpgsql security definer set search_path = ''
as $$
begin
  perform public.save_camp_activity(p_camp_id, p_activity_id, p_title, p_location, p_description,
    p_starts_local, p_ends_local, p_image_url);
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  if p_participant_limit <= 0 then raise exception 'Vietų limitas turi būti didesnis už nulį.'; end if;
  if p_participant_limit < camp_private.activity_people(p_activity_id, null) then
    raise exception 'Veiklos limitas negali būti mažesnis už jau užregistruotų žmonių skaičių.';
  end if;
  update public.activities set participant_limit = p_participant_limit where id = p_activity_id;
  update public.camps set requires_event_registration = true where id = p_camp_id and not requires_event_registration;
  return p_activity_id;
end;
$$;

-- The available places include this member's current reservation, so a full
-- event or activity can still be edited or released by the person who booked it.
create function public.get_my_event_registration(p_camp_id uuid)
returns table(status text, adult_count integer, child_ages integer[], available_places bigint, booked_activities bigint)
language sql stable security definer set search_path = ''
as $$
  select r.status, r.adult_count, r.child_ages,
    case when c.participant_limit is not null then
      greatest(0, c.participant_limit - camp_private.event_people(c.id, auth.uid())) end,
    (select count(*) from public.participation p join public.activities a on a.id = p.activity_id
      where a.camp_id = c.id and p.user_id = auth.uid() and p.status = 'going')
  from public.camps c left join camp_private.event_registrations r
    on r.camp_id = c.id and r.user_id = auth.uid()
  where c.id = p_camp_id and public.is_member(c.id);
$$;

create function public.save_my_event_registration(
  p_camp_id uuid, p_status text, p_adult_count integer, p_child_ages integer[]
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer;
  v_people bigint;
begin
  if not public.is_member(p_camp_id) then raise exception 'Šis renginys jums neprieinamas.'; end if;
  select c.participant_limit into v_limit from public.camps c where c.id = p_camp_id for no key update;
  if not public.is_member(p_camp_id) then raise exception 'Šis renginys jums neprieinamas.'; end if;

  if p_status = 'going' then
    if p_adult_count is null or p_adult_count < 0 or p_child_ages is null
      or coalesce(array_ndims(p_child_ages), 1) <> 1
      or coalesce(array_lower(p_child_ages, 1), 1) <> 1 then
      raise exception 'Patikrinkite suaugusiųjų ir vaikų skaičius.';
    end if;
    if array_position(p_child_ages, null) is not null
      or not (0 <= all(p_child_ages) and 17 >= all(p_child_ages)) then
      raise exception 'Nurodykite kiekvieno vaiko amžių nuo 0 iki 17 metų.';
    end if;
    v_people := p_adult_count::bigint + cardinality(p_child_ages);
    if v_people not between 1 and 2147483647 then raise exception 'Nurodykite, kiek dalyvių registruojate.'; end if;
    if v_limit is not null and v_people + camp_private.event_people(p_camp_id, v_user_id) > v_limit then
      raise exception 'Renginyje tiek laisvų vietų nebėra.';
    end if;
    if exists (
      select 1 from public.participation p join public.activities a on a.id = p.activity_id
      left join public.activity_registration_details d on d.activity_id = p.activity_id and d.user_id = p.user_id
      where a.camp_id = p_camp_id and p.user_id = v_user_id and p.status = 'going'
        and (p.people_count > v_people
          or exists (select 1 from unnest(d.adult_positions) pos where pos > p_adult_count)
          or exists (select 1 from unnest(d.child_positions) pos where pos > cardinality(p_child_ages))
          or (d.adult_positions is null and (d.adult_count > p_adult_count or exists (
            select age from unnest(d.child_ages) age except all select age from unnest(p_child_ages) age))))
    ) then
      raise exception 'Pirmiausia pakeiskite arba atšaukite veiklų registracijas, kurioms šių dalyvių nepakanka.';
    end if;
  elsif p_status = 'not_going' then
    p_adult_count := 0;
    p_child_ages := '{}';
    update public.participation p set status = 'not_going', people_count = 0, updated_at = now()
      from public.activities a where a.id = p.activity_id and a.camp_id = p_camp_id
        and p.user_id = v_user_id and p.status = 'going';
  else
    raise exception 'Nepavyko atpažinti dalyvavimo pasirinkimo.';
  end if;

  insert into camp_private.event_registrations(camp_id, user_id, status, adult_count, child_ages)
    values (p_camp_id, v_user_id, p_status, p_adult_count, p_child_ages)
    on conflict (camp_id, user_id) do update set
      status = excluded.status, adult_count = excluded.adult_count, child_ages = excluded.child_ages;

  if p_status = 'going' then
    update public.activity_registration_details d
      set child_ages = array(select p_child_ages[pos] from unnest(d.child_positions) as selected(pos) order by pos)
      from public.activities a where a.id = d.activity_id and a.camp_id = p_camp_id
        and d.user_id = v_user_id and d.child_positions is not null;
  end if;
end;
$$;

create function public.get_my_activity_booking(p_activity_id uuid)
returns table(status text, people_count integer, adult_count integer, child_ages integer[],
  adult_positions integer[], child_positions integer[], available_places bigint)
language sql stable security definer set search_path = ''
as $$
  select p.status, p.people_count, d.adult_count, d.child_ages, d.adult_positions, d.child_positions,
    case when a.participant_limit is not null then
      greatest(0, a.participant_limit - camp_private.activity_people(a.id, auth.uid())) end
  from public.activities a
  left join public.participation p on p.activity_id = a.id and p.user_id = auth.uid()
  left join public.activity_registration_details d on d.activity_id = p.activity_id and d.user_id = p.user_id
  where a.id = p_activity_id and public.is_member(a.camp_id);
$$;

create function camp_private.save_activity_booking(
  p_activity_id uuid, p_status text, p_adult_count integer, p_child_ages integer[],
  p_adult_positions integer[], p_child_positions integer[]
)
returns void language plpgsql set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_camp_id uuid;
  v_required boolean;
  v_limit integer;
  v_total bigint := 0;
  v_party record;
begin
  select c.id, c.requires_event_registration into v_camp_id, v_required
    from public.camps c join public.activities a on a.camp_id = c.id
    where a.id = p_activity_id and public.is_member(c.id) for no key update of c;
  if not public.is_member(v_camp_id) then raise exception 'Ši veikla jums neprieinama.'; end if;
  select participant_limit into v_limit from public.activities where id = p_activity_id;
  if not found then raise exception 'Ši veikla jums neprieinama.'; end if;

  if p_status = 'going' then
    select r.status, r.adult_count, r.child_ages into v_party
      from camp_private.event_registrations r where r.camp_id = v_camp_id and r.user_id = v_user_id;
    if p_adult_positions is not null and p_child_positions is not null then
      if v_party.status is distinct from 'going' then
        raise exception 'Pirmiausia užregistruokite dalyvius į renginį.';
      end if;
      if coalesce(array_ndims(p_adult_positions), 1) <> 1 or coalesce(array_ndims(p_child_positions), 1) <> 1 then
        raise exception 'Pasirinkite dalyvius iš savo renginio registracijos.';
      end if;
      if cardinality(p_adult_positions) <> (select count(distinct pos) from unnest(p_adult_positions) pos
          where pos between 1 and v_party.adult_count)
        or cardinality(p_child_positions) <> (select count(distinct pos) from unnest(p_child_positions) pos
          where pos between 1 and cardinality(v_party.child_ages)) then
        raise exception 'Pasirinkite dalyvius iš savo renginio registracijos.';
      end if;
      p_adult_count := cardinality(p_adult_positions);
      p_child_ages := array(select v_party.child_ages[pos] from unnest(p_child_positions) pos order by pos);
    elsif v_required or v_party.status is not null then
      raise exception 'Norėdami pasirinkti dalyvius, atverkite veiklą naujausioje programėlėje arba žiniatinklyje.';
    end if;

    if p_adult_count is null or p_adult_count < 0 or p_child_ages is null
      or coalesce(array_ndims(p_child_ages), 1) <> 1 then
      raise exception 'Patikrinkite suaugusiųjų ir vaikų skaičius.';
    end if;
    if array_position(p_child_ages, null) is not null or not (0 <= all(p_child_ages) and 17 >= all(p_child_ages)) then
      raise exception 'Nurodykite kiekvieno vaiko amžių nuo 0 iki 17 metų.';
    end if;
    v_total := p_adult_count::bigint + cardinality(p_child_ages);
    if v_total not between 1 and 2147483647 then raise exception 'Pasirinkite bent vieną dalyvį.'; end if;
    if v_limit is not null and v_total + camp_private.activity_people(p_activity_id, v_user_id) > v_limit then
      raise exception 'Veikloje tiek laisvų vietų nebėra.';
    end if;
  elsif p_status is distinct from 'not_going' then
    raise exception 'Nepavyko atpažinti dalyvavimo pasirinkimo.';
  end if;

  insert into public.participation(activity_id, user_id, status, people_count)
    values (p_activity_id, v_user_id, p_status, v_total::integer)
    on conflict (activity_id, user_id) do update
    set status = excluded.status, people_count = excluded.people_count, updated_at = now();

  if p_status = 'going' then
    insert into public.activity_registration_details(activity_id, user_id, adult_count, child_ages, adult_positions, child_positions)
      values (p_activity_id, v_user_id, p_adult_count, p_child_ages, p_adult_positions, p_child_positions)
      on conflict (activity_id, user_id) do update set adult_count = excluded.adult_count, child_ages = excluded.child_ages,
        adult_positions = excluded.adult_positions, child_positions = excluded.child_positions;
  end if;
end;
$$;

-- Keep old clients working on legacy events and preserve their existing bookings.
create or replace function public.save_my_activity_registration(
  p_activity_id uuid, p_status text, p_adult_count integer, p_child_ages integer[]
)
returns table(status text, people_count integer, adult_count integer, child_ages integer[])
language plpgsql security definer set search_path = ''
as $$
begin
  perform camp_private.save_activity_booking(p_activity_id, p_status, p_adult_count, p_child_ages, null, null);
  return query select * from public.get_my_activity_registration(p_activity_id);
end;
$$;

create function public.save_my_activity_selection(
  p_activity_id uuid, p_status text, p_adult_positions integer[], p_child_positions integer[]
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform camp_private.save_activity_booking(p_activity_id, p_status, null, null,
    coalesce(p_adult_positions, '{}'), coalesce(p_child_positions, '{}'));
end;
$$;

-- A member can join again by invitation, but their old activity places may
-- already have been booked by other attendees.
create function camp_private.clear_previous_activity_bookings()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  update public.participation p set status = 'not_going', people_count = 0, updated_at = now()
    from public.activities a where a.id = p.activity_id and a.camp_id = new.camp_id
      and p.user_id = new.user_id and p.status = 'going';
  return new;
end;
$$;
create trigger clear_previous_activity_bookings after insert on public.camp_members
  for each row execute function camp_private.clear_previous_activity_bookings();

create function public.get_event_attendance_summary(p_camp_id uuid)
returns table(registration_count bigint, total_people bigint, adult_count bigint, child_count bigint,
  children_0_6 bigint, children_7_12 bigint, children_13_17 bigint, unspecified_people bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Suvestinę gali matyti šio renginio organizatoriai.'; end if;
  return query
    select count(*), coalesce(sum(r.adult_count::bigint + cardinality(r.child_ages)), 0)::bigint,
      coalesce(sum(r.adult_count), 0), coalesce(sum(cardinality(r.child_ages)), 0),
      coalesce(sum(ages.age_0_6), 0)::bigint, coalesce(sum(ages.age_7_12), 0)::bigint,
      coalesce(sum(ages.age_13_17), 0)::bigint, 0::bigint
    from camp_private.event_registrations r
    cross join lateral (
      select count(*) filter (where age between 0 and 6) as age_0_6,
        count(*) filter (where age between 7 and 12) as age_7_12,
        count(*) filter (where age between 13 and 17) as age_13_17
      from unnest(r.child_ages) as child(age)
    ) ages
    where r.camp_id = p_camp_id and r.status = 'going';
end;
$$;

create function public.list_event_registrations(p_camp_id uuid)
returns table(user_id uuid, email text, people_count integer, adult_count integer, child_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Registracijas gali matyti šio renginio organizatoriai.'; end if;
  return query
    select r.user_id, u.email::text, r.adult_count + cardinality(r.child_ages), r.adult_count, cardinality(r.child_ages)
    from camp_private.event_registrations r join auth.users u on u.id = r.user_id
    where r.camp_id = p_camp_id and r.status = 'going'
    order by lower(u.email) nulls last, r.user_id;
end;
$$;

create function public.list_event_activity_attendance(p_camp_id uuid)
returns table(id uuid, title text, starts_at timestamptz, ends_at timestamptz, participant_limit integer, total_people bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Suvestinę gali matyti šio renginio organizatoriai.'; end if;
  return query
    select a.id, a.title, a.starts_at, a.ends_at, a.participant_limit, camp_private.activity_people(a.id, null)
    from public.activities a where a.camp_id = p_camp_id order by a.starts_at, a.id;
end;
$$;

revoke execute on function public.save_camp_with_capacity(uuid, boolean, text, date, date, integer),
  public.save_camp_activity_with_capacity(uuid, uuid, text, text, text, timestamp, timestamp, text, integer),
  public.get_my_event_registration(uuid), public.save_my_event_registration(uuid, text, integer, integer[]),
  public.get_my_activity_booking(uuid), public.save_my_activity_selection(uuid, text, integer[], integer[]),
  public.get_event_attendance_summary(uuid), public.list_event_registrations(uuid),
  public.list_event_activity_attendance(uuid) from public, anon, authenticated;
grant execute on function public.save_camp_with_capacity(uuid, boolean, text, date, date, integer),
  public.save_camp_activity_with_capacity(uuid, uuid, text, text, text, timestamp, timestamp, text, integer),
  public.get_my_event_registration(uuid), public.save_my_event_registration(uuid, text, integer, integer[]),
  public.get_my_activity_booking(uuid), public.save_my_activity_selection(uuid, text, integer[], integer[]),
  public.get_event_attendance_summary(uuid), public.list_event_registrations(uuid),
  public.list_event_activity_attendance(uuid) to authenticated;

commit;
