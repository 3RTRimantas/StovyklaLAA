import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { availablePlacesLabel } from '@/components/registration-capacity';
import { supabase } from '@/lib/supabase';
import type { Camp, EventRegistration, ParticipationStatus } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

interface Party {
  adults: number;
  ages: string[];
}

export default function EventRegistrationScreen() {
  const { id, intent } = useLocalSearchParams<{ id?: string; intent?: string }>();
  const { camp, memberships, loading, session } = useSession();
  if (loading) return <ActivityIndicator />;
  if (!session) return <Redirect href="/login" />;
  const event = id ? memberships.find((membership) => membership.camp.id === id)?.camp : camp;
  if (!event) return <Redirect href="/" />;
  return <EventRegistrationForm key={`${session.user.id}:${event.id}`} event={event} intent={intent} />;
}

function makePartyDraft(registration: EventRegistration): Party {
  return {
    adults: registration.status === 'going' ? registration.adult_count ?? 0 : 1,
    ages: registration.child_ages?.map(String) ?? [],
  };
}

function EventRegistrationForm({ event, intent }: { event: Camp; intent?: string }) {
  const router = useRouter();
  const { selectCamp } = useSession();
  const openDraftOnLoad = useRef(intent === 'attend');
  const [registration, setRegistration] = useState<EventRegistration | null>();
  const [draft, setDraft] = useState<Party | null>(null);
  const [confirming, setConfirming] = useState(intent === 'decline');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [failedRefresh, setFailedRefresh] = useState<number>();

  useFocusEffect(useCallback(() => {
    let active = true;
    void supabase.rpc('get_my_event_registration', { p_camp_id: event.id }).single().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setFailedRefresh(refresh);
        return;
      }
      const current = data as EventRegistration;
      setRegistration(current);
      if (openDraftOnLoad.current) {
        openDraftOnLoad.current = false;
        if (current.available_places !== 0) setDraft(makePartyDraft(current));
      }
    }, () => {
      if (active) setFailedRefresh(refresh);
    });
    return () => { active = false; };
  }, [event.id, refresh]));

  async function save(status: ParticipationStatus) {
    if (saving || !registration) return;
    let adults = 0;
    let ages: number[] = [];
    if (status === 'going') {
      if (!draft || draft.adults + draft.ages.length === 0) {
        setError('Nurodyk bent vieną dalyvį.');
        return;
      }
      if (draft.ages.some((age) => !/^\d{1,2}$/.test(age.trim()) || Number(age) > 17)) {
        setError('Įvesk kiekvieno vaiko amžių nuo 0 iki 17 metų.');
        return;
      }
      adults = draft.adults;
      ages = draft.ages.map(Number);
      if (registration.available_places !== null && adults + ages.length > registration.available_places) {
        setError('Renginyje tiek laisvų vietų nebėra.');
        return;
      }
    }

    setSaving(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const { error } = await supabase.rpc('save_my_event_registration', {
        p_camp_id: event.id, p_status: status, p_adult_count: adults, p_child_ages: ages,
      });
      if (error) throw error;
      if (status === 'going') {
        if (router.canGoBack()) router.back();
        else {
          selectCamp(event.id);
          router.replace('/event');
        }
        return;
      }
      setRegistration({ ...registration, status, adult_count: adults, child_ages: ages,
        booked_activities: 0 });
      setDraft(null);
      setConfirming(false);
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti registracijos. Bandyk dar kartą.'));
    } finally {
      setSaving(false);
      setRefresh((value) => value + 1);
    }
  }

  const booked = registration?.status === 'going'
    ? (registration.adult_count ?? 0) + (registration.child_ages?.length ?? 0) : 0;
  const full = registration?.available_places === 0;
  const draftSize = draft ? draft.adults + draft.ages.length : 0;
  const limitReached = registration?.available_places != null && draftSize >= registration.available_places;

  return (
    <CampForm title="Dalyvavimas renginyje">
      <Text style={styles.event}>{event.name}</Text>
      {failedRefresh === refresh ? (
        <>
          <CampMessage error>Nepavyko įkelti registracijos.</CampMessage>
          <CampAction secondary onPress={() => setRefresh((value) => value + 1)}>Bandyti dar kartą</CampAction>
        </>
      ) : registration === undefined || registration === null ? <ActivityIndicator /> : (
        <>
          <CampMessage>{availablePlacesLabel(registration.available_places, booked)}</CampMessage>
          {booked > 0 && (
            <CampMessage>{`Užregistruota: ${registration.adult_count} suaugusiųjų · ${registration.child_ages?.length ?? 0} vaikų`}</CampMessage>
          )}
          {!draft && registration.status === 'not_going' && <CampMessage>Pažymėta „Nedalyvausiu“.</CampMessage>}
          {!draft && error && <CampMessage error>{error}</CampMessage>}
          {!draft && !confirming && (
            <>
              <CampAction disabled={saving || full} onPress={() => {
                setError(undefined);
                setDraft(makePartyDraft(registration));
              }}>{booked ? 'Keisti renginio dalyvius' : 'Dalyvausiu'}</CampAction>
              {registration.status !== 'not_going' && (
                <CampAction secondary disabled={saving} onPress={() => {
                  if (registration.booked_activities > 0) {
                    setError(undefined);
                    setConfirming(true);
                  } else {
                    void save('not_going');
                  }
                }}>Nedalyvausiu</CampAction>
              )}
            </>
          )}
          {confirming && (
            <>
              <CampMessage>{registration.booked_activities > 0
                ? 'Atšaukus dalyvavimą renginyje, bus atšauktos ir tavo veiklų registracijos.'
                : 'Ar pažymėti, kad nedalyvausi renginyje?'}</CampMessage>
              <CampAction disabled={saving} onPress={() => void save('not_going')}>Nedalyvausiu renginyje</CampAction>
              <CampAction secondary disabled={saving} onPress={() => setConfirming(false)}>Grįžti</CampAction>
            </>
          )}
          {draft && (
            <>
              <CampMessage>Nurodyk, kas atvyks į renginį. Veiklos dalyvius pasirinksi išsaugojęs šią registraciją.</CampMessage>
              <CountStepper label="Suaugusieji" group="suaugusiųjų" value={draft.adults} disabled={saving}
                increaseDisabled={limitReached}
                onDecrease={() => setDraft((current) => current && ({ ...current, adults: current.adults - 1 }))}
                onIncrease={() => setDraft((current) => current && ({ ...current, adults: current.adults + 1 }))} />
              <CountStepper label="Vaikai" group="vaikų" value={draft.ages.length} disabled={saving}
                increaseDisabled={limitReached}
                onDecrease={() => setDraft((current) => current && ({ ...current, ages: current.ages.slice(0, -1) }))}
                onIncrease={() => setDraft((current) => current && ({ ...current, ages: [...current.ages, ''] }))} />
              {draft.ages.map((age, index) => (
                <CampField key={index} label={`Vaiko ${index + 1} amžius (0–17 m.)`} value={age}
                  inputMode="numeric" maxLength={2} editable={!saving}
                  onChangeText={(text) => setDraft((current) => current && ({
                    ...current, ages: current.ages.map((value, position) => position === index ? text : value),
                  }))} />
              ))}
              {error && <CampMessage error>{error}</CampMessage>}
              <CampAction disabled={saving} onPress={() => void save('going')}>
                {saving ? 'Saugoma…' : 'Išsaugoti renginio registraciją'}
              </CampAction>
              <CampAction secondary disabled={saving} onPress={() => { setDraft(null); setError(undefined); }}>
                Atšaukti keitimą
              </CampAction>
            </>
          )}
          {!draft && booked > 0 && <CampMessage>Kas dalyvaus konkrečioje veikloje, pažymėk jos puslapyje.</CampMessage>}
        </>
      )}
    </CampForm>
  );
}

function CountStepper({ label, group, value, disabled, increaseDisabled, onDecrease, onIncrease }: {
  label: string;
  group: string;
  value: number;
  disabled: boolean;
  increaseDisabled: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Mažinti ${group} skaičių`}
        style={[styles.stepper, (disabled || value === 0) && styles.disabled]}
        onPress={onDecrease} disabled={disabled || value === 0}>
        <Text style={styles.stepperText}>−</Text>
      </Pressable>
      <Text style={styles.count}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Didinti ${group} skaičių`}
        style={[styles.stepper, (disabled || increaseDisabled) && styles.disabled]}
        onPress={onIncrease} disabled={disabled || increaseDisabled}>
        <Text style={styles.stepperText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  event: { color: '#253b2d', fontSize: 17, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { flex: 1, fontSize: 15, fontWeight: '600', color: '#1c1c1e' },
  stepper: { minWidth: 44, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: '#cbd8d0',
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.6 },
  stepperText: { fontSize: 20, fontWeight: '600', color: '#2f6f4f' },
  count: { minWidth: 30, textAlign: 'center', color: '#1c1c1e', fontSize: 17, fontWeight: '700' },
});
