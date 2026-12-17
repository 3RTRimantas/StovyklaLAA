import { addDays, format, parseISO } from 'date-fns';
import { uuid } from 'expo';
import { launchImageLibraryAsync } from 'expo-image-picker';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, StyleSheet, View } from 'react-native';

import { CampDateField } from '@/components/camp-date-field';
import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { CapacityField, parseParticipantLimit } from '@/components/registration-capacity';
import { resolveActivityPhotos, uploadActivityPhoto } from '@/lib/activity-photos';
import { isCampDate, normalizeTimeInput, toDayKey, toTimeInput } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function ActivityEditorScreen() {
  const { id, day, setup } = useLocalSearchParams<{ id?: string; day?: string; setup?: string }>();
  const { camp, role, loading } = useSession();
  const [next, setNext] = useState<{ campId: string; saved: number; day: string }>();
  if (loading) return <ActivityIndicator />;
  if (role !== 'organizer' || !camp) return <Redirect href="/" />;
  if (id) return <LoadActivity key={`${camp.id}:${id}`} id={id} camp={camp} />;

  const previous = next?.campId === camp.id ? next : undefined;
  return (
    <ActivityEditor
      key={`${camp.id}:${previous?.saved ?? 0}`}
      camp={camp}
      day={previous?.day ?? day}
      fromEventSetup={setup === '1'}
      savedPrevious={!!previous}
      onAddAnother={(date) => setNext({ campId: camp.id, day: date, saved: (previous?.saved ?? 0) + 1 })}
    />
  );
}

function LoadActivity({ id, camp }: { id: string; camp: Camp }) {
  const [activity, setActivity] = useState<Activity | null>();
  useEffect(() => {
    let active = true;
    void supabase.from('activities')
      .select('id, camp_id, title, location, starts_at, ends_at, description, image_url, participant_limit')
      .eq('camp_id', camp.id).eq('id', id).maybeSingle().then(({ data, error }) => {
        if (active) setActivity(error ? null : data);
      });
    return () => { active = false; };
  }, [camp.id, id]);

  if (activity === undefined) return <ActivityIndicator />;
  if (!activity) return <CampForm title="Redaguoti veiklą"><CampMessage error>Veikla nerasta.</CampMessage></CampForm>;
  return <ActivityEditor camp={camp} activity={activity} />;
}

