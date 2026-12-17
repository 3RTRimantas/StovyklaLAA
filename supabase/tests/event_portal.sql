-- Run against an isolated Supabase database after applying the migrations.
begin;

create function pg_temp.check_portal(p_condition boolean, p_description text) returns void
language plpgsql as $$
begin
  if p_condition is distinct from true then raise exception 'Portal check failed: %', p_description; end if;
end;
$$;

create function pg_temp.check_denied(p_sql text, p_description text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when insufficient_privilege or raise_exception then
    return;
  end;
  raise exception 'Unexpected access: %', p_description;
end;
$$;

select pg_temp.check_portal(not exists (
  select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'stovykl'
), 'active database functions use event wording');

insert into auth.users(id, email, email_confirmed_at, raw_user_meta_data)
values ('11000000-0000-4000-8000-000000000001', 'owner@example.test', now(), '{}'),
       ('11000000-0000-4000-8000-000000000002', 'attendee@example.test', now(), '{}'),
       ('11000000-0000-4000-8000-000000000003', 'other@example.test', now(), '{}'),
       ('11000000-0000-4000-8000-000000000004', 'second-owner@example.test', now(), '{}'),
       ('11000000-0000-4000-8000-000000000005', 'co-organizer@example.test', now(), '{}');

insert into public.camps(id, name, starts_on, ends_on, created_by, requires_event_registration)
values ('21000000-0000-4000-8000-000000000001', 'Pirmas testinis renginys', '2027-07-01', '2027-07-02', '11000000-0000-4000-8000-000000000001', false),
       ('21000000-0000-4000-8000-000000000002', 'Antras testinis renginys', '2027-07-01', '2027-07-02', '11000000-0000-4000-8000-000000000004', false);

insert into public.camp_members(camp_id, user_id, role)
values ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000001', 'organizer'),
       ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', 'participant'),
       ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000004', 'participant'),
       ('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000005', 'organizer'),
       ('21000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000004', 'organizer');

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select public.save_camp_activity('21000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001',
  'Bandoma veikla', 'Salė', 'Aprašymas', '2027-07-01 10:00', '2027-07-01 11:00', null);
select public.save_camp_activity('21000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000001',
  'Atnaujinta veikla', 'Salė', 'Aprašymas', '2027-07-01 10:00', '2027-07-01 11:00', null);
insert into public.camp_groups(id, camp_id, name) values
  ('41000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001', 'A'),
  ('41000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000001', 'B');
select public.assign_camp_group('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000001');
select public.assign_camp_group('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000002');
select pg_temp.check_portal((select count(*) = 1 and bool_and(group_id = '41000000-0000-4000-8000-000000000002')
  from public.camp_group_members), 'move between groups');
select set_config('app.portal_test_code', code, true), set_config('app.portal_test_token', token, true)
  from public.prepare_named_camp_invite('21000000-0000-4000-8000-000000000001',
    'other@example.test', 'participant', 'Ieva', 'Jonaitytė');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select pg_temp.check_portal((select title = 'Atnaujinta veikla' from public.activities), 'participant sees the organizer change');
select pg_temp.check_portal((select count(*) = 1 from public.camp_members), 'participant sees own membership only');
select pg_temp.check_portal((select count(*) = 0 from public.camp_groups), 'participant cannot read groups');
select pg_temp.check_denied($sql$insert into public.camp_groups(camp_id, name) values
  ('21000000-0000-4000-8000-000000000001', 'Negalima')$sql$, 'participant cannot create a group');
select pg_temp.check_denied($sql$select public.list_camp_participants('21000000-0000-4000-8000-000000000001')$sql$, 'participant cannot read organizer roster');
select pg_temp.check_denied($sql$select public.list_activity_registrations('31000000-0000-4000-8000-000000000001')$sql$, 'participant cannot read private counts');
select pg_temp.check_denied($sql$select public.prepare_named_camp_invite('21000000-0000-4000-8000-000000000001',
  'test@example.test', 'participant', 'Ona', 'Jonaitytė')$sql$, 'participant cannot prepare bulk mail');
select pg_temp.check_denied($sql$select public.accept_camp_invite_code(current_setting('app.portal_test_code'))$sql$, 'participant cannot claim someone else’s invite');
select pg_temp.check_portal((select people_count = 5 and child_ages = array[6, 12, 17] from public.save_my_activity_registration(
  '31000000-0000-4000-8000-000000000001', 'going', 2, array[6, 12, 17])), 'RSVP uses the shared calendar row and exact ages');
select pg_temp.check_portal((select count(*) = 1 from public.participation where status = 'going'), 'registered activity is in My Activities');
select public.send_camp_message('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000001', 'Bandoma žinutė');
select public.send_camp_message('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000001', 'Bandoma žinutė');
select pg_temp.check_portal((select count(*) = 1 from public.messages), 'message retries are idempotent');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000004', true);
select pg_temp.check_denied($sql$select public.get_activity_attendance_summary('31000000-0000-4000-8000-000000000001')$sql$, 'organizer is a participant in the other event');
select pg_temp.check_denied($sql$select public.assign_camp_group('21000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000002', '41000000-0000-4000-8000-000000000001')$sql$, 'organizer cannot assign a participant in another event');
select pg_temp.check_portal((select count(*) = 0 from public.messages), 'organizer cannot read a different event thread');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select pg_temp.check_portal((select total_people = 5 and adult_count = 2 and children_0_6 = 1
  and children_7_12 = 1 and children_13_17 = 1 from public.get_activity_attendance_summary('31000000-0000-4000-8000-000000000001')),
  'organizer sees correct groups and counts');
select pg_temp.check_portal((select email = 'attendee@example.test' and adult_count = 2 and child_count = 3
  from public.list_activity_registrations('31000000-0000-4000-8000-000000000001')), 'organizer sees the attendee email and count');
select public.send_camp_message('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000002',
  '51000000-0000-4000-8000-000000000002', 'Bandomas atsakymas');
select pg_temp.check_portal((select last_message_at is not null from public.list_camp_participants('21000000-0000-4000-8000-000000000001')
  where email = 'attendee@example.test'), 'organizer sees recent conversations');
select pg_temp.check_portal((select code = current_setting('app.portal_test_code') and not already_sent from public.prepare_named_camp_invite(
  '21000000-0000-4000-8000-000000000001', 'other@example.test', 'participant', 'Ieva', 'Jonaitytė')), 'bulk prepare reuses the shared short code');
select pg_temp.check_portal((select count(*) = 1 from public.invites where email = 'other@example.test'), 'invite retry does not duplicate the invite row');
select pg_temp.check_portal((select code ~ '^[A-Z2-9]{6}$' from public.prepare_named_camp_invite(
  '21000000-0000-4000-8000-000000000001', 'new-organizer@example.test', 'organizer', 'Jonas', 'Jonaitis')), 'event owner can prepare a single organizer invite');
select pg_temp.check_denied($sql$select public.prepare_named_camp_invite(
  '21000000-0000-4000-8000-000000000001', 'empty@example.test', 'participant', 'Ona', ' ')$sql$, 'surname is mandatory');
select pg_temp.check_denied($sql$select public.create_camp_invite_with_code(
  '21000000-0000-4000-8000-000000000001', 'empty@example.test', 'participant')$sql$, 'the old email-only API is closed');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000005', true);
select pg_temp.check_denied($sql$select public.prepare_named_camp_invite(
  '21000000-0000-4000-8000-000000000001', 'new-organizer@example.test', 'organizer', 'Jonas', 'Jonaitis')$sql$, 'co-organizer cannot prepare an organizer invite');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);

