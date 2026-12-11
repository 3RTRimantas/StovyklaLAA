begin;

alter table public.invites add column email_send_claim uuid;

-- SMTP does not deduplicate retries. Only one request may send an invitation.
create function public.claim_camp_invite_smtp_delivery(p_id uuid, p_claim uuid)
returns boolean language sql security definer set search_path = ''
as $$
  with claimed as (
    update public.invites set email_send_claim = p_claim
    where id = p_id and p_claim is not null and email_send_claim is null
      and email_sent_at is null and used_by is null and expires_at > now()
    returning 1
  )
  select exists (select 1 from claimed);
$$;

-- Release only on a verified rejection. Keep the claim if SMTP acceptance
-- could not be determined, so retrying the import does not send a duplicate.
create function public.finish_camp_invite_smtp_delivery(p_id uuid, p_claim uuid, p_sent boolean)
returns boolean language sql security definer set search_path = ''
as $$
  with finished as (
    update public.invites
    set email_send_claim = null,
        email_sent_at = case when p_sent then now() else null end
    where id = p_id and email_send_claim = p_claim and p_sent is not null
      and email_sent_at is null
    returning 1
  )
  select exists (select 1 from finished);
$$;

revoke all on function public.claim_camp_invite_smtp_delivery(uuid, uuid),
  public.finish_camp_invite_smtp_delivery(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_camp_invite_smtp_delivery(uuid, uuid),
  public.finish_camp_invite_smtp_delivery(uuid, uuid, boolean) to service_role;

commit;