function ActivityEditor({ camp, activity, day, fromEventSetup, savedPrevious, onAddAnother }: {
  camp: Camp;
  activity?: Activity;
  day?: string;
  fromEventSetup?: boolean;
  savedPrevious?: boolean;
  onAddAnother?: (day: string) => void;
}) {
  const router = useRouter();
  const [id] = useState(() => activity?.id ?? uuid.v4());
  const [title, setTitle] = useState(activity?.title ?? '');
  const [location, setLocation] = useState(activity?.location ?? '');
  const [description, setDescription] = useState(activity?.description ?? '');
  const [limit, setLimit] = useState(activity?.participant_limit?.toString() ?? '');
  const [startDay, setStartDay] = useState(activity ? toDayKey(activity.starts_at) :
    (day && isCampDate(day) && day >= camp.starts_on && day <= camp.ends_on ? day : camp.starts_on));
  const [endOverride, setEndOverride] = useState(activity?.ends_at && toDayKey(activity.ends_at) !== toDayKey(activity.starts_at)
    ? toDayKey(activity.ends_at) : null);
  const endDay = endOverride ?? startDay;
  const lastEndDay = format(addDays(parseISO(camp.ends_on), 1), 'yyyy-MM-dd');
  const [startTime, setStartTime] = useState(activity ? toTimeInput(activity.starts_at) : '09:00');
  const [endTime, setEndTime] = useState(activity?.ends_at ? toTimeInput(activity.ends_at) : '');
  const [original, setOriginal] = useState(activity?.image_url ?? null);
  const [originalPreview, setOriginalPreview] = useState<string>();
  const [photo, setPhoto] = useState<{ asset: ImagePickerAsset; path?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!original) return;
    let active = true;
    void resolveActivityPhotos([original]).then((photos) => {
      if (active) setOriginalPreview(photos.get(original));
    });
    return () => { active = false; };
  }, [original]);

  async function pickPhoto() {
    try {
      const { canceled, assets } = await launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.75 });
      if (!canceled && assets[0]) {
        setPhoto({ asset: assets[0] });
        setError(null);
      }
    } catch {
      setError('Nepavyko atverti nuotraukų galerijos.');
    }
  }

  function changeStartDay(date: string) {
    setStartDay(date);
    if (endOverride && isCampDate(date) && isCampDate(endOverride) && endOverride <= date) {
      setEndOverride(null);
    }
  }

  function finish() {
    if (fromEventSetup) router.dismissTo('/event');
    else if (router.canGoBack()) router.back();
    else router.replace('/event');
  }

  async function save(addAnother = false) {
    if (saving) return;
    const startsOn = startDay.trim();
    const endsOn = endDay.trim() || startsOn;
    const startsTime = normalizeTimeInput(startTime);
    const endsTime = normalizeTimeInput(endTime);
    if (!title.trim() || !isCampDate(startsOn) || !isCampDate(endsOn)) {
      setError('Įveskite veiklos pavadinimą ir datas formatu YYYY-MM-DD.');
      return;
    }
    if (!startsTime || (!endsTime && (endTime.trim() || !activity || endsOn !== startsOn))) {
      setError('Patikrinkite laiką. Galite įvesti 9, 930 arba 09:30.');
      return;
    }
    const startsLocal = `${startsOn}T${startsTime}:00`;
    const endsLocal = endsTime ? `${endsOn}T${endsTime}:00` : null;
    const lastEnd = lastEndDay + 'T00:00:00';
    if (startsOn < camp.starts_on || startsOn > camp.ends_on ||
      (endsLocal && (endsLocal <= startsLocal || endsLocal > lastEnd))) {
      setError('Veikla turi vykti renginio datomis, o jos pabaiga turi būti vėliau už pradžią.');
      return;
    }
    setSaving(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const participantLimit = parseParticipantLimit(limit);
      let image = original;
      if (photo) {
        image = photo.path ?? await uploadActivityPhoto(camp.id, photo.asset);
        if (!photo.path) setPhoto({ ...photo, path: image });
      }
      const { error } = await supabase.rpc('save_camp_activity_with_capacity', {
        p_camp_id: camp.id, p_activity_id: id, p_title: title.trim(), p_location: location.trim(),
        p_description: description.trim(), p_starts_local: startsLocal, p_ends_local: endsLocal, p_image_url: image,
        p_participant_limit: participantLimit,
      });
      if (error) throw error;
      if (addAnother && onAddAnother) onAddAnother(startsOn);
      else finish();
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti veiklos.'));
    } finally {
      setSaving(false);
    }
  }

  const preview = photo?.asset.uri ?? (original ? originalPreview : undefined);
  return (
    <CampForm title={activity ? 'Redaguoti veiklą' : 'Nauja veikla'} onBack={fromEventSetup ? finish : undefined}>
      <CampMessage>{`${camp.name} · ${camp.starts_on} – ${camp.ends_on}. Laikas pagal Lietuvą.`}</CampMessage>
      {savedPrevious && <CampMessage>Veikla išsaugota. Gali pridėti kitą.</CampMessage>}
      <CampField label="Pavadinimas" value={title} onChangeText={setTitle} maxLength={100} editable={!saving} />
      <CampField label="Vieta" value={location} onChangeText={setLocation} maxLength={120} editable={!saving} />
      <CampDateField label="Pradžios data" value={startDay} onChange={changeStartDay}
        minimum={camp.starts_on} maximum={camp.ends_on} editable={!saving} />
      <View style={styles.timeRow}>
        <TimeField label="Pradžia" value={startTime} onChangeText={setStartTime} editable={!saving} />
        <TimeField label="Pabaiga" value={endTime} onChangeText={setEndTime} editable={!saving} />
      </View>
      <CampMessage>Įveskite, pvz., 9 arba 930.</CampMessage>
      <CampDateField label="Pabaigos data" value={endDay} onChange={(date) => setEndOverride(date === startDay ? null : date)}
        minimum={startDay} maximum={lastEndDay} editable={!saving} />
      <CampField label="Aprašymas" value={description} onChangeText={setDescription} multiline maxLength={1500} editable={!saving} />
      <CapacityField value={limit} onChange={setLimit} editable={!saving} />
      {preview && <Image accessibilityLabel="Veiklos nuotraukos peržiūra" source={{ uri: preview }} style={styles.photo} />}
      <CampAction secondary disabled={saving} onPress={pickPhoto}>{photo || original ? 'Keisti nuotrauką' : 'Pridėti nuotrauką'}</CampAction>
      {(photo || original) && (
        <CampAction secondary disabled={saving} onPress={() => { setPhoto(null); setOriginal(null); }}>Pašalinti nuotrauką</CampAction>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
      <CampAction disabled={saving} onPress={() => void save()}>{saving ? 'Saugoma…' : 'Išsaugoti veiklą'}</CampAction>
      {onAddAnother && (
        <CampAction secondary disabled={saving} onPress={() => void save(true)}>
          Išsaugoti ir pridėti kitą veiklą
        </CampAction>
      )}
    </CampForm>
  );
}

function TimeField({ label, value, onChangeText, editable }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  editable: boolean;
}) {
  return (
    <View style={styles.timeColumn}>
      <CampField
        label={label}
        value={value}
        onChangeText={onChangeText}
        onBlur={() => {
          const normalized = normalizeTimeInput(value);
          if (normalized && normalized !== value) onChangeText(normalized);
        }}
        inputMode="numeric"
        selectTextOnFocus
        placeholder="09:30"
        editable={editable}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', height: 150, borderRadius: 12, backgroundColor: '#e5e7eb' },
  timeRow: { flexDirection: 'row', gap: 10 },
  timeColumn: { flex: 1 },
});