select set_config('app.portal_test_invite_id', id::text, true) from public.invites where email = 'other@example.test';
select pg_temp.check_denied($sql$select public.claim_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000001')$sql$, 'organizer cannot claim SMTP delivery directly');

set local role service_role;
select pg_temp.check_portal(public.claim_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000001'), 'service claims an unattempted SMTP delivery');
select pg_temp.check_portal(not public.claim_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000002'), 'uncertain or in-progress delivery cannot be sent again');
select pg_temp.check_portal(not public.finish_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000002', false), 'only the matching request can release a claim');
select pg_temp.check_portal(public.finish_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000001', false), 'explicit SMTP rejection allows a retry');
select pg_temp.check_portal(public.claim_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000002'), 'rejected delivery can be reclaimed');
select pg_temp.check_portal(public.finish_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000002', true), 'SMTP acceptance is saved');
select pg_temp.check_portal(not public.claim_camp_invite_smtp_delivery(
  current_setting('app.portal_test_invite_id')::uuid, '61000000-0000-4000-8000-000000000001'), 'sent invite does not get resent');

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select pg_temp.check_portal((select count(*) = 2 from public.messages), 'participant can see the organizer reply');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select pg_temp.check_portal(public.accept_camp_invite_code(current_setting('app.portal_test_code')) =
  '21000000-0000-4000-8000-000000000001', 'correct participant can redeem the short code');
select pg_temp.check_portal(public.accept_camp_invite(current_setting('app.portal_test_token')) =
  '21000000-0000-4000-8000-000000000001', 'the matching manual code and link are interchangeable');
select pg_temp.check_portal((select count(*) = 0 from public.messages), 'other participant cannot see the conversation');
select pg_temp.check_portal((select count(*) = 0 from public.participation), 'other participant cannot see the RSVP');

select public.save_my_activity_registration('31000000-0000-4000-8000-000000000001', 'going', 1, '{}');
select pg_temp.check_denied($sql$select public.remove_event_member('21000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000002')$sql$, 'a participant cannot remove another member');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000005', true);
select pg_temp.check_denied($sql$select public.remove_event_member('21000000-0000-4000-8000-000000000001',
  '11000000-0000-4000-8000-000000000001')$sql$, 'a co-organizer cannot remove the creator');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select set_config('app.portal_shared_code', invite_code, true)
  from public.camps where id = '21000000-0000-4000-8000-000000000001';
select pg_temp.check_portal((select display_name = 'Ieva Jonaitytė' and has_invitation_name
  from public.list_event_members('21000000-0000-4000-8000-000000000001') where email = 'other@example.test'),
  'accepting an invite shows the organizer-provided name');
select public.assign_camp_group('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003',
  '41000000-0000-4000-8000-000000000001');
select public.remove_event_member('21000000-0000-4000-8000-000000000001', '11000000-0000-4000-8000-000000000003');
select pg_temp.check_portal((select count(*) = 0 from public.list_camp_participants(
  '21000000-0000-4000-8000-000000000001') where email = 'other@example.test'), 'removed person is no longer in groups');
select pg_temp.check_portal((select registration_count = 1 from public.get_activity_attendance_summary(
  '31000000-0000-4000-8000-000000000001')), 'removed person is not counted in attendance');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select pg_temp.check_portal(not public.is_member('21000000-0000-4000-8000-000000000001'), 'removed person loses event access');
select pg_temp.check_denied($sql$select public.accept_camp_invite(current_setting('app.portal_test_token'))$sql$, 'old link cannot restore membership');
select pg_temp.check_denied($sql$select public.accept_camp_invite_code(current_setting('app.portal_test_code'))$sql$, 'old personal code cannot restore membership');
select pg_temp.check_denied($sql$select public.join_camp(current_setting('app.portal_shared_code'))$sql$, 'shared code cannot bypass removal');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select set_config('app.portal_fresh_token', token, true)
  from public.prepare_named_camp_invite('21000000-0000-4000-8000-000000000001', 'other@example.test',
    'participant', 'Ieva', 'Jonaitytė');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select pg_temp.check_portal(public.accept_camp_invite(current_setting('app.portal_fresh_token')) =
  '21000000-0000-4000-8000-000000000001', 'an intentional new invite restores event access');
select public.save_my_activity_registration('31000000-0000-4000-8000-000000000001', 'not_going', 0, '{}');
select pg_temp.check_denied($sql$select public.delete_camp('21000000-0000-4000-8000-000000000001',
  'Pirmas testinis renginys', '11000000-0000-4000-8000-000000000001', 'https://example.test/cleanup')$sql$,
  'the Data API cannot impersonate the organizer');
select pg_temp.check_portal(not public.can_upload_camp_photo('21000000-0000-4000-8000-000000000001'),
  'a participant cannot upload event photos');

reset role;
-- Test metadata only. Real photo files are removed through the Storage API.
insert into storage.objects(id, name, bucket_id) values
  (gen_random_uuid(), '21000000-0000-4000-8000-000000000001/current.jpg', 'activity-photos'),
  (gen_random_uuid(), '21000000-0000-4000-8000-000000000001/archive/orphan.jpg', 'activity-photos'),
  (gen_random_uuid(), '21000000-0000-4000-8000-000000000002/other.jpg', 'activity-photos');
insert into push_private.deliveries(token, session_id, reminder_key, expires_at, state, requested_at, sent_at) values
  ('test', gen_random_uuid(), 'activity:31000000-0000-4000-8000-000000000001:123', now(), 'retry', now(), now()),
  ('test', gen_random_uuid(), 'activity:31000000-0000-4000-8000-000000000002:123', now(), 'delivered', now(), now());

set local role service_role;
select pg_temp.check_denied($sql$select public.delete_camp('21000000-0000-4000-8000-000000000001',
  'Pirmas testinis renginys', '11000000-0000-4000-8000-000000000002', 'https://example.test/cleanup')$sql$,
  'an organizer role in the target event is required');
select pg_temp.check_denied($sql$select public.delete_camp('21000000-0000-4000-8000-000000000001',
  'Pirmas testinis renginys', '11000000-0000-4000-8000-000000000004', 'https://example.test/cleanup')$sql$,
  'an organizer in a separate event cannot delete this event');
select pg_temp.check_denied($sql$select public.delete_camp('21000000-0000-4000-8000-000000000001',
  'pirmas testinis renginys', '11000000-0000-4000-8000-000000000001', 'https://example.test/cleanup')$sql$,
  'the confirmed name must exactly match the saved name');
select pg_temp.check_denied($sql$select public.delete_camp('21000000-0000-4000-8000-000000000001',
  null, '11000000-0000-4000-8000-000000000001', 'https://example.test/cleanup')$sql$,
  'an empty confirmation cannot delete the event');
select set_config('app.portal_cleanup_key', public.delete_camp('21000000-0000-4000-8000-000000000001',
  'Pirmas testinis renginys', '11000000-0000-4000-8000-000000000005', 'https://example.test/cleanup')::text, true);
select pg_temp.check_portal(
  public.camp_photo_cleanup_batch('21000000-0000-4000-8000-000000000001', current_setting('app.portal_cleanup_key')::uuid)
    = array['21000000-0000-4000-8000-000000000001/archive/orphan.jpg', '21000000-0000-4000-8000-000000000001/current.jpg'],
  'the cleanup job includes all event photos and only its folder');
select pg_temp.check_portal(public.camp_photo_cleanup_batch('21000000-0000-4000-8000-000000000001', gen_random_uuid()) is null,
  'an incorrect cleanup key cannot retrieve photo paths');
select pg_temp.check_portal(not public.finish_camp_photo_cleanup(
  '21000000-0000-4000-8000-000000000001', current_setting('app.portal_cleanup_key')::uuid),
  'a failed Storage API deletion can be retried');

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select pg_temp.check_denied($sql$select public.accept_camp_invite_code(current_setting('app.portal_test_code'))$sql$,
  'the deleted event code no longer works');
select pg_temp.check_denied($sql$select public.accept_camp_invite(current_setting('app.portal_test_token'))$sql$,
  'the deleted event link no longer works');

reset role;
select pg_temp.check_portal((select count(*) = 1 from public.camps), 'the second event remains');
select pg_temp.check_portal((select count(*) = 1 and bool_and(camp_id = '21000000-0000-4000-8000-000000000002')
  from public.camp_members), 'only memberships of the deleted event are removed');
select pg_temp.check_portal((select count(*) = 5 from public.profiles), 'user profiles remain');
select pg_temp.check_portal((select count(*) = 0 from public.activities), 'event activities are removed');
select pg_temp.check_portal((select count(*) = 0 from public.participation), 'both RSVP statuses are removed');
select pg_temp.check_portal((select count(*) = 0 from public.activity_registration_details), 'registration details are removed');
select pg_temp.check_portal((select count(*) = 0 from public.invites), 'event invitations are removed');
select pg_temp.check_portal((select count(*) = 0 from public.camp_group_members), 'event group assignments are removed');
select pg_temp.check_portal((select count(*) = 0 from public.camp_groups), 'event groups are removed');
select pg_temp.check_portal((select count(*) = 0 from public.messages), 'event messages are removed');
select pg_temp.check_portal((select count(*) = 1 and bool_and(reminder_key like 'activity:31000000-0000-4000-8000-000000000002:%')
  from push_private.deliveries), 'only reminder history of the deleted event is removed');

set local role authenticated;
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select pg_temp.check_portal((select count(*) = 0 from public.camp_members), 'the organizer has no events after deletion');
select pg_temp.check_portal(public.can_create_camp(), 'the organizer can still create an event');
select pg_temp.check_portal(public.save_camp('21000000-0000-4000-8000-000000000003', true,
  'Naujas testinis renginys', '2027-07-01', '2027-07-02') = '21000000-0000-4000-8000-000000000003',
  'an organizer can create the first event again');
select pg_temp.check_portal(public.is_organizer('21000000-0000-4000-8000-000000000003'),
  'the new event has its organizer membership');
select pg_temp.check_portal(not public.is_organizer('21000000-0000-4000-8000-000000000002'),
  'creation permission does not grant access to another event');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000005', true);
select pg_temp.check_portal(public.can_create_camp(), 'a co-organizer also keeps their creation rights after deletion');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select pg_temp.check_portal(not public.can_create_camp(), 'a former participant is still unable to create events');
select pg_temp.check_denied($sql$select public.save_camp('21000000-0000-4000-8000-000000000004', true,
  'Negalima', '2027-07-01', '2027-07-02')$sql$, 'the creation RPC denies a participant');
select pg_temp.check_denied($sql$insert into public.camps(name, starts_on, ends_on, created_by)
  values ('Negalima', '2027-07-01', '2027-07-02', '11000000-0000-4000-8000-000000000002')$sql$,
  'the Data API also denies direct event creation by a participant');

-- Event and activity capacities count people rather than accounts.
select set_config('app.capacity_event', '21000000-0000-4000-8000-000000000005', true);
select set_config('app.capacity_surf', '31000000-0000-4000-8000-000000000005', true);
select set_config('app.capacity_games', '31000000-0000-4000-8000-000000000006', true);
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select public.save_camp_with_capacity(current_setting('app.capacity_event')::uuid, true, 'Piknikas prie jūros',
  '2027-07-01', '2027-07-02', 6);
select set_config('app.capacity_code', invite_code, true) from public.camps where id = current_setting('app.capacity_event')::uuid;
select public.save_camp_activity_with_capacity(current_setting('app.capacity_event')::uuid,
  current_setting('app.capacity_surf')::uuid, 'Banglentės', 'Paplūdimys', '', '2027-07-01 10:00', '2027-07-01 11:00', null, 2);
select public.save_camp_activity_with_capacity(current_setting('app.capacity_event')::uuid,
  current_setting('app.capacity_games')::uuid, 'Stalo žaidimai', 'Paplūdimys', '', '2027-07-01 12:00', '2027-07-01 14:00', null, null);

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select public.join_camp(current_setting('app.capacity_code'));
select pg_temp.check_denied($sql$select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid,
  'going', '{}', array[1])$sql$, 'activity requires an event registration');
select pg_temp.check_denied($sql$select public.save_my_activity_registration(current_setting('app.capacity_surf')::uuid,
  'going', 1, '{}')$sql$, 'legacy client cannot bypass the event registration');
select public.save_my_event_registration(current_setting('app.capacity_event')::uuid, 'going', 2, array[6, 9, 14]);
select pg_temp.check_denied($sql$select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid,
  'going', '{}', array[2,2])$sql$, 'selection cannot repeat a person');
select pg_temp.check_denied($sql$select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid,
  'going', array[3], '{}')$sql$, 'selection cannot include someone outside the event party');
select pg_temp.check_denied($sql$select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid,
  'going', '{}', array[1,2,3])$sql$, 'one party cannot exceed an activity limit');
select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid, 'going', '{}', array[2,3]);
select public.save_my_activity_selection(current_setting('app.capacity_games')::uuid, 'going', array[1,2], array[1,2,3]);
select pg_temp.check_portal((select people_count = 2 and child_ages = array[9,14] and child_positions = array[2,3]
  from public.get_my_activity_booking(current_setting('app.capacity_surf')::uuid)), 'two exact children are booked');
select pg_temp.check_denied($sql$select public.save_my_event_registration(current_setting('app.capacity_event')::uuid,
  'going', 2, array[6,9])$sql$, 'cannot remove a person booked into an activity');
select public.save_my_event_registration(current_setting('app.capacity_event')::uuid, 'going', 2, array[6,10,14]);
select pg_temp.check_portal((select child_ages = array[10,14]
  from public.get_my_activity_booking(current_setting('app.capacity_surf')::uuid)), 'age corrections propagate to activities');
select pg_temp.check_denied($sql$select public.list_event_registrations(current_setting('app.capacity_event')::uuid)$sql$,
  'a participant cannot see other attendees');
select pg_temp.check_denied($sql$insert into public.participation(activity_id,user_id,people_count)
  values(current_setting('app.capacity_surf')::uuid, auth.uid(), 6)$sql$, 'direct writes cannot bypass limits');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select public.join_camp(current_setting('app.capacity_code'));
select pg_temp.check_denied($sql$select public.save_my_event_registration(current_setting('app.capacity_event')::uuid,
  'going', 2, '{}')$sql$, 'event prevents overbooking across accounts');
select public.save_my_event_registration(current_setting('app.capacity_event')::uuid, 'going', 1, '{}');
select pg_temp.check_portal((select available_places = 0 and status is null
  from public.get_my_activity_booking(current_setting('app.capacity_surf')::uuid)), 'full activity shows zero and no other account data');
select pg_temp.check_denied($sql$select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid,
  'going', array[1], '{}')$sql$, 'full activity blocks a new registration');
select public.save_my_activity_selection(current_setting('app.capacity_games')::uuid, 'going', array[1], '{}');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000004', true);
select pg_temp.check_denied($sql$select public.list_event_activity_attendance(current_setting('app.capacity_event')::uuid)$sql$,
  'another organizer cannot see this event summary');
select pg_temp.check_portal((select count(*) = 0 from public.get_my_event_registration(current_setting('app.capacity_event')::uuid)),
  'nonmembers cannot read event registration');
select public.join_camp(current_setting('app.capacity_code'));
select pg_temp.check_portal((select available_places = 0 from public.get_my_event_registration(current_setting('app.capacity_event')::uuid)),
  'joining by invite does not reserve space');
select pg_temp.check_denied($sql$select public.save_my_event_registration(current_setting('app.capacity_event')::uuid,
  'going', 1, '{}')$sql$, 'full event blocks a new registration');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select pg_temp.check_portal((select total_people = 6 and adult_count = 3 and child_count = 3
  from public.get_event_attendance_summary(current_setting('app.capacity_event')::uuid)), 'event summary counts each person once');
select pg_temp.check_portal((select total_people = 2 and children_7_12 = 1 and children_13_17 = 1
  from public.get_activity_attendance_summary(current_setting('app.capacity_surf')::uuid)), 'surf has only two children');
select pg_temp.check_portal((select total_people = 6 and participant_limit is null
  from public.list_event_activity_attendance(current_setting('app.capacity_event')::uuid) where title = 'Stalo žaidimai'),
  'the second, unlimited activity has its own separate attendance');
select pg_temp.check_denied($sql$select public.save_camp_with_capacity(current_setting('app.capacity_event')::uuid,
  false, 'Piknikas prie jūros', '2027-07-01', '2027-07-02', 5)$sql$, 'event limit cannot cancel existing bookings');
select pg_temp.check_denied($sql$select public.save_camp_activity_with_capacity(current_setting('app.capacity_event')::uuid,
  current_setting('app.capacity_surf')::uuid, 'Banglentės', '', '', '2027-07-01 10:00', '2027-07-01 11:00', null, 1)$sql$,
  'activity limit cannot cancel existing bookings');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000002', true);
select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid, 'going', '{}', array[1,2]);
select public.save_my_event_registration(current_setting('app.capacity_event')::uuid, 'not_going', 0, '{}');
select pg_temp.check_portal((select status = 'not_going' and available_places = 2
  from public.get_my_activity_booking(current_setting('app.capacity_surf')::uuid)), 'event cancellation frees activity places');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000004', true);
