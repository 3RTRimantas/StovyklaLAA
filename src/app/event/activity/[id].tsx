import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { AttendanceSummary } from '@/components/activity-attendance';
import { CampAction, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { availablePlacesLabel } from '@/components/registration-capacity';
import { resolveActivityPhotos } from '@/lib/activity-photos';
import { formatTimeRange } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, ActivityBooking, EventRegistration, ParticipationStatus } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

interface Selection {
  adults: number[];
  children: number[];
}

interface ActivityDetailData {
  activity: Activity;
  booking: ActivityBooking;
  eventRegistration: EventRegistration;
  image?: string;
}

export default function ActivityDetailScreen() {
  const { id, intent } = useLocalSearchParams<{ id: string; intent?: string }>();
  const { session, loading } = useSession();
  if (loading) return <ActivityIndicator size="large" color="#2f6f4f" />;
  if (!session) return <Redirect href="/login" />;
  if (typeof id !== 'string') return <Redirect href="/event" />;
  return <ActivityDetail key={`${session.user.id}:${id}`} activityId={id} startSelecting={intent === 'select'} />;
}

function ActivityDetail({ activityId, startSelecting }: { activityId: string; startSelecting: boolean }) {
  const router = useRouter();
  const { camp, role } = useSession();
  const [detail, setDetail] = useState<ActivityDetailData | null>();
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<Selection | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [failedRefresh, setFailedRefresh] = useState<number>();
  const loadError = failedRefresh === refresh;
  const [attendanceRevision, setAttendanceRevision] = useState(0);
  const request = useRef(0);
  const openSelectionOnLoad = useRef(startSelecting);

  useFocusEffect(useCallback(() => {
    let active = true;
    const version = ++request.current;
    async function load() {
      try {
        const [activityResult, bookingResult] = await Promise.all([
          supabase.from('activities')
            .select('id, camp_id, title, location, starts_at, ends_at, description, image_url, participant_limit')
            .eq('id', activityId).maybeSingle(),
          supabase.rpc('get_my_activity_booking', { p_activity_id: activityId }).maybeSingle(),
        ]);
        if (activityResult.error || bookingResult.error) throw activityResult.error ?? bookingResult.error;
        const activity = activityResult.data;
        if (!activity || !bookingResult.data) {
          if (active && version === request.current) setDetail(null);
          return;
        }
        const [existingParty, images] = await Promise.all([
          supabase.rpc('get_my_event_registration', { p_camp_id: activity.camp_id }).single(),
          resolveActivityPhotos([activity.image_url]),
        ]);
        if (existingParty.error) throw existingParty.error;
        if (!active || version !== request.current) return;
        const booking = bookingResult.data as ActivityBooking;
        const eventRegistration = existingParty.data as EventRegistration;
        setDetail({
          activity,
          booking,
          eventRegistration,
          image: activity.image_url ? images.get(activity.image_url) : undefined,
        });
        if (eventRegistration.status !== 'going') setDraft(null);
        if (openSelectionOnLoad.current) {
          openSelectionOnLoad.current = false;
          if (eventRegistration.status === 'going' && booking.available_places !== 0) {
            setDraft({ adults: booking.adult_positions ?? [], children: booking.child_positions ?? [] });
          }
        }
        setFailedRefresh(undefined);
      } catch {
        if (active && version === request.current) setFailedRefresh(refresh);
      }
    }
    void load();
    return () => { active = false; };
  }, [activityId, refresh]));

  async function save(status: ParticipationStatus) {
    if (saving || !detail) return;
    const selection = status === 'going' ? draft : null;
    const total = selection ? selection.adults.length + selection.children.length : 0;
    if (status === 'going' && total === 0) {
      setError('Pasirink bent vieną dalyvį.');
      return;
    }
    if (detail.booking.available_places !== null && total > detail.booking.available_places) {
      setError('Veikloje tiek laisvų vietų nebėra.');
      return;
    }

    request.current++;
    setSaving(true);
    setError(undefined);
    try {
      const { error } = await supabase.rpc('save_my_activity_selection', {
        p_activity_id: activityId, p_status: status,
        p_adult_positions: selection?.adults ?? [], p_child_positions: selection?.children ?? [],
      });
      if (error) throw error;
      const ages = detail.eventRegistration.child_ages ?? [];
      setDetail({ ...detail, booking: { ...detail.booking, status, people_count: total,
        adult_count: selection?.adults.length ?? null,
        child_ages: selection?.children.map((position) => ages[position - 1]) ?? null,
        adult_positions: selection?.adults ?? null, child_positions: selection?.children ?? null } });
      setDraft(null);
      setAttendanceRevision((value) => value + 1);
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti dalyvavimo. Bandyk dar kartą.'));
    } finally {
      setSaving(false);
      setRefresh((value) => value + 1);
    }
  }

  if (detail === undefined && !loadError) return <ActivityIndicator size="large" color="#2f6f4f" />;
  if (!detail) {
    return (
      <CampForm title={loadError ? 'Nepavyko įkelti veiklos' : 'Veikla nerasta'}>
        {loadError && <CampAction onPress={() => setRefresh((value) => value + 1)}>Bandyti dar kartą</CampAction>}
      </CampForm>
    );
  }

  const { activity, booking, eventRegistration, image } = detail;
  const canOrganize = role === 'organizer' && camp?.id === activity.camp_id;
  const booked = booking.status === 'going' ? booking.people_count ?? 0 : 0;
  const adults = eventRegistration.adult_count ?? 0;
  const ages = eventRegistration.child_ages ?? [];
  const selectedSize = (draft?.adults.length ?? 0) + (draft?.children.length ?? 0);
  const limitReached = booking.available_places !== null && selectedSize >= booking.available_places;
  const exceedsLimit = booking.available_places !== null && selectedSize > booking.available_places;
  const hasParty = eventRegistration.status === 'going';

  function toggle(group: keyof Selection, position: number) {
    setError(undefined);
    setDraft((current) => {
      if (!current) return current;
      const positions = current[group];
      return { ...current, [group]: positions.includes(position)
        ? positions.filter((item) => item !== position) : [...positions, position] };
    });
  }

  return (
    <CampForm title={activity.title}>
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
        <Text accessibilityRole="header" style={styles.title}>Dalyvavimas veikloje</Text>
        <CampMessage>{availablePlacesLabel(booking.available_places, booked)}</CampMessage>
        {booked > 0 && (
          <CampMessage>{booking.adult_positions === null
            ? `Ankstesnė registracija: ${booked} žm. Keisdamas registraciją pažymėk, kas dalyvaus.`
            : `Užregistruota: ${booking.adult_count} suaugusiųjų · ${booking.child_ages?.length ?? 0} vaikų`}</CampMessage>
        )}
        {!draft && booking.status === 'not_going' && <CampMessage>Pažymėta „Nedalyvausiu veikloje“.</CampMessage>}
        {!draft && error && <CampMessage error>{error}</CampMessage>}
        {!hasParty && (
          <>
            <CampMessage>Pirmiausia užregistruok, kas atvyks į renginį. Tada galėsi pasirinkti šios veiklos dalyvius.</CampMessage>
            <CampAction secondary onPress={() => router.push({
              pathname: '/event/registration', params: { id: activity.camp_id, intent: 'attend' },
            })}>Registruotis į renginį</CampAction>
          </>
        )}
        {hasParty && !draft && (
          <CampAction disabled={saving || loadError || booking.available_places === 0} onPress={() => {
            setError(undefined);
            setDraft({ adults: booking.adult_positions ?? [], children: booking.child_positions ?? [] });
          }}>{booked ? 'Keisti veiklos dalyvius' : 'Pasirinkti veiklos dalyvius'}</CampAction>
        )}
        {!draft && booking.status !== 'not_going' && (hasParty || booked > 0) && (
          <CampAction secondary disabled={saving} onPress={() => void save('not_going')}>
            {booked ? 'Atšaukti dalyvavimą veikloje' : 'Nedalyvausiu veikloje'}
          </CampAction>
        )}
        {draft && hasParty && (
          <>
            <Text style={styles.choiceTitle}>Kas dalyvaus šioje veikloje?</Text>
            <CampMessage>Pasirink iš žmonių, kuriuos jau užregistravai į renginį.</CampMessage>
            {Array.from({ length: adults }, (_, index) => {
              const position = index + 1;
              const checked = draft.adults.includes(position);
              return <PersonChoice key={position} label={`Suaugęs ${position}`} checked={checked}
                disabled={saving || (limitReached && !checked)} onPress={() => toggle('adults', position)} />;
            })}
            {ages.map((age, index) => {
              const position = index + 1;
              const checked = draft.children.includes(position);
              return <PersonChoice key={position} label={`Vaikas ${position} · ${age} m.`} checked={checked}
                disabled={saving || (limitReached && !checked)} onPress={() => toggle('children', position)} />;
            })}
            <CampMessage>{`Pasirinkta: ${selectedSize} žm.`}</CampMessage>
            {error && <CampMessage error>{error}</CampMessage>}
            <CampAction disabled={saving || loadError || selectedSize === 0 || exceedsLimit} onPress={() => void save('going')}>
              {saving ? 'Saugoma…' : 'Išsaugoti veiklos dalyvius'}
            </CampAction>
            <CampAction secondary disabled={saving} onPress={() => { setDraft(null); setError(undefined); }}>
              Atšaukti keitimą
            </CampAction>
          </>
        )}
      </View>
      {canOrganize && <AttendanceSummary kind="activity" id={activity.id} revision={attendanceRevision} />}
    </CampForm>
  );
}

