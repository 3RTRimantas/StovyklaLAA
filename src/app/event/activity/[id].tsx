import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActivityAttendance } from '@/components/activity-attendance';
import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { resolveActivityPhotos } from '@/lib/activity-photos';
import { formatTimeRange } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, ActivityRegistration, ParticipationStatus } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

interface RegistrationDraft {
  adultCount: number;
  childAges: string[];
}

interface ActivityLoad {
  refresh: number;
  detail?: { activity: Activity; image?: string } | null;
  error?: boolean;
}

export default function ActivityDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, loading } = useSession();
  if (loading) return <ActivityIndicator size="large" color="#2f6f4f" />;
  if (!session) return <Redirect href="/login" />;
  if (typeof id !== 'string') return <Redirect href="/event" />;
  return <ActivityDetail key={`${session.user.id}:${id}`} activityId={id} />;
}

function ActivityDetail({ activityId }: { activityId: string }) {
  const router = useRouter();
  const { camp, role } = useSession();
  const [loaded, setLoaded] = useState<ActivityLoad>();
  const [refresh, setRefresh] = useState(0);
  const [registration, setRegistration] = useState<ActivityRegistration | null>(null);
  const [draft, setDraft] = useState<RegistrationDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attendanceRevision, setAttendanceRevision] = useState(0);
  const registrationVersion = useRef(0);
  const detail = loaded?.detail;
  const loadError = loaded?.refresh === refresh && loaded.error;

  useFocusEffect(useCallback(() => {
    let active = true;
    const version = registrationVersion.current;
    async function load() {
      try {
        const [activityResult, registrationResult] = await Promise.all([
          supabase.from('activities')
            .select('id, camp_id, title, location, starts_at, ends_at, description, image_url')
            .eq('id', activityId).maybeSingle(),
          supabase.rpc('get_my_activity_registration', { p_activity_id: activityId }).maybeSingle(),
        ]);
        if (activityResult.error || registrationResult.error) throw activityResult.error ?? registrationResult.error;
        const activity = activityResult.data as Activity | null;
        const photo = activity?.image_url;
        const images = await resolveActivityPhotos([photo ?? null]);
        if (!active) return;

        setLoaded({ refresh, detail: activity ? { activity, image: photo ? images.get(photo) : undefined } : null });
        if (version === registrationVersion.current) {
          setRegistration(registrationResult.data as ActivityRegistration | null);
        }
      } catch {
        if (active) setLoaded((current) => ({ refresh, detail: current?.detail, error: true }));
      }
    }
    void load();
    return () => { active = false; };
  }, [activityId, refresh]));

  async function save(status: ParticipationStatus) {
    if (saving) return;
    let adultCount = 0;
    let childAges: number[] = [];
    if (status === 'going') {
      if (!draft || draft.adultCount + draft.childAges.length === 0) {
        setError('Nurodyk bent vieną dalyvį.');
        return;
      }
      const ages = draft.childAges.map((age) => age.trim());
      if (ages.some((age) => !/^\d{1,2}$/.test(age) || Number(age) > 17)) {
        setError('Įvesk kiekvieno vaiko amžių nuo 0 iki 17 metų.');
        return;
      }
      adultCount = draft.adultCount;
      childAges = ages.map(Number);
    }

    registrationVersion.current++;
    setSaving(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const { data, error } = await supabase.rpc('save_my_activity_registration', {
        p_activity_id: activityId,
        p_status: status,
        p_adult_count: adultCount,
        p_child_ages: childAges,
      }).single();
      if (error) throw error;
      setRegistration(data as ActivityRegistration);
      setDraft(null);
      setAttendanceRevision((value) => value + 1);
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti dalyvavimo. Bandyk dar kartą.'));
    } finally {
      setSaving(false);
    }
  }

  if (detail === undefined && !loadError) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2f6f4f" />
      </View>
    );
  }
  if (!detail) {
    return (
      <CampForm title={loadError ? 'Nepavyko įkelti veiklos' : 'Veikla nerasta'}>
        {loadError && <CampAction onPress={() => setRefresh((value) => value + 1)}>Bandyti dar kartą</CampAction>}
      </CampForm>
    );
  }

  const { activity, image } = detail;
  const canOrganize = role === 'organizer' && camp?.id === activity.camp_id;
  const goingSelected = draft !== null || registration?.status === 'going';
  const notGoingSelected = !draft && registration?.status === 'not_going';

  function editRegistration() {
    setError(null);
    setDraft({
      adultCount: registration?.adult_count ?? (registration?.status === 'going' ? 0 : 1),
      childAges: registration?.child_ages?.map(String) ?? [],
    });
  }

  return (
    <CampForm
      title={activity.title}
      footer={draft && (
        <>
          {error && <CampMessage error>{error}</CampMessage>}
          <CampAction disabled={saving} onPress={() => void save('going')}>
            {saving ? 'Saugoma…' : 'Išsaugoti dalyvavimą'}
          </CampAction>
        </>
      )}
    >
      {image && <Image source={{ uri: image }} style={styles.image} />}
      <Text style={styles.time}>{formatTimeRange(activity)}</Text>
      {activity.location && <Text style={styles.description}>{activity.location}</Text>}
      {activity.description && <Text style={styles.description}>{activity.description}</Text>}
      {canOrganize && (
        <CampAction secondary onPress={() => router.push({ pathname: '/organizer/activity', params: { id: activity.id } })}>
          Redaguoti veiklą
        </CampAction>
      )}
      {loadError && (
        <>
          <CampMessage error>Nepavyko atnaujinti veiklos duomenų.</CampMessage>
          <CampAction secondary onPress={() => setRefresh((value) => value + 1)}>Atnaujinti</CampAction>
        </>
      )}

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.title}>Dalyvavimas</Text>
        <View style={styles.toggleRow}>
          <ParticipationOption label="Dalyvausiu" selected={goingSelected} disabled={saving}
            onPress={() => { if (!draft) editRegistration(); }} />
          <ParticipationOption label="Nedalyvausiu" selected={notGoingSelected} disabled={saving}
            onPress={() => void save('not_going')} />
        </View>

        {registration?.status === 'going' && registration.adult_count === null && (
          <CampMessage>{`Anksčiau nurodytas bendras dalyvių skaičius ${registration.people_count}. Patikslink, kiek suaugusiųjų ir vaikų dalyvaus.`}</CampMessage>
        )}
        {!draft && registration?.status === 'going' && registration.adult_count !== null && (
          <CampMessage>{`Suaugusieji ${registration.adult_count} · Vaikai ${registration.child_ages?.length ?? 0}`}</CampMessage>
        )}
        {!draft && error && <CampMessage error>{error}</CampMessage>}

        {draft && (
          <>
            <CountStepper label="Suaugusieji" group="suaugusiųjų" value={draft.adultCount} disabled={saving}
              onDecrease={() => setDraft((current) => current && ({ ...current, adultCount: Math.max(0, current.adultCount - 1) }))}
              onIncrease={() => setDraft((current) => current && ({ ...current, adultCount: current.adultCount + 1 }))} />
            <CountStepper label="Vaikai" group="vaikų" value={draft.childAges.length} disabled={saving}
              onDecrease={() => setDraft((current) => current && ({ ...current, childAges: current.childAges.slice(0, -1) }))}
              onIncrease={() => setDraft((current) => current && ({ ...current, childAges: [...current.childAges, ''] }))} />
            {draft.childAges.map((age, index) => (
              <CampField key={index} label={`Vaiko ${index + 1} amžius (0–17 m.)`} value={age}
                inputMode="numeric" editable={!saving}
                onChangeText={(text) => setDraft((current) => current && ({
                  ...current,
                  childAges: current.childAges.map((value, position) => position === index ? text : value),
                }))} />
            ))}
            <CampAction secondary disabled={saving} onPress={() => { setDraft(null); setError(null); }}>
              Atšaukti keitimą
            </CampAction>
          </>
        )}
      </View>

      {canOrganize && <ActivityAttendance activityId={activity.id} revision={attendanceRevision} />}
    </CampForm>
  );
}