select public.save_my_event_registration(current_setting('app.capacity_event')::uuid, 'going', 1, '{}');
select public.save_my_activity_selection(current_setting('app.capacity_surf')::uuid, 'going', array[1], '{}');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select public.remove_event_member(current_setting('app.capacity_event')::uuid, '11000000-0000-4000-8000-000000000004');
select pg_temp.check_portal((select total_people = 1 from public.get_event_attendance_summary(current_setting('app.capacity_event')::uuid)),
  'removing a member frees their event places');
select pg_temp.check_portal((select total_people = 0 from public.get_activity_attendance_summary(current_setting('app.capacity_surf')::uuid)),
  'removing a member frees their activity places');
select set_config('app.capacity_reinvite', token, true)
  from public.prepare_named_camp_invite(current_setting('app.capacity_event')::uuid, 'second-owner@example.test',
    'participant', 'Jonas', 'Jonaitis');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000004', true);
select public.accept_camp_invite(current_setting('app.capacity_reinvite'));
select pg_temp.check_portal((select status = 'not_going' and available_places = 2
  from public.get_my_activity_booking(current_setting('app.capacity_surf')::uuid)), 'rejoining does not reclaim old activity places');

-- A single event setup can save zero or multiple independently limited activities.
select set_config('app.setup_event', '21000000-0000-4000-8000-000000000006', true);
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select pg_temp.check_denied($sql$select public.create_camp_with_activities(current_setting('app.setup_event')::uuid,
  'Klaidingas piknikas', '2027-07-01', '2027-07-02', 16,
  '[{"id":"31000000-0000-4000-8000-000000000007","title":"Baseinas","starts_local":"2027-07-01T10:00","ends_local":"2027-07-01T11:00","participant_limit":4},
    {"id":"31000000-0000-4000-8000-000000000008","title":"Žaidimai","starts_local":"2027-07-03T11:00","ends_local":"2027-07-03T12:00"}]')$sql$,
  'an invalid second activity rolls back event creation as well');