function PersonChoice({ label, checked, disabled, onPress }: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled}
      onPress={onPress} style={[styles.person, checked && styles.personSelected, disabled && styles.disabled]}>
      <View style={[styles.checkbox, checked && styles.checkboxSelected]}>
        {checked && <Text style={styles.checkmark}>✓</Text>}
      </View>
      <Text style={styles.description}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  image: { width: '100%', height: 180, borderRadius: 14 },
  time: { fontSize: 15, fontWeight: '700', color: '#2f6f4f' },
  description: { fontSize: 15, lineHeight: 22, color: '#374151' },
  section: { gap: 10, paddingVertical: 6 },
  title: { color: '#1c1c1e', fontSize: 18, fontWeight: '700' },
  choiceTitle: { color: '#1c1c1e', fontSize: 15, fontWeight: '600' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, padding: 9, borderRadius: 8,
    borderWidth: 1, borderColor: '#cbd8d0', backgroundColor: '#fff' },
  personSelected: { backgroundColor: '#e8f4ec', borderColor: '#488667' },
  disabled: { opacity: 0.6 },
  checkbox: { width: 20, height: 20, borderWidth: 1, borderColor: '#527862', borderRadius: 4,
    alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { backgroundColor: '#2f6f4f', borderColor: '#2f6f4f' },
  checkmark: { color: '#fff', fontSize: 14, fontWeight: '700' },
});