function ParticipationOption({ label, selected, disabled, onPress }: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled}
      onPress={onPress} style={[styles.toggle, selected && styles.toggleActive]}>
      <Text style={[styles.toggleText, selected && styles.toggleTextActive]}>{label}</Text>
    </Pressable>
  );
}

function CountStepper({ label, group, value, disabled, onDecrease, onIncrease }: {
  label: string;
  group: string;
  value: number;
  disabled: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <View style={styles.peopleRow}>
      <Text style={styles.peopleLabel}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Mažinti ${group} skaičių`}
        style={styles.stepper} onPress={onDecrease} disabled={disabled || value === 0}>
        <Text style={styles.stepperText}>−</Text>
      </Pressable>
      <Text style={styles.peopleCount}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Didinti ${group} skaičių`}
        style={styles.stepper} onPress={onIncrease} disabled={disabled}>
        <Text style={styles.stepperText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f7f7f8' },
  image: { width: '100%', height: 180, borderRadius: 14 },
  time: { fontSize: 15, fontWeight: '700', color: '#2f6f4f' },
  description: { fontSize: 15, lineHeight: 22, color: '#374151' },
  section: { gap: 10, paddingVertical: 6 },
  title: { color: '#1c1c1e', fontSize: 18, fontWeight: '700' },
  toggleRow: { flexDirection: 'row', gap: 10 },
  toggle: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: '#d1d5db',
    borderRadius: 10, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center' },
  toggleActive: { backgroundColor: '#2f6f4f', borderColor: '#2f6f4f' },
  toggleText: { color: '#374151', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  toggleTextActive: { color: '#fff' },
  peopleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  peopleLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: '#1c1c1e' },
  stepper: { minWidth: 44, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: '#cbd8d0',
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  stepperText: { fontSize: 20, fontWeight: '600', color: '#2f6f4f' },
  peopleCount: { minWidth: 30, textAlign: 'center', color: '#1c1c1e', fontSize: 17, fontWeight: '700' },
});
