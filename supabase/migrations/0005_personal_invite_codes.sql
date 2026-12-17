begin;

-- Keep the existing link token and give new invitations a separate, email-scoped manual code.
alter table public.invites
  add column short_code text check (short_code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$'),
  add constraint invites_email_short_code_key unique (email, short_code);

drop policy if exists "invites_select_member" on public.invites;

create function public.create_camp_invite_with_code(p_camp_id uuid, p_email text, p_role text)
returns table(token text, code text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := public.create_camp_invite(p_camp_id, p_email, p_role);
  v_code text;
  v_random bytea;
begin
  for v_attempt in 1..10 loop
    v_random := uuid_send(gen_random_uuid());
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(v_random, n) & 31), 1), '' order by n)
      into v_code from generate_series(0, 5) as positions(n);

    -- Older reusable codes still work, including any manually configured six-character codes.
    if exists (select 1 from public.camps c where upper(c.invite_code) = v_code) then
      continue;
    end if;

    begin
      update public.invites i set short_code = v_code where i.token = v_token;
      return query select v_token, v_code;
      return;
    exception when unique_violation then
      -- A code for this address already exists. Retry with fresh random bytes.
      null;
    end;
  end loop;

  raise exception 'Nepavyko sukurti pakvietimo kodo. Bandykite dar kartą.';
end;
$$;

create function public.accept_camp_invite_code(p_code text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_input text := btrim(p_code);
  v_token text;
  v_legacy_code text;
begin
  if auth.uid() is null then raise exception 'Pirmiausia prisijunkite.'; end if;
  if v_input is null or upper(v_input) !~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'Patikrinkite pakvietimo kodą.';
  end if;

  select i.token into v_token
  from public.invites i
  join auth.users u on u.id = auth.uid() and u.email_confirmed_at is not null and lower(u.email) = i.email
  where i.short_code = upper(v_input);

  if v_token is not null then
    return public.accept_camp_invite(v_token);
  end if;

  select c.invite_code into v_legacy_code from public.camps c
    where c.invite_code in (v_input, lower(v_input), upper(v_input))
    order by (c.invite_code = v_input) desc, (c.invite_code = lower(v_input)) desc limit 1;
  if v_legacy_code is not null then
    return public.join_camp(v_legacy_code);
  end if;

  raise exception 'Pakvietimas nerastas šiam el. paštui. Patikrinkite kodą ir prisijungimo paskyrą.';
end;
$$;

revoke execute on function public.create_camp_invite_with_code(uuid, text, text),
  public.accept_camp_invite_code(text) from public, anon;
grant execute on function public.create_camp_invite_with_code(uuid, text, text),
  public.accept_camp_invite_code(text) to authenticated;

commit;
