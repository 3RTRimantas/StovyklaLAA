begin;

alter table public.invites add column email_sent_at timestamptz;
create index invites_delivery_lookup on public.invites (camp_id, email, role, created_at desc)
  where short_code is not null;

-- Reuse an unexpired invitation for retries, including a code already prepared
-- in the mobile app. The shared invite functions still enforce the owner role.
create function public.prepare_camp_invite_delivery(p_camp_id uuid, p_email text, p_role text)
returns table(invite_id uuid, token text, code text, camp_name text, already_sent boolean)
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_invite public.invites%rowtype;
  v_token text;
  v_camp_name text;
begin
  if not public.is_organizer(p_camp_id) then raise exception 'Šis renginys jums nepriskirtas.'; end if;
  if v_email is null or char_length(v_email) > 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_role is null or p_role not in ('participant', 'organizer') then
    raise exception 'Įveskite galiojantį el. pašto adresą.';
  end if;
  select c.name into v_camp_name from public.camps c
    where c.id = p_camp_id and (p_role <> 'organizer' or c.created_by = auth.uid());
  if not found then raise exception 'Kitus organizatorius gali kviesti renginio kūrėjas.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(concat(p_camp_id, ':', v_email, ':', p_role), 0));
  select i.* into v_invite from public.invites i
    where i.camp_id = p_camp_id and i.email = v_email and i.role = p_role
      and i.short_code is not null and i.expires_at > now()
      and (i.used_by is null or i.email_sent_at is not null)
    order by (i.email_sent_at is not null) desc, i.created_at desc, i.id desc limit 1;
  if not found then
    select i.token into v_token from public.create_camp_invite_with_code(p_camp_id, v_email, p_role) i;
    select i.* into strict v_invite from public.invites i where i.token = v_token;
  end if;
  return query select v_invite.id, v_invite.token, v_invite.short_code, v_camp_name, v_invite.email_sent_at is not null;
end;
$$;

create function public.mark_camp_invite_delivered(p_id uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.invites set email_sent_at = coalesce(email_sent_at, now()) where id = p_id;
$$;

revoke all on function public.prepare_camp_invite_delivery(uuid, text, text),
  public.mark_camp_invite_delivered(uuid) from public, anon, authenticated;
grant execute on function public.prepare_camp_invite_delivery(uuid, text, text) to authenticated;
grant execute on function public.mark_camp_invite_delivered(uuid) to service_role;

commit;
