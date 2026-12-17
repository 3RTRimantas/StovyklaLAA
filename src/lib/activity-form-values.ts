import { addDays, format, parseISO } from 'date-fns';

import { isCampDate, normalizeTimeInput } from '@/lib/format';
import { parseParticipantLimit } from '@/lib/registration-capacity';

export interface ActivityFormValues {
  title: string;
  location: string;
  description: string;
  day: string;
  endDay: string | null;
  startTime: string;
  endTime: string;
  limit: string;
}

export function getActivityInput(values: ActivityFormValues, eventStart: string, eventEnd: string, allowMissingEnd: boolean) {
  const startsOn = values.day.trim();
  const endsOn = values.endDay?.trim() || startsOn;
  const startsTime = normalizeTimeInput(values.startTime);
  const endsTime = normalizeTimeInput(values.endTime);
  if (!values.title.trim() || !isCampDate(startsOn) || !isCampDate(endsOn)) {
    throw new Error('Įveskite veiklos pavadinimą ir datas formatu YYYY-MM-DD.');
  }
  if (!startsTime || (!endsTime && (values.endTime.trim() || !allowMissingEnd || endsOn !== startsOn))) {
    throw new Error('Patikrinkite veiklos laiką. Galite įvesti 9, 930 arba 09:30.');
  }
  const startsLocal = `${startsOn}T${startsTime}:00`;
  const endsLocal = endsTime ? `${endsOn}T${endsTime}:00` : null;
  const lastEnd = format(addDays(parseISO(eventEnd), 1), 'yyyy-MM-dd') + 'T00:00:00';
  if (startsOn < eventStart || startsOn > eventEnd || (endsLocal && (endsLocal <= startsLocal || endsLocal > lastEnd))) {
    throw new Error('Veikla turi vykti renginio datomis, o jos pabaiga turi būti vėliau už pradžią.');
  }
  return {
    title: values.title.trim(),
    location: values.location.trim(),
    description: values.description.trim(),
    starts_local: startsLocal,
    ends_local: endsLocal,
    participant_limit: parseParticipantLimit(values.limit),
  };
}