select pg_temp.check_portal((select count(*) = 0 from public.camps where id = current_setting('app.setup_event')::uuid),
  'a failed setup cannot leave an empty event');
select set_config('app.setup_activities',
  '[{"id":"31000000-0000-4000-8000-000000000007","title":"Baseinas","starts_local":"2027-07-01T10:00","ends_local":"2027-07-01T11:00","participant_limit":4},
    {"id":"31000000-0000-4000-8000-000000000008","title":"Žaidimai","starts_local":"2027-07-02T11:00","ends_local":"2027-07-02T12:00"}]', true);
select public.create_camp_with_activities(current_setting('app.setup_event')::uuid, 'Piknikas su veiklomis',
  '2027-07-01', '2027-07-02', 16, current_setting('app.setup_activities')::jsonb);
select public.create_camp_with_activities(current_setting('app.setup_event')::uuid, 'Piknikas su veiklomis',
  '2027-07-01', '2027-07-02', 16, current_setting('app.setup_activities')::jsonb);
select pg_temp.check_portal((select count(*) = 2 and count(*) filter (where participant_limit = 4) = 1
  and count(*) filter (where participant_limit is null) = 1 from public.list_my_event_activities(current_setting('app.setup_event')::uuid)),
  'retrying setup preserves both activities and their distinct limits');
