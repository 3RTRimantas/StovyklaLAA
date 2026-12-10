begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create schema push_private;
revoke all on schema push_private from public, anon, authenticated;

alter table public.push_tokens
  add column session_id uuid references auth.sessions(id) on delete cascade;
create index push_tokens_session_idx on public.push_tokens (session_id);
revoke all on table public.push_tokens from anon, authenticated;

create index participation_push_going_idx on public.participation (user_id, activity_id)
where status = 'going';

create function public.push_reminders_enabled(p_token text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.push_tokens t
    where t.token = p_token and t.user_id = auth.uid()
      and t.session_id = (auth.jwt()->>'session_id')::uuid
  );
$$;

create function public.set_push_reminders(p_token text, p_enabled boolean, p_previous_token text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if v_user_id is null or v_session_id is null then
    raise exception 'Prisijunkite, kad galėtumėte valdyti priminimus.';
  end if;
  if p_enabled is null or p_token is null or
     p_token !~ '^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{16,220}\]$' then
    raise exception 'Nepavyko patvirtinti šio įrenginio pranešimų.';
  end if;

  if not p_enabled then
    delete from public.push_tokens
    where token = p_token and user_id = v_user_id and session_id = v_session_id;
    return;
  end if;

  if not exists (
    select 1 from auth.sessions s
    where s.id = v_session_id and s.user_id = v_user_id
      and (s.not_after is null or s.not_after > now())
  ) then
    raise exception 'Prisijungimo sesija nebegalioja.';
  end if;

  insert into public.push_tokens (token, user_id, platform, session_id)
  values (p_token, v_user_id, 'android', v_session_id)
  on conflict (token) do update
  set user_id = excluded.user_id, session_id = excluded.session_id,
      platform = excluded.platform, created_at = now();

  delete from public.push_tokens
  where token = p_previous_token and token <> p_token
    and user_id = v_user_id and session_id = v_session_id;
end;
$$;

revoke all on function public.push_reminders_enabled(text), public.set_push_reminders(text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.push_reminders_enabled(text), public.set_push_reminders(text, boolean, text)
  to authenticated;

create table push_private.deliveries (
  token text not null,
  session_id uuid not null,
  reminder_key text not null,
  expires_at timestamptz not null,
  state text not null check (state in ('sending', 'retry', 'receipt', 'checking', 'delivered', 'failed')),
  attempts integer not null default 1,
  request_id bigint,
  requested_at timestamptz not null,
  sent_at timestamptz not null,
  ticket_id text,
  error_code text,
  primary key (token, session_id, reminder_key)
);
create index push_deliveries_expiry_idx on push_private.deliveries (expires_at);
create index push_deliveries_pending_idx on push_private.deliveries (state, requested_at)
where state in ('sending', 'receipt', 'checking');

create function push_private.due_reminders(p_now timestamptz)
returns table (
  token text, session_id uuid, reminder_key text, due_at timestamptz,
  expires_at timestamptz, title text, body text
)
language sql stable set search_path = ''
as $$
  with local_clock as (
    select p_now at time zone 'Europe/Vilnius' as local_now
  ), digest_window as (
    select (local_now::date + time '20:00') at time zone 'Europe/Vilnius' as due_at,
           (local_now::date + 1) as tomorrow
    from local_clock
    where local_now::time >= time '20:00' and local_now::time < time '20:30'
  ), selected_activities as (
    select p.user_id, a.id, a.title, a.starts_at
    from public.activities a
    join public.participation p on p.activity_id = a.id and p.status = 'going'
    join public.camp_members m on m.camp_id = a.camp_id and m.user_id = p.user_id
    where a.starts_at > p_now and a.starts_at < p_now + interval '2 days'
  ), activity_reminders as (
    select a.user_id,
           'activity:' || a.id::text || ':' || extract(epoch from a.starts_at)::text as reminder_key,
           a.starts_at - interval '30 minutes' as due_at,
           a.starts_at - interval '20 minutes' as expires_at,
           'Artėja veikla'::text as title,
           to_char(a.starts_at at time zone 'Europe/Vilnius', 'HH24:MI') || ' · ' || left(a.title, 120) as body
    from selected_activities a
    where p_now >= a.starts_at - interval '30 minutes'
      and p_now < a.starts_at - interval '20 minutes'
  ), ranked_tomorrow as (
    select a.*, w.due_at, w.tomorrow,
           row_number() over (partition by a.user_id order by a.starts_at, a.id) as position
    from selected_activities a cross join digest_window w
    where (a.starts_at at time zone 'Europe/Vilnius')::date = w.tomorrow
  ), digest_reminders as (
    select a.user_id, 'digest:' || a.tomorrow::text as reminder_key,
           a.due_at, a.due_at + interval '30 minutes' as expires_at,
           'Tavo rytojaus veiklos'::text as title,
           string_agg(
             to_char(a.starts_at at time zone 'Europe/Vilnius', 'HH24:MI') || ' · ' || left(a.title, 70),
             E'\n' order by a.position
           ) filter (where a.position <= 4) ||
           case when count(*) > 4 then E'\n… ir dar ' || (count(*) - 4)::text else '' end as body
    from ranked_tomorrow a
    group by a.user_id, a.tomorrow, a.due_at
  ), reminders as (
    select * from activity_reminders union all select * from digest_reminders
  )
  select t.token, t.session_id, r.reminder_key, r.due_at, r.expires_at, r.title, r.body
  from reminders r
  join public.push_tokens t on t.user_id = r.user_id
  join auth.sessions s on s.id = t.session_id and s.user_id = t.user_id
  where s.not_after is null or s.not_after > p_now;
$$;

create function push_private.dispatch(p_now timestamptz)
returns void
language plpgsql set search_path = ''
as $$
declare
  delivery record;
  reminder record;
  result jsonb;
  expo_error text;
  pending_ids text[];
  receipt_request_id bigint;
  http_headers constant jsonb := '{"Content-Type":"application/json","Accept":"application/json"}';
begin
  if not pg_try_advisory_xact_lock(652183047) then return; end if;

  for delivery in
    select d.*, r.status_code, r.content, r.id as response_id
    from push_private.deliveries d
    left join net._http_response r on r.id = d.request_id
    where d.state in ('sending', 'checking')
      and (r.id is not null or d.requested_at < p_now - interval '2 minutes')
  loop
    result := null;
    expo_error := null;
    if delivery.status_code = 200 and delivery.content is not null then
      begin
        result := delivery.content::jsonb -> 'data';
      exception when invalid_text_representation then
        expo_error := 'InvalidResponse';
      end;
    end if;

    if delivery.state = 'sending' then
      result := result -> 0;
      expo_error := coalesce(expo_error, result #>> '{details,error}');

      if result ->> 'status' = 'ok' and result ->> 'id' is not null then
        update push_private.deliveries
        set state = 'receipt', ticket_id = result ->> 'id', request_id = null, error_code = null
        where (token, session_id, reminder_key) = (delivery.token, delivery.session_id, delivery.reminder_key);
        continue;
      end if;
      if delivery.response_id is null then
        expo_error := 'NoSendResponse';
      elsif delivery.status_code = 429 or delivery.status_code >= 500 then
        expo_error := 'HTTP' || delivery.status_code::text;
      elsif expo_error is null then
        expo_error := coalesce('HTTP' || delivery.status_code::text, 'SendFailed');
      end if;

      update push_private.deliveries
      set state = case
            when (delivery.status_code = 429 or delivery.status_code >= 500 or expo_error = 'MessageRateExceeded')
              and delivery.attempts < 3 and p_now + interval '2 minutes' < expires_at then 'retry'
            else 'failed'
          end,
          request_id = null, requested_at = p_now, error_code = expo_error
      where (token, session_id, reminder_key) = (delivery.token, delivery.session_id, delivery.reminder_key);
    else
      result := result -> delivery.ticket_id;
      expo_error := coalesce(expo_error, result #>> '{details,error}');
      update push_private.deliveries
      set state = case
            when result ->> 'status' = 'ok' then 'delivered'
            when result ->> 'status' = 'error' or p_now >= delivery.sent_at + interval '2 hours' then 'failed'
            else 'receipt'
          end,
          request_id = null, requested_at = p_now,
          error_code = case when result ->> 'status' = 'ok' then null
            else coalesce(expo_error, 'ReceiptUnavailable') end
      where (token, session_id, reminder_key) = (delivery.token, delivery.session_id, delivery.reminder_key);
    end if;

    if expo_error = 'DeviceNotRegistered' then
      delete from public.push_tokens
      where token = delivery.token and session_id = delivery.session_id and created_at <= delivery.sent_at;
    end if;
  end loop;

  for reminder in
    select r.*
    from push_private.due_reminders(p_now) r
    left join push_private.deliveries d using (token, session_id, reminder_key)
    where d.token is null or (d.state = 'retry' and d.requested_at <= p_now - interval '2 minutes')
    order by r.due_at, r.reminder_key, r.token
    limit 100
  loop
    insert into push_private.deliveries (
      token, session_id, reminder_key, expires_at, state, request_id, requested_at, sent_at
    ) values (
      reminder.token, reminder.session_id, reminder.reminder_key, reminder.expires_at, 'sending',
      net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := http_headers,
        body := jsonb_build_array(jsonb_build_object(
          'to', reminder.token, 'title', reminder.title, 'body', reminder.body,
          'channelId', 'activity-reminders', 'sound', 'default', 'priority', 'high',
          'expiration', floor(extract(epoch from reminder.expires_at))::bigint
        )),
        timeout_milliseconds := 5000
      ),
      p_now, p_now
    )
    on conflict (token, session_id, reminder_key) do update
    set state = 'sending', request_id = excluded.request_id, requested_at = p_now,
        sent_at = p_now, attempts = push_private.deliveries.attempts + 1, error_code = null;
  end loop;

  select array_agg(ticket_id) into pending_ids from (
    select d.ticket_id
    from push_private.deliveries d
    where d.state = 'receipt' and d.sent_at <= p_now - interval '15 minutes'
      and d.requested_at <= p_now - interval '5 minutes'
    order by d.sent_at
    limit 100
  ) due;

  if pending_ids is not null then
    receipt_request_id := net.http_post(
      url := 'https://exp.host/--/api/v2/push/getReceipts',
      headers := http_headers,
      body := jsonb_build_object('ids', to_jsonb(pending_ids)),
      timeout_milliseconds := 5000
    );
    update push_private.deliveries
    set state = 'checking', request_id = receipt_request_id, requested_at = p_now
    where ticket_id = any(pending_ids) and state = 'receipt';
  end if;

  delete from push_private.deliveries where expires_at < p_now - interval '2 days';
end;
$$;

revoke all on all tables in schema push_private from public, anon, authenticated;
revoke all on all functions in schema push_private from public, anon, authenticated;

select cron.schedule('laa-activity-push-reminders', '* * * * *',
  'select push_private.dispatch(now());');

commit;
