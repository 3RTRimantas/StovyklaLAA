begin;

create schema camp_private;
revoke all on schema camp_private from public, anon, authenticated;

-- Storage objects must be removed through the Storage API. This queue survives an interrupted request.
create table camp_private.photo_cleanup (
  camp_id uuid primary key,
  cleanup_key uuid not null default gen_random_uuid(),
  endpoint text not null,
  retry_at timestamptz not null default (now() + interval '1 minute')
);
alter table camp_private.photo_cleanup enable row level security;
revoke all on table camp_private.photo_cleanup from public, anon, authenticated;

-- Hold a lock until the upload transaction ends so a deleted camp cannot gain a new photo.
create function public.can_upload_camp_photo(p_camp_folder text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_camp_folder is null or p_camp_folder !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_id := p_camp_folder::uuid;
  if not public.is_organizer(v_id) then return false; end if;
  perform 1 from public.camps where id = v_id for key share;
  return found and not exists (select 1 from camp_private.photo_cleanup where camp_id = v_id);
end;
$$;

alter policy "activity_photos_upload_organizer" on storage.objects with check (
  bucket_id = 'activity-photos' and public.can_upload_camp_photo((storage.foldername(objects.name))[1])
);

create function public.delete_camp(
  p_camp_id uuid, p_name text, p_organizer_id uuid, p_cleanup_endpoint text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
  v_cleanup_key uuid;
begin
  if not exists (
    select 1 from public.camp_members
    where camp_id = p_camp_id and user_id = p_organizer_id and role = 'organizer'
  ) then
    raise exception 'Renginį gali ištrinti tik jo organizatorius.';
  end if;

  select name into v_name from public.camps where id = p_camp_id for update;
  perform 1 from public.camp_members
    where camp_id = p_camp_id and user_id = p_organizer_id and role = 'organizer' for update;
  if not found then raise exception 'Renginį gali ištrinti tik jo organizatorius.'; end if;
  if p_name is distinct from v_name then
    raise exception 'Pavadinimas nesutampa. Patikrinkite renginio pavadinimą ir bandykite dar kartą.';
  end if;

  if exists (
    select 1 from storage.objects
    where bucket_id = 'activity-photos' and name like p_camp_id::text || '/%'
  ) then
    insert into camp_private.photo_cleanup(camp_id, endpoint)
    values (p_camp_id, p_cleanup_endpoint)
    on conflict (camp_id) do update set endpoint = excluded.endpoint returning cleanup_key into v_cleanup_key;
  end if;

  -- The reminder sender uses the same transaction lock before calculating its next batch.
  perform pg_advisory_xact_lock(652183047);
  delete from push_private.deliveries d
    using public.activities a
    where a.camp_id = p_camp_id and d.reminder_key like 'activity:' || a.id::text || ':%';

  -- Foreign keys cascade through activities, RSVPs, registration details, members, invites,
  -- groups, assignments and private messages in this same transaction.
  delete from public.camps where id = p_camp_id;
  return v_cleanup_key;
end;
$$;

create function public.camp_photo_cleanup_batch(p_camp_id uuid, p_cleanup_key uuid)
returns text[] language sql stable security definer set search_path = ''
as $$
  select array(
    select name from storage.objects
    where bucket_id = 'activity-photos' and name like p_camp_id::text || '/%'
    order by name limit 200
  ) from camp_private.photo_cleanup where camp_id = p_camp_id and cleanup_key = p_cleanup_key;
$$;

create function public.finish_camp_photo_cleanup(p_camp_id uuid, p_cleanup_key uuid)
returns boolean language sql security definer set search_path = ''
as $$
  with completed as (
    delete from camp_private.photo_cleanup
    where camp_id = p_camp_id and cleanup_key = p_cleanup_key
      and not exists (
        select 1 from storage.objects where bucket_id = 'activity-photos' and name like p_camp_id::text || '/%'
      )
    returning 1
  )
  select exists (select 1 from completed);
$$;

create function camp_private.retry_photo_cleanup()
returns void language plpgsql set search_path = ''
as $$
declare
  job record;
begin
  for job in
    select camp_id, cleanup_key, endpoint from camp_private.photo_cleanup
    where retry_at <= now() order by retry_at limit 20 for update skip locked
  loop
    update camp_private.photo_cleanup set retry_at = now() + interval '2 minutes' where camp_id = job.camp_id;
    perform net.http_post(
      url := job.endpoint,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-camp-cleanup-key', job.cleanup_key),
      body := jsonb_build_object('campId', job.camp_id),
      timeout_milliseconds := 20000
    );
  end loop;
end;
$$;

revoke all on function public.can_upload_camp_photo(text) from public, anon, authenticated;
grant execute on function public.can_upload_camp_photo(text) to authenticated;

revoke all on function public.delete_camp(uuid, text, uuid, text),
  public.camp_photo_cleanup_batch(uuid, uuid), public.finish_camp_photo_cleanup(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.delete_camp(uuid, text, uuid, text),
  public.camp_photo_cleanup_batch(uuid, uuid), public.finish_camp_photo_cleanup(uuid, uuid) to service_role;

select cron.schedule('laa-event-photo-cleanup', '* * * * *', 'select camp_private.retry_photo_cleanup();');

commit;