select set_config('app.setup_invite', invite_code, true) from public.camps where id = current_setting('app.setup_event')::uuid;
select public.create_camp_with_activities('21000000-0000-4000-8000-000000000007', 'Tik susitikimas',
  '2027-07-01', '2027-07-01', null, '[]');
select pg_temp.check_portal((select count(*) = 0
  from public.list_my_event_activities('21000000-0000-4000-8000-000000000007')), 'activities are optional');

select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000003', true);
select pg_temp.check_portal((select count(*) = 0 from public.list_my_event_activities(current_setting('app.setup_event')::uuid)),
  'a nonmember cannot read the activity list');
select public.join_camp(current_setting('app.setup_invite'));
select public.save_my_event_registration(current_setting('app.setup_event')::uuid, 'going', 2, array[8, 12, 16]);
select public.save_my_activity_selection('31000000-0000-4000-8000-000000000007', 'going', '{}', array[2,3]);
select pg_temp.check_portal((select booked_people = 2 and available_places = 4
  from public.list_my_event_activities(current_setting('app.setup_event')::uuid) where title = 'Baseinas'),
  'a participant can see their reservation and the activity capacity');
select set_config('request.jwt.claim.sub', '11000000-0000-4000-8000-000000000001', true);
select pg_temp.check_portal((select booked_people = 0 and available_places = 2
  from public.list_my_event_activities(current_setting('app.setup_event')::uuid) where title = 'Baseinas'),
  'the second membership only sees its own reservation and available places');

rollback;
