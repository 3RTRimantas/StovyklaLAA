import { uuid } from 'expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActivityFormFields } from '@/components/activity-form-fields';
import { CampDateField } from '@/components/camp-date-field';
import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { CapacityField } from '@/components/registration-capacity';
import { getActivityInput } from '@/lib/activity-form-values';
import type { ActivityFormValues } from '@/lib/activity-form-values';
import { isCampDate, toDayKey } from '@/lib/format';
import { parseParticipantLimit } from '@/lib/registration-capacity';
import { supabase } from '@/lib/supabase';
import type { Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function CampSettingsScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { camp, role, loading, canCreateCamp } = useSession();
  const creating = mode === 'new';
  if (loading) return <ActivityIndicator />;
  if (creating) return canCreateCamp ? <CampSettings /> : <Redirect href="/" />;
  return role === 'organizer' && camp ? <CampSettings key={camp.id} camp={camp} /> : <Redirect href="/" />;
}

function CampSettings({ camp }: { camp?: Camp }) {
  const router = useRouter();
  const { refreshMembership } = useSession();
  const [id] = useState(() => camp?.id ?? uuid.v4());
  const today = toDayKey(new Date().toISOString());
  const [name, setName] = useState(camp?.name ?? '');
  const [limit, setLimit] = useState(camp?.participant_limit?.toString() ?? '');
  const [start, setStart] = useState(camp?.starts_on ?? today);
  const [endOverride, setEndOverride] = useState(camp && camp.ends_on !== camp.starts_on ? camp.ends_on : null);
  const end = endOverride ?? start;
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activities, setActivities] = useState<{ id: string; values: ActivityFormValues }[]>([]);
  const [expanded, setExpanded] = useState<string>();
  const validEventDates = isCampDate(start.trim()) && isCampDate(end.trim()) && start.trim() <= end.trim();
  const editable = !saving && !saved;

  function changeStart(date: string) {
    setStart(date);
    if (endOverride && isCampDate(date) && isCampDate(endOverride) && endOverride <= date) {
      setEndOverride(null);
    }
  }

  function addActivity() {
    if (!validEventDates) {
      setError('Prieš pridėdami veiklą įveskite renginio pradžios ir pabaigos datas.');
      return;
    }
    const activityId = uuid.v4();
    setActivities((current) => [...current, {
      id: activityId,
      values: { title: '', location: '', description: '', day: start.trim(), endDay: null,
        startTime: '09:00', endTime: '09:30', limit: '' },
    }]);
    setExpanded(activityId);
    setError(null);
  }

  async function save() {
    if (saving) return;
    if (!saved && (!name.trim() || !validEventDates)) {
      setError('Įveskite pavadinimą, pradžios ir pabaigos datas. Datų formatas YYYY-MM-DD.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (!saved) {
        const eventInput = {
          p_camp_id: id, p_name: name.trim(), p_starts_on: start.trim(), p_ends_on: end.trim(),
          p_participant_limit: parseParticipantLimit(limit),
        };
        const activitiesInput = activities.map(({ id: activityId, values }, index) => {
          try {
            return { id: activityId, ...getActivityInput(values, eventInput.p_starts_on, eventInput.p_ends_on, false) };
          } catch (reason) {
            setExpanded(activityId);
            const label = values.title.trim() || `Veikla ${index + 1}`;
            throw new Error(`„${label}“. ${campErrorMessage(reason, 'Patikrinkite veiklos duomenis.')}`);
          }
        });
        const { error } = await (camp
          ? supabase.rpc('save_camp_with_capacity', { ...eventInput, p_create: false })
          : supabase.rpc('create_camp_with_activities', { ...eventInput, p_activities: activitiesInput }));
        if (error) throw error;
        setSaved(true);
      }
      const selected = await refreshMembership(id);
      if (selected?.id !== id) throw new Error('Renginys išsaugotas. Pakartokite, kad atnaujintumėte sąrašą.');
      router.dismissTo('/event');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti renginio.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <CampForm title={camp ? 'Redaguoti renginį' : 'Naujas renginys'}>
      <CampField label="Renginio pavadinimas" value={name} onChangeText={setName} maxLength={100} editable={editable} />
      <CampDateField label="Pradžios data" value={start} onChange={changeStart} editable={editable} />
      <CampDateField label="Pabaigos data" value={end} onChange={(date) => setEndOverride(date === start ? null : date)}
        minimum={start} editable={editable} />
      <CapacityField label="Maksimalus renginio dalyvių skaičius" value={limit} onChange={setLimit} editable={editable} />
      {!camp && (
        <View style={styles.activities}>
          <Text accessibilityRole="header" style={styles.heading}>Renginio veiklos</Text>
          {activities.length === 0 && <CampMessage>Veiklos neprivalomos. Jų galima pridėti ir vėliau.</CampMessage>}
          {activities.map(({ id: activityId, values }, index) => {
            const open = expanded === activityId;
            const title = values.title.trim() || `Veikla ${index + 1}`;
            return (
              <View key={activityId} style={styles.activity}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: open, disabled: !editable }}
                  disabled={!editable} onPress={() => setExpanded(open ? undefined : activityId)} style={styles.activityHeader}>
                  <View style={styles.activityInfo}>
                    <Text style={styles.activityTitle}>{title}</Text>
                    {!open && <Text style={styles.activityMeta}>
                      {`${values.day} · ${values.startTime}–${values.endTime} · ${values.limit.trim() || 'Neribota vietų'}`}
                    </Text>}
                  </View>
                  <Text style={styles.activityTitle} aria-hidden>{open ? '−' : '+'}</Text>
                </Pressable>
                {open && (
                  <>
                    <ActivityFormFields compact value={values} eventStart={start} eventEnd={end} editable={editable}
                      onChange={(next) => setActivities((current) => current.map((activity) =>
                        activity.id === activityId ? { ...activity, values: next } : activity))} />
                    <CampAction secondary danger disabled={!editable} onPress={() => {
                      setActivities((current) => current.filter((activity) => activity.id !== activityId));
                      setExpanded(undefined);
                    }}>Pašalinti veiklą</CampAction>
                  </>
                )}
              </View>
            );
          })}
          <CampAction secondary disabled={!editable} onPress={addActivity}>Pridėti veiklą</CampAction>
        </View>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
      <CampAction disabled={saving} onPress={() => void save()}>
        {saving ? 'Saugoma…' : saved ? 'Atverti išsaugotą renginį' : 'Išsaugoti renginį'}
      </CampAction>
      {camp && (
        <View style={styles.deleteSection}>
          <CampAction danger secondary disabled={saving} onPress={() => router.push({
            pathname: '/organizer/delete-event', params: { campId: camp.id },
          })}>Ištrinti renginį</CampAction>
        </View>
      )}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  activities: { gap: 12, marginTop: 6 },
  heading: { color: '#1c1c1e', fontSize: 18, fontWeight: '700' },
  activity: { gap: 10, borderWidth: 1, borderColor: '#cbd8d0', borderRadius: 10, padding: 12, backgroundColor: '#fff' },
  activityHeader: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  activityInfo: { flex: 1, gap: 3 },
  activityTitle: { color: '#215338', fontSize: 15, fontWeight: '700' },
  activityMeta: { color: '#4b5563', fontSize: 13 },
  deleteSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#dce4df' },
});
