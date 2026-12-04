import { uuid } from 'expo';
import { launchImageLibraryAsync } from 'expo-image-picker';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { resolveActivityPhotos, uploadActivityPhoto } from '@/lib/activity-photos';
import { isCampDate, toDayKey, toTimeInput } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export default function ActivityEditorScreen() {
  const { id, day } = useLocalSearchParams<{ id?: string; day?: string }>();
  const { camp, role, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (role !== 'organizer' || !camp) return <Redirect href="/" />;
  return id ? <LoadActivity key={`${camp.id}:${id}`} id={id} camp={camp} /> :
    <ActivityEditor key={camp.id} camp={camp} day={day} />;
}

function LoadActivity({ id, camp }: { id: string; camp: Camp }) {
  const [activity, setActivity] = useState<Activity | null>();
  useEffect(() => {
    let active = true;
    void supabase.from('activities')
      .select('id, camp_id, title, location, starts_at, ends_at, description, image_url')
      .eq('camp_id', camp.id).eq('id', id).maybeSingle().then(({ data, error }) => {
        if (active) setActivity(error ? null : data);
      });
    return () => { active = false; };
  }, [camp.id, id]);

  if (activity === undefined) return <ActivityIndicator />;
  if (!activity) return <CampForm title="Redaguoti veiklą"><CampMessage error>Veikla nerasta.</CampMessage></CampForm>;
  return <ActivityEditor camp={camp} activity={activity} />;
}

function ActivityEditor({ camp, activity, day }: { camp: Camp; activity?: Activity; day?: string }) {
  const router = useRouter();
  const [id] = useState(() => activity?.id ?? uuid.v4());
  const [title, setTitle] = useState(activity?.title ?? '');
  const [location, setLocation] = useState(activity?.location ?? '');
  const [description, setDescription] = useState(activity?.description ?? '');
  const [startDay, setStartDay] = useState(activity ? toDayKey(activity.starts_at) :
    (day && isCampDate(day) && day >= camp.starts_on && day <= camp.ends_on ? day : camp.starts_on));
  const [endDay, setEndDay] = useState(activity?.ends_at && toDayKey(activity.ends_at) !== toDayKey(activity.starts_at)
    ? toDayKey(activity.ends_at) : '');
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

  async function save() {
    const startsOn = startDay.trim();
    const endsOn = endDay.trim() || startsOn;
    const startsTime = startTime.trim();
    const endsTime = endTime.trim();
    if (!title.trim() || !isCampDate(startsOn) || !isCampDate(endsOn) || !timePattern.test(startsTime)
      || (endsTime ? !timePattern.test(endsTime) : !activity || Boolean(endDay.trim()))) {
      setError('Įveskite pavadinimą, datą (YYYY-MM-DD) ir laiką (HH:mm).');
      return;
    }
    const startsLocal = `${startsOn}T${startsTime}:00`;
    const endsLocal = endsTime ? `${endsOn}T${endsTime}:00` : null;
    const lastMidnight = new Date(`${camp.ends_on}T00:00:00Z`);
    lastMidnight.setUTCDate(lastMidnight.getUTCDate() + 1);
    const lastEnd = lastMidnight.toISOString().slice(0, 10) + 'T00:00:00';
    if (startsOn < camp.starts_on || startsOn > camp.ends_on ||
      (endsLocal && (endsLocal <= startsLocal || endsLocal > lastEnd))) {
      setError('Veikla turi vykti stovyklos datų ribose, o pabaiga turi būti vėliau už pradžią.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let image = original;
      if (photo) {
        image = photo.path ?? await uploadActivityPhoto(camp.id, photo.asset);
        if (!photo.path) setPhoto({ ...photo, path: image });
      }
      const { error } = await supabase.rpc('save_camp_activity', {
        p_camp_id: camp.id, p_activity_id: id, p_title: title.trim(), p_location: location.trim(),
        p_description: description.trim(), p_starts_local: startsLocal, p_ends_local: endsLocal, p_image_url: image,
      });
      if (error) throw error;
      if (router.canGoBack()) router.back();
      else router.replace('/camp');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti veiklos.'));
    } finally {
      setSaving(false);
    }
  }

  const preview = photo?.asset.uri ?? (original ? originalPreview : undefined);
  return (
    <CampForm title={activity ? 'Redaguoti veiklą' : 'Nauja veikla'}>
      <CampMessage>{`Stovyklos datos ${camp.starts_on} – ${camp.ends_on}. Laikas pagal Lietuvą.`}</CampMessage>
      <CampField label="Pavadinimas" value={title} onChangeText={setTitle} maxLength={100} editable={!saving} />
      <CampField label="Vieta" value={location} onChangeText={setLocation} maxLength={120} editable={!saving} />
      <CampField label="Data (YYYY-MM-DD)" value={startDay} onChangeText={setStartDay} maxLength={10} editable={!saving} />
      <CampField label="Pradžia (HH:mm)" value={startTime} onChangeText={setStartTime} maxLength={5} editable={!saving} />
      <CampField label="Pabaiga (HH:mm)" value={endTime} onChangeText={setEndTime} maxLength={5} editable={!saving} />
      <CampField label="Pabaigos data, jei kita diena" value={endDay} onChangeText={setEndDay} placeholder="YYYY-MM-DD" maxLength={10} editable={!saving} />
      <CampField label="Aprašymas" value={description} onChangeText={setDescription} multiline maxLength={1500} editable={!saving} />
      {preview && <Image accessibilityLabel="Veiklos nuotraukos peržiūra" source={{ uri: preview }} style={styles.photo} />}
      <CampAction secondary disabled={saving} onPress={pickPhoto}>{photo || original ? 'Keisti nuotrauką' : 'Pridėti nuotrauką'}</CampAction>
      {(photo || original) && (
        <CampAction secondary disabled={saving} onPress={() => { setPhoto(null); setOriginal(null); }}>Pašalinti nuotrauką</CampAction>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
      <CampAction disabled={saving} onPress={save}>{saving ? 'Saugoma…' : 'Išsaugoti veiklą'}</CampAction>
    </CampForm>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', height: 150, borderRadius: 12, backgroundColor: '#e5e7eb' },
});
