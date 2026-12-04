-- Grant the Data API access needed by the camper app. Existing RLS policies govern rows.
grant select on table public.camps, public.camp_members, public.activities, public.participation to authenticated;
grant insert, update on table public.participation to authenticated;
