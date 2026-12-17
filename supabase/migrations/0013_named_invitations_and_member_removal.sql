begin;

alter table public.invites add column first_name text, add column last_name text, add column revoked_at timestamptz;
alter table public.camp_members add column first_name text, add column last_name text;

create table camp_private.removed_members (
  camp_id uuid references public.camps(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (camp_id, user_id)
);
alter table camp_private.removed_members enable row level security;
revoke all on table camp_private.removed_members from public, anon, authenticated;

-- Use the same event lock when inviting, accepting, joining or removing a member.
create function public.prepare_named_camp_invite(
  p_camp_id uuid, p_email text, p_role text, p_first_name text, p_last_name text
)
returns table(invite_id uuid, token text, code text, camp_name text, already_sent boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_first text := btrim(p_first_name);
  v_last text := btrim(p_last_name);
  v_invite record;
begin
  if v_first is null or char_length(v_first) not between 1 and 80 or v_first ~ '[[:cntrl:]]'
    or v_last is null or char_length(v_last) not between 1 and 80 or v_last ~ '[[:cntrl:]]' then
    raise exception 'Įrašykite gavėjo vardą ir pavardę.';
  end if;
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  perform 1 from public.camps where id = p_camp_id for no key update;
  select * into strict v_invite from public.prepare_camp_invite_delivery(p_camp_id, p_email, p_role);
  update public.invites i set first_name = v_first, last_name = v_last where i.id = v_invite.invite_id;
  return query select v_invite.invite_id, v_invite.token, v_invite.code, v_invite.camp_name, v_invite.already_sent;
end;
$$;

revoke execute on function public.create_camp_invite(uuid, text, text),
  public.create_camp_invite_with_code(uuid, text, text), public.prepare_camp_invite_delivery(uuid, text, text)
  from public, anon, authenticated;
revoke execute on function public.prepare_named_camp_invite(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.prepare_named_camp_invite(uuid, text, text, text, text) to authenticated;

create or replace function public.accept_camp_invite(p_token text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_camp_id uuid;
  v_token text := lower(btrim(p_token));
  v_invite public.invites%rowtype;
begin
  if v_user_id is null then raise exception 'Pirmiausia prisijunkite.'; end if;
  select camp_id into v_camp_id from public.invites where token = v_token;
  perform 1 from public.camps where id = v_camp_id for no key update;
  select * into v_invite from public.invites where token = v_token for update;
  if not found then raise exception 'Pakvietimas nerastas.'; end if;
  if v_invite.revoked_at is not null then
    raise exception 'Pakvietimas atšauktas. Kreipkitės į renginio organizatorių.';
  end if;
  if v_invite.used_by = v_user_id and public.is_member(v_camp_id) then return v_camp_id; end if;
  if v_invite.used_by is not null or v_invite.expires_at <= now() then
    raise exception 'Pakvietimas nebegalioja. Paprašykite naujo.';
  end if;
  if not exists (
    select 1 from auth.users
    where id = v_user_id and email_confirmed_at is not null and lower(email) = v_invite.email
  ) then
    raise exception 'Prisijunkite su patvirtintu el. paštu, į kurį gautas pakvietimas.';
  end if;

  insert into public.camp_members(camp_id, user_id, role, first_name, last_name)
    values (v_camp_id, v_user_id, v_invite.role, v_invite.first_name, v_invite.last_name)
  on conflict (camp_id, user_id) do update set
    role = case when excluded.role = 'organizer' then 'organizer' else camp_members.role end,
    first_name = coalesce(excluded.first_name, camp_members.first_name),
    last_name = coalesce(excluded.last_name, camp_members.last_name);
  delete from camp_private.removed_members where camp_id = v_camp_id and user_id = v_user_id;
  update public.invites set used_by = v_user_id, used_at = now() where id = v_invite.id;
  return v_camp_id;
end;
$$;

create or replace function public.join_camp(p_invite_code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_camp_id uuid;
begin
  if v_user_id is null then raise exception 'Pirmiausia prisijunkite.'; end if;
  select id into v_camp_id from public.camps where invite_code = btrim(p_invite_code) for no key update;
  if v_camp_id is null then
    select id into v_camp_id from public.camps where invite_code = lower(btrim(p_invite_code)) for no key update;
  end if;
  if v_camp_id is null then raise exception 'Pakvietimo kodas nerastas'; end if;
  if exists (select 1 from camp_private.removed_members where camp_id = v_camp_id and user_id = v_user_id) then
    raise exception 'Prisijungimui prie šio renginio reikalingas naujas asmeninis pakvietimas.';
  end if;
  insert into public.camp_members(camp_id, user_id, role)
    values (v_camp_id, v_user_id, 'participant') on conflict (camp_id, user_id) do nothing;
  return v_camp_id;
end;
$$;

create function public.remove_event_member(p_camp_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_owner uuid;
  v_role text;
  v_email text;
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  select c.created_by into v_owner from public.camps c where c.id = p_camp_id for no key update;
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  if p_user_id = v_owner or p_user_id = v_actor then
    raise exception 'Renginio kūrėjo arba savo narystės čia pašalinti negalima.';
  end if;
  select m.role, lower(u.email) into v_role, v_email
    from public.camp_members m join auth.users u on u.id = m.user_id
    where m.camp_id = p_camp_id and m.user_id = p_user_id;
  if not found then return; end if;
  if v_role = 'organizer' and v_actor <> v_owner then
    raise exception 'Kitus organizatorius gali pašalinti renginio kūrėjas.';
  end if;

  insert into camp_private.removed_members(camp_id, user_id) values (p_camp_id, p_user_id)
    on conflict do nothing;
  update public.invites set revoked_at = now(), expires_at = least(expires_at, now())
    where camp_id = p_camp_id and (used_by = p_user_id or email = v_email) and revoked_at is null;
  delete from public.camp_members where camp_id = p_camp_id and user_id = p_user_id;
end;
$$;

create function public.list_event_members(p_camp_id uuid)
returns table(user_id uuid, display_name text, email text, role text, has_invitation_name boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  return query
    select m.user_id, coalesce(m.first_name || ' ' || m.last_name, p.display_name),
      u.email::text, m.role, m.first_name is not null
    from public.camp_members m
      join public.profiles p on p.id = m.user_id
      join auth.users u on u.id = m.user_id
    where m.camp_id = p_camp_id
    order by m.role, lower(coalesce(m.first_name || ' ' || m.last_name, p.display_name)), m.user_id;
end;
$$;

create or replace function public.list_camp_members(p_camp_id uuid)
returns table(user_id uuid, display_name text, role text)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, m.display_name, m.role from public.list_event_members(p_camp_id) m;
$$;

create or replace function public.list_camp_participants(p_camp_id uuid)
returns table(user_id uuid, display_name text, email text, group_id uuid, last_message_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, m.display_name, m.email, g.group_id, latest.sent_at
  from public.list_event_members(p_camp_id) m
  left join public.camp_group_members g on g.camp_id = p_camp_id and g.user_id = m.user_id
  left join lateral (
    select msg.sent_at from public.messages msg
    where msg.camp_id = p_camp_id and msg.participant_id = m.user_id
    order by msg.sent_at desc, msg.id desc limit 1
  ) latest on true
  where m.role = 'participant'
  order by lower(m.display_name), lower(m.email), m.user_id;
$$;

revoke execute on function public.remove_event_member(uuid, uuid), public.list_event_members(uuid)
  from public, anon, authenticated;
grant execute on function public.remove_event_member(uuid, uuid), public.list_event_members(uuid) to authenticated;

-- Retain historical responses while counting only current members in the live roster.
do $$
declare
  routine regprocedure;
begin
  foreach routine in array array['public.get_activity_attendance_summary(uuid)'::regprocedure,
    'public.list_activity_registrations(uuid)'::regprocedure]
  loop
    execute replace(pg_get_functiondef(routine),
      'where p.activity_id = p_activity_id and p.status = ''going''',
      'where p.activity_id = p_activity_id and p.status = ''going''
        and exists (
          select 1 from public.activities a join public.camp_members m on m.camp_id = a.camp_id
          where a.id = p.activity_id and m.user_id = p.user_id
        )');
  end loop;
end;
$$;

commit;
