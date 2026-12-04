import { uuid } from 'expo';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { isCampDate, toDayKey } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function CampSettingsScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { camp, role, loading, canOrganize } = useSession();
  const creating = mode === 'new';
  if (loading) return <ActivityIndicator />;
  if (creating) return canOrganize ? <CampSettings /> : <Redirect href="/" />;
  return role === 'organizer' && camp ? <CampSettings key={camp.id} camp={camp} /> : <Redirect href="/" />;
}

function CampSettings({ camp }: { camp?: Camp }) {
  const router = useRouter();
  const { refreshMembership } = useSession();
  const [id] = useState(() => camp?.id ?? uuid.v4());
  const today = toDayKey(new Date().toISOString());
  const [name, setName] = useState(camp?.name ?? '');
  const [start, setStart] = useState(camp?.starts_on ?? today);
  const [end, setEnd] = useState(camp?.ends_on ?? today);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!name.trim() || !isCampDate(start.trim()) || !isCampDate(end.trim()) || start.trim() > end.trim()) {
      setError('Įveskite pavadinimą, pradžios ir pabaigos datas. Datų formatas YYYY-MM-DD.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('save_camp', {
        p_camp_id: id, p_create: !camp, p_name: name.trim(), p_starts_on: start.trim(), p_ends_on: end.trim(),
      });
      if (error) throw error;
      const selected = await refreshMembership(id);
      if (selected?.id !== id) throw new Error('Stovykla išsaugota. Pakartokite, kad atnaujintumėte sąrašą.');
      router.dismissTo('/camp');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti stovyklos.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <CampForm title={camp ? 'Redaguoti stovyklą' : 'Nauja stovykla'}>
      <CampField label="Pavadinimas" value={name} onChangeText={setName} placeholder="Stovykla 2027" maxLength={100} editable={!saving} />
      <CampField label="Pradžios data (YYYY-MM-DD)" value={start} onChangeText={setStart} maxLength={10} editable={!saving} />
      <CampField label="Pabaigos data (YYYY-MM-DD)" value={end} onChangeText={setEnd} maxLength={10} editable={!saving} />
      {error && <CampMessage error>{error}</CampMessage>}
      <CampAction disabled={saving} onPress={save}>{saving ? 'Saugoma…' : 'Išsaugoti stovyklą'}</CampAction>
    </CampForm>
  );
}
