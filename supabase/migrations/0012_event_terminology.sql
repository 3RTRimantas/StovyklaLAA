begin;

-- Update displayed errors in the deployed functions while preserving their logic and grants.
do $$
declare
  routine regprocedure;
  definition text;
  wording record;
begin
  foreach routine in array array[
    'public.save_camp(uuid, boolean, text, date, date)'::regprocedure,
    'public.save_camp_activity(uuid, uuid, text, text, text, timestamp, timestamp, text)'::regprocedure,
    'public.create_camp_invite(uuid, text, text)'::regprocedure,
    'public.list_camp_members(uuid)'::regprocedure,
    'public.get_activity_attendance_summary(uuid)'::regprocedure,
    'public.list_activity_registrations(uuid)'::regprocedure
  ]
  loop
    definition := pg_get_functiondef(routine);
    for wording in
      select * from (values
        ('Ši stovykla jums nepriskirta.', 'Šis renginys jums nepriskirtas.'),
        ('šiai stovyklai', 'šiam renginiui'),
        ('šios stovyklos', 'šio renginio'),
        ('stovyklos pavadinimą', 'renginio pavadinimą'),
        ('naujas stovyklos datas', 'naujas renginio datas'),
        ('Veikla turi vykti stovyklos datų ribose.', 'Veikla turi vykti renginio datomis.'),
        ('gali kviesti stovyklos kūrėjas', 'gali kviesti renginio kūrėjas')
      ) as terms(previous_text, new_text)
    loop
      definition := replace(definition, wording.previous_text, wording.new_text);
    end loop;
    execute definition;
  end loop;
end;
$$;

commit;
