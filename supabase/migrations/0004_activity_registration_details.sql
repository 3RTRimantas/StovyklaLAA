begin;

-- Ages are kept outside the existing member-readable participation table.
create table public.activity_registration_details (
  activity_id uuid not null,
  user_id uuid not null,
  adult_count integer not null check (adult_count >= 0),
  child_ages integer[] not null check (
    coalesce(array_ndims(child_ages), 1) = 1
    and array_position(child_ages, null) is null
    and 0 <= all(child_ages)
    and 17 >= all(child_ages)
  ),
  primary key (activity_id, user_id),
  foreign key (activity_id, user_id) references public.participation(activity_id, user_id) on delete cascade
);

alter table public.activity_registration_details enable row level security;
revoke all on table public.activity_registration_details from public, anon, authenticated;

-- Older app versions can still change an RSVP. Clear the breakdown if it no longer applies.
create function public.clear_activity_registration_details()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.activity_registration_details
  where activity_id = new.activity_id and user_id = new.user_id;
  return new;
end;
$$;

create trigger clear_activity_registration_details
after update of people_count, status on public.participation
for each row when (old.people_count is distinct from new.people_count or new.status = 'not_going')
execute function public.clear_activity_registration_details();

create function public.get_my_activity_registration(p_activity_id uuid)
returns table(status text, people_count integer, adult_count integer, child_ages integer[])
language sql stable security definer set search_path = ''
as $$
  select p.status, p.people_count, d.adult_count, d.child_ages
  from public.participation p
  join public.activities a on a.id = p.activity_id
  left join public.activity_registration_details d
    on d.activity_id = p.activity_id and d.user_id = p.user_id
  where p.activity_id = p_activity_id and p.user_id = auth.uid() and public.is_member(a.camp_id);
$$;

create function public.save_my_activity_registration(
  p_activity_id uuid, p_status text, p_adult_count integer, p_child_ages integer[]
)
returns table(status text, people_count integer, adult_count integer, child_ages integer[])
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_total bigint;
begin
  if v_user_id is null or not exists (
    select 1 from public.activities a where a.id = p_activity_id and public.is_member(a.camp_id)
  ) then
    raise exception 'Ši veikla jums neprieinama.';
  end if;

  if p_status = 'not_going' then
    insert into public.participation(activity_id, user_id, status, people_count)
      values (p_activity_id, v_user_id, 'not_going', 0)
      on conflict (activity_id, user_id) do update
      set status = excluded.status, people_count = excluded.people_count, updated_at = now();
  elsif p_status = 'going' then
    if p_adult_count is null or p_adult_count < 0 or p_child_ages is null
      or coalesce(array_ndims(p_child_ages), 1) <> 1 then
      raise exception 'Patikrinkite suaugusiųjų ir vaikų skaičius.';
    end if;
    if array_position(p_child_ages, null) is not null
      or not (0 <= all(p_child_ages) and 17 >= all(p_child_ages)) then
      raise exception 'Nurodykite kiekvieno vaiko amžių nuo 0 iki 17 metų.';
    end if;
    v_total := p_adult_count::bigint + cardinality(p_child_ages);
    if v_total < 1 or v_total > 2147483647 then
      raise exception 'Nurodykite, kiek dalyvių registruojate.';
    end if;

    insert into public.participation(activity_id, user_id, status, people_count)
      values (p_activity_id, v_user_id, 'going', v_total::integer)
      on conflict (activity_id, user_id) do update
      set status = excluded.status, people_count = excluded.people_count, updated_at = now();

    insert into public.activity_registration_details(activity_id, user_id, adult_count, child_ages)
      values (p_activity_id, v_user_id, p_adult_count, p_child_ages)
      on conflict (activity_id, user_id) do update
      set adult_count = excluded.adult_count, child_ages = excluded.child_ages;
  else
    raise exception 'Nepavyko atpažinti dalyvavimo pasirinkimo.';
  end if;

  return query select * from public.get_my_activity_registration(p_activity_id);
end;
$$;

create function public.get_activity_attendance_summary(p_activity_id uuid)
returns table(
  registration_count bigint, total_people bigint, adult_count bigint, child_count bigint,
  children_0_6 bigint, children_7_12 bigint, children_13_17 bigint, unspecified_people bigint
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.activities a where a.id = p_activity_id and public.is_organizer(a.camp_id)
  ) then
    raise exception 'Suvestinę gali matyti šios stovyklos organizatoriai.';
  end if;

  return query
    select count(*), coalesce(sum(p.people_count), 0), coalesce(sum(d.adult_count), 0),
      coalesce(sum(cardinality(d.child_ages)), 0),
      coalesce(sum(ages.age_0_6), 0)::bigint, coalesce(sum(ages.age_7_12), 0)::bigint,
      coalesce(sum(ages.age_13_17), 0)::bigint,
      coalesce(sum(p.people_count) filter (where d.user_id is null), 0)
    from public.participation p
    left join public.activity_registration_details d
      on d.activity_id = p.activity_id and d.user_id = p.user_id
    cross join lateral (
      select count(*) filter (where age between 0 and 6) as age_0_6,
        count(*) filter (where age between 7 and 12) as age_7_12,
        count(*) filter (where age between 13 and 17) as age_13_17
      from unnest(d.child_ages) as child(age)
    ) ages
    where p.activity_id = p_activity_id and p.status = 'going';
end;
$$;

create function public.list_activity_registrations(p_activity_id uuid)
returns table(user_id uuid, email text, people_count integer, adult_count integer, child_count integer)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.activities a where a.id = p_activity_id and public.is_organizer(a.camp_id)
  ) then
    raise exception 'Registracijas gali matyti šios stovyklos organizatoriai.';
  end if;

  return query
    select p.user_id, u.email::text, p.people_count, d.adult_count, cardinality(d.child_ages)
    from public.participation p
    join auth.users u on u.id = p.user_id
    left join public.activity_registration_details d
      on d.activity_id = p.activity_id and d.user_id = p.user_id
    where p.activity_id = p_activity_id and p.status = 'going'
    order by lower(u.email) nulls last, p.user_id;
end;
$$;

revoke execute on function public.clear_activity_registration_details()
  from public, anon, authenticated;
revoke execute on function public.get_my_activity_registration(uuid),
  public.save_my_activity_registration(uuid, text, integer, integer[]),
  public.get_activity_attendance_summary(uuid), public.list_activity_registrations(uuid)
  from public, anon;
grant execute on function public.get_my_activity_registration(uuid),
  public.save_my_activity_registration(uuid, text, integer, integer[]),
  public.get_activity_attendance_summary(uuid), public.list_activity_registrations(uuid)
  to authenticated;

commit;
