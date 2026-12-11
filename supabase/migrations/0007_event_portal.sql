begin;

-- The installed clients use the existing RPCs for these writes. Do not let
-- direct Data API writes skip their invite, role or activity validation.
revoke insert, update, delete, truncate on public.camps, public.camp_members,
  public.activities, public.invites from public, anon, authenticated;

drop policy "profiles_select" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy "camp_members_select_member" on public.camp_members;
drop policy "camp_members_manage_organizer" on public.camp_members;
create policy "camp_members_select_own_or_organizer" on public.camp_members
  for select to authenticated using (user_id = auth.uid() or public.is_organizer(camp_id));

drop policy "participation_select_member" on public.participation;
create policy "participation_select_own" on public.participation
  for select to authenticated using (
    user_id = auth.uid() and exists (
      select 1 from public.activities a
      where a.id = participation.activity_id and public.is_member(a.camp_id)
    )
  );

create table public.camp_groups (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  unique (camp_id, id)
);
create unique index camp_groups_camp_name_key on public.camp_groups (camp_id, lower(name));

create table public.camp_group_members (
  camp_id uuid not null,
  user_id uuid not null,
  group_id uuid not null,
  primary key (camp_id, user_id),
  foreign key (camp_id, user_id) references public.camp_members(camp_id, user_id) on delete cascade,
  foreign key (camp_id, group_id) references public.camp_groups(camp_id, id) on delete cascade
);

alter table public.camp_groups enable row level security;
alter table public.camp_group_members enable row level security;
revoke all on public.camp_groups, public.camp_group_members from public, anon, authenticated;
grant select, insert on public.camp_groups to authenticated;
grant select on public.camp_group_members to authenticated;
create policy "camp_groups_read_own_event" on public.camp_groups
  for select to authenticated using (public.is_organizer(camp_id));
create policy "camp_groups_create_own_event" on public.camp_groups
  for insert to authenticated with check (public.is_organizer(camp_id));
create policy "camp_group_members_read_own_event" on public.camp_group_members
  for select to authenticated using (public.is_organizer(camp_id));

create function public.list_camp_participants(p_camp_id uuid)
returns table(user_id uuid, display_name text, email text, group_id uuid, last_message_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  return query
    select m.user_id, p.display_name, u.email::text, g.group_id, latest.sent_at
    from public.camp_members m
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    left join public.camp_group_members g on g.camp_id = m.camp_id and g.user_id = m.user_id
    left join lateral (
      select msg.sent_at from public.messages msg
      where msg.camp_id = m.camp_id and msg.participant_id = m.user_id
      order by msg.sent_at desc, msg.id desc limit 1
    ) latest on true
    where m.camp_id = p_camp_id and m.role = 'participant'
    order by lower(p.display_name), lower(u.email), m.user_id;
end;
$$;

create function public.assign_camp_group(p_camp_id uuid, p_user_id uuid, p_group_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  if p_group_id is null then
    delete from public.camp_group_members where camp_id = p_camp_id and user_id = p_user_id;
  else
    perform 1 from public.camp_members
      where camp_id = p_camp_id and user_id = p_user_id and role = 'participant' for update;
    if not found then raise exception 'Dalyvis šiam renginiui nepriskirtas.'; end if;
    if not exists (select 1 from public.camp_groups where camp_id = p_camp_id and id = p_group_id) then
      raise exception 'Grupė šiam renginiui nepriskirta.';
    end if;
    insert into public.camp_group_members(camp_id, user_id, group_id)
      values (p_camp_id, p_user_id, p_group_id)
      on conflict (camp_id, user_id) do update set group_id = excluded.group_id;
  end if;
end;
$$;

-- Existing camp-wide messages have no private recipient. Preserve those rows
-- without exposing them as private conversations.
alter table public.messages add column participant_id uuid references public.profiles(id) on delete set null;
create index messages_private_thread_idx on public.messages (camp_id, participant_id, sent_at desc, id desc)
  where participant_id is not null;
drop policy "messages_select_member" on public.messages;
drop policy "messages_insert_member" on public.messages;
drop policy "messages_update_own" on public.messages;
revoke all on public.messages from public, anon, authenticated;
grant select on public.messages to authenticated;
create policy "messages_read_private_thread" on public.messages for select to authenticated using (
  participant_id is not null and (
    public.is_organizer(camp_id) or (participant_id = auth.uid() and public.is_member(camp_id))
  )
);

create function public.send_camp_message(p_camp_id uuid, p_participant_id uuid, p_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_body text := btrim(p_body);
begin
  if v_sender is null or not public.is_member(p_camp_id)
    or (p_participant_id is distinct from v_sender and not public.is_organizer(p_camp_id))
    or not exists (
      select 1 from public.camp_members where camp_id = p_camp_id
        and user_id = p_participant_id and role = 'participant'
    ) then
    raise exception 'Šis pokalbis jums neprieinamas.';
  end if;
  if v_body is null or char_length(v_body) not between 1 and 2000 then
    raise exception 'Žinutė turi būti nuo 1 iki 2000 simbolių.';
  end if;
  insert into public.messages(id, camp_id, participant_id, sender_id, body)
    values (p_id, p_camp_id, p_participant_id, v_sender, v_body)
    on conflict (id) do nothing;
  if not found and not exists (
    select 1 from public.messages where id = p_id and camp_id = p_camp_id
      and participant_id = p_participant_id and sender_id = v_sender and body = v_body
  ) then raise exception 'Nepavyko išsiųsti žinutės. Bandykite dar kartą.'; end if;
  return p_id;
end;
$$;

revoke all on function public.list_camp_participants(uuid), public.assign_camp_group(uuid, uuid, uuid),
  public.send_camp_message(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.list_camp_participants(uuid), public.assign_camp_group(uuid, uuid, uuid),
  public.send_camp_message(uuid, uuid, uuid, text) to authenticated;

commit;
