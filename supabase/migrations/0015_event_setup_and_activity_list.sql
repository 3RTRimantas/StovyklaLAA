begin;

create function public.create_camp_with_activities(
  p_camp_id uuid, p_name text, p_starts_on date, p_ends_on date,
  p_participant_limit integer, p_activities jsonb
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_owner uuid;
  v_activity record;
begin
  if auth.uid() is null or not public.can_create_camp() then
    raise exception 'Renginį gali kurti organizatorius.';
  end if;
  if p_camp_id is null then raise exception 'Nepavyko atpažinti renginio.'; end if;
  if jsonb_typeof(p_activities) is distinct from 'array' then
    raise exception 'Patikrinkite renginio veiklų sąrašą.';
  end if;

  -- The client keeps the same draft ID if a save needs to be retried.
  perform pg_advisory_xact_lock(hashtextextended('event-creation:' || p_camp_id::text, 0));
  select created_by into v_owner from public.camps where id = p_camp_id for no key update;
  if found then
    if v_owner is distinct from auth.uid() or not public.is_organizer(p_camp_id) then
      raise exception 'Šis renginys jums nepriskirtas.';
    end if;
    return p_camp_id;
  end if;

  perform public.save_camp_with_capacity(p_camp_id, true, p_name, p_starts_on, p_ends_on, p_participant_limit);
  if not exists (select 1 from public.camps where id = p_camp_id and created_by = auth.uid()) then
    raise exception 'Šis renginys jums nepriskirtas.';
  end if;

  for v_activity in
    select * from jsonb_to_recordset(p_activities) as a(
      id uuid, title text, location text, description text, starts_local timestamp, ends_local timestamp,
      participant_limit integer
    )
  loop
    if v_activity.id is null or exists (
      select 1 from public.activities where id = v_activity.id and camp_id = p_camp_id
    ) then
      raise exception 'Patikrinkite renginio veiklų sąrašą.';
    end if;
    if v_activity.ends_local is null then raise exception 'Įveskite veiklos pabaigos laiką.'; end if;
    perform public.save_camp_activity_with_capacity(p_camp_id, v_activity.id, v_activity.title,
      v_activity.location, v_activity.description, v_activity.starts_local, v_activity.ends_local,
      null, v_activity.participant_limit);
  end loop;
  return p_camp_id;
end;
$$;

create function public.list_my_event_activities(p_camp_id uuid)
returns table(
  id uuid, camp_id uuid, title text, location text, starts_at timestamptz, ends_at timestamptz,
  description text, image_url text, participant_limit integer, booked_people integer, available_places bigint
)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.camp_id, a.title, a.location, a.starts_at, a.ends_at,
    a.description, a.image_url, a.participant_limit, coalesce(p.people_count, 0),
    case when a.participant_limit is not null then
      greatest(0, a.participant_limit - camp_private.activity_people(a.id, auth.uid())) end
  from public.activities a
  left join public.participation p on p.activity_id = a.id and p.user_id = auth.uid() and p.status = 'going'
  where a.camp_id = p_camp_id and public.is_member(a.camp_id)
  order by a.starts_at, a.id;
$$;

revoke execute on function public.create_camp_with_activities(uuid, text, date, date, integer, jsonb),
  public.list_my_event_activities(uuid) from public, anon, authenticated;
grant execute on function public.create_camp_with_activities(uuid, text, date, date, integer, jsonb),
  public.list_my_event_activities(uuid) to authenticated;

commit;
