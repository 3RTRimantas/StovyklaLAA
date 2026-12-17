import { uuid } from 'expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CampDateField } from '@/components/camp-date-field';
import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { CapacityField, parseParticipantLimit } from '@/components/registration-capacity';
import { isCampDate, toDayKey } from '@/lib/format';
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
  const [error, setError] = useState<string | null>(null);

  function changeStart(date: string) {
    setStart(date);
    if (endOverride && isCampDate(date) && isCampDate(endOverride) && endOverride <= date) {
      setEndOverride(null);
    }
  }

  async function save(addActivity = false) {
    if (saving) return;
    if (!name.trim() || !isCampDate(start.trim()) || !isCampDate(end.trim()) || start.trim() > end.trim()) {
      setError('Įveskite pavadinimą, pradžios ir pabaigos datas. Datų formatas YYYY-MM-DD.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('save_camp_with_capacity', {
        p_camp_id: id, p_create: !camp, p_name: name.trim(), p_starts_on: start.trim(), p_ends_on: end.trim(),
        p_participant_limit: parseParticipantLimit(limit),
      });
      if (error) throw error;
      const selected = await refreshMembership(id);
      if (selected?.id !== id) throw new Error('Renginys išsaugotas. Pakartokite, kad atnaujintumėte sąrašą.');
      if (addActivity) {
        router.replace({ pathname: '/organizer/activity', params: { day: selected.starts_on, setup: '1' } });
      } else {
        router.dismissTo('/event');
      }
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti renginio.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <CampForm title={camp ? 'Redaguoti renginį' : 'Naujas renginys'}>
      <CampField label="Renginio pavadinimas" value={name} onChangeText={setName} maxLength={100} editable={!saving} />
      <CampDateField label="Pradžios data" value={start} onChange={changeStart} editable={!saving} />
      <CampDateField label="Pabaigos data" value={end} onChange={(date) => setEndOverride(date === start ? null : date)}
        minimum={start} editable={!saving} />
      <CapacityField value={limit} onChange={setLimit} editable={!saving} />
      {error && <CampMessage error>{error}</CampMessage>}
      {!camp && (
        <CampAction disabled={saving} onPress={() => void save(true)}>
          {saving ? 'Saugoma…' : 'Išsaugoti ir pridėti veiklą'}
        </CampAction>
      )}
      <CampAction secondary={!camp} disabled={saving} onPress={() => void save()}>
        {saving && camp ? 'Saugoma…' : 'Išsaugoti renginį'}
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
  deleteSection: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#dce4df' },
});
