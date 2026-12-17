import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { CampGroup, CampParticipant } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function OrganizerGroupsScreen() {
  const { camp, role, loading, session } = useSession();
  if (loading) return <ActivityIndicator />;
  if (role !== 'organizer' || !camp || !session) return <Redirect href="/" />;
  return <Groups key={`${session.user.id}:${camp.id}`} campId={camp.id} campName={camp.name} />;
}

function Groups({ campId, campName }: { campId: string; campName: string }) {
  const [groups, setGroups] = useState<CampGroup[]>([]);
  const [participants, setParticipants] = useState<CampParticipant[]>([]);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const version = ++request.current;
    const [groupResult, peopleResult] = await Promise.all([
      supabase.from('camp_groups').select('id, name').eq('camp_id', campId).order('name'),
      supabase.rpc('list_camp_participants', { p_camp_id: campId }),
    ]);
    if (version !== request.current) return;
    setLoading(false);
    if (groupResult.error || peopleResult.error) {
      setError('Nepavyko įkelti renginio grupių ir dalyvių.');
      return;
    }
    setGroups(groupResult.data);
    setParticipants(peopleResult.data as CampParticipant[]);
  }, [campId]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { request.current++; };
  }, [load]));

  async function createGroup() {
    setBusy(true);
    setError(null);
    try {
      const { error } = await supabase.from('camp_groups').insert({ camp_id: campId, name: name.trim() });
      if (error?.code === '23505') throw new Error('Grupė tokiu pavadinimu jau yra.');
      if (error) throw error;
      setName('');
      await load();
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko sukurti grupės.'));
    } finally {
      setBusy(false);
    }
  }

  async function assignGroup(userId: string, groupId: string | null) {
    setBusy(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('assign_camp_group', { p_camp_id: campId, p_user_id: userId, p_group_id: groupId });
      if (error) throw error;
      setSelected(null);
      await load();
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsaugoti grupės priskyrimo.'));
    } finally {
      setBusy(false);
    }
  }

  const filter = query.trim().toLowerCase();
  const visible = participants.filter(({ display_name, email, group_id }) =>
    (!groupFilter || groupFilter === (group_id ?? 'unassigned')) &&
    (display_name.toLowerCase().includes(filter) || email?.toLowerCase().includes(filter)));
  const groupOptions = [{ id: '', name: 'Visi' }, { id: 'unassigned', name: 'Be grupės' }, ...groups];

  return (
    <CampForm title="Dalyvių grupės">
      <Text style={styles.name}>{campName}</Text>
      <CampField label="Naujos grupės pavadinimas" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
      <CampAction disabled={busy || loading || !name.trim()} onPress={createGroup}>Sukurti grupę</CampAction>
      {error && <CampMessage error>{error}</CampMessage>}
      {loading ? <ActivityIndicator /> : (
        <>
          <Text accessibilityRole="header" style={styles.name}>{`Prisijungę dalyviai (${participants.length})`}</Text>
          <View style={styles.filters}>
            {groupOptions.map(({ id, name }) => (
              <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: groupFilter === id }}
                onPress={() => { setGroupFilter(id); setSelected(null); }}
                style={[styles.filter, groupFilter === id && styles.selectedFilter]}>
                <Text style={styles.name}>{name}</Text>
              </Pressable>
            ))}
          </View>
          <CampField label="Ieškoti dalyvio pagal vardą ar el. paštą" value={query} onChangeText={setQuery} />
          {!visible.length && <CampMessage>{participants.length
            ? 'Dalyvių nerasta.'
            : 'Dalyviai čia atsiras, kai prisijungs prie renginio.'}</CampMessage>}
          {visible.map((person) => (
            <View key={person.user_id} style={styles.person}>
              <Text style={styles.name}>{person.display_name || person.email || 'Dalyvis'}</Text>
              {person.email && <Text style={styles.detail}>{person.email}</Text>}
              <Text style={styles.detail}>{groups.find(({ id }) => id === person.group_id)?.name ?? 'Be grupės'}</Text>
              <CampAction secondary disabled={busy} onPress={() => setSelected(selected === person.user_id ? null : person.user_id)}>
                {selected === person.user_id ? 'Užverti grupių pasirinkimą' : 'Priskirti arba perkelti'}
              </CampAction>
              {selected === person.user_id && (
                <>
                  {groups.map((group) => (
                    <CampAction key={group.id} secondary disabled={busy || group.id === person.group_id}
                      onPress={() => assignGroup(person.user_id, group.id)}>{group.name}</CampAction>
                  ))}
                  {person.group_id && (
                    <CampAction secondary disabled={busy} onPress={() => assignGroup(person.user_id, null)}>Pašalinti iš grupės</CampAction>
                  )}
                </>
              )}
            </View>
          ))}
        </>
      )}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  person: { backgroundColor: '#fff', borderRadius: 10, padding: 12, gap: 7 },
  name: { color: '#1c1c1e', fontSize: 16, fontWeight: '700' },
  detail: { color: '#4b5563', fontSize: 14 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filter: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce4df' },
  selectedFilter: { backgroundColor: '#e8f0ec', borderColor: '#2f6f4f' },
});
