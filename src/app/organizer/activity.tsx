import { uuid } from 'expo';
import { launchImageLibraryAsync } from 'expo-image-picker';
import type { ImagePickerAsset } from 'expo-image-picker';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, StyleSheet } from 'react-native';

import { ActivityFormFields } from '@/components/activity-form-fields';
import { CampAction, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { getActivityInput } from '@/lib/activity-form-values';
import { resolveActivityPhotos, uploadActivityPhoto } from '@/lib/activity-photos';
import { isCampDate, toDayKey, toTimeInput } from '@/lib/format';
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
  const [values, setValues] = useState(() => ({
    title: activity?.title ?? '',
    location: activity?.location ?? '',
    description: activity?.description ?? '',
    limit: activity?.participant_limit?.toString() ?? '',
    day: activity ? toDayKey(activity.starts_at)
      : (day && isCampDate(day) && day >= camp.starts_on && day <= camp.ends_on ? day : camp.starts_on),
    endDay: activity?.ends_at && toDayKey(activity.ends_at) !== toDayKey(activity.starts_at)
      ? toDayKey(activity.ends_at) : null,
    startTime: activity ? toTimeInput(activity.starts_at) : '09:00',
    endTime: activity?.ends_at ? toTimeInput(activity.ends_at) : '',
  }));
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

  function finish() {
    if (fromEventSetup) router.dismissTo('/event');
    else if (router.canGoBack()) router.back();
    else router.replace('/event');
  }

  async function save(addAnother = false) {
    if (saving) return;
    setSaving(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const input = getActivityInput(values, camp.starts_on, camp.ends_on, Boolean(activity));
      let image = original;
      if (photo) {
        image = photo.path ?? await uploadActivityPhoto(camp.id, photo.asset);
        if (!photo.path) setPhoto({ ...photo, path: image });
      }
      const { error } = await supabase.rpc('save_camp_activity_with_capacity', {
        p_camp_id: camp.id, p_activity_id: id, p_title: input.title, p_location: input.location,
        p_description: input.description, p_starts_local: input.starts_local, p_ends_local: input.ends_local,
        p_image_url: image, p_participant_limit: input.participant_limit,
      });
      if (error) throw error;
      if (addAnother && onAddAnother) onAddAnother(values.day.trim());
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
      <ActivityFormFields value={values} onChange={setValues} eventStart={camp.starts_on} eventEnd={camp.ends_on} editable={!saving} />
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

const styles = StyleSheet.create({
  photo: { width: '100%', height: 150, borderRadius: 12, backgroundColor: '#e5e7eb' },
});
