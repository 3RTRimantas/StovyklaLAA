import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampForm, CampMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { CampRole } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

interface Member {
  user_id: string;
  display_name: string;
  role: CampRole;
}

export default function OrganizerScreen() {
  const router = useRouter();
  const { camp, role, loading } = useSession();
  const campId = role === 'organizer' ? camp?.id : undefined;
  const [roster, setRoster] = useState<{ campId: string; members: Member[] | null }>({ campId: '', members: [] });

  useFocusEffect(useCallback(() => {
    if (!campId) return;
    let active = true;
    void supabase.rpc('list_camp_members', { p_camp_id: campId }).then(({ data, error }) => {
      if (active) setRoster({ campId, members: error ? null : data as Member[] });
    });
    return () => { active = false; };
  }, [campId]));

  if (loading) return <ActivityIndicator />;
  if (!camp || !campId) return <Redirect href="/" />;

  return (
    <CampForm title="Organizatoriaus sritis">
      <Text style={styles.camp}>{camp.name}</Text>
      <CampAction onPress={() => router.push('/organizer/activity')}>Pridėti veiklą</CampAction>
      <CampAction secondary onPress={() => router.push('/organizer/settings')}>Redaguoti stovyklą</CampAction>
      <CampAction secondary onPress={() => router.push({ pathname: '/organizer/settings', params: { mode: 'new' } })}>
        Kurti kitą stovyklą
      </CampAction>
      <CampAction secondary onPress={() => router.push('/organizer/invite')}>Kviesti el. paštu</CampAction>
      {Platform.OS === 'web' && (
        <CampAction secondary onPress={() => router.push('/organizer/invite-import')}>Importuoti pakvietimus</CampAction>
      )}
      <CampAction secondary onPress={() => router.push('/organizer/groups')}>Dalyvių grupės</CampAction>
      <CampAction secondary onPress={() => router.push('/camp/messages')}>Dalyvių žinutės</CampAction>
      <Text accessibilityRole="header" style={styles.heading}>Stovyklos nariai</Text>
      {roster.campId !== campId ? <ActivityIndicator /> : roster.members === null ? (
        <CampMessage error>Nepavyko įkelti stovyklos narių.</CampMessage>
      ) : roster.members.map((member) => (
        <View key={member.user_id} style={styles.member}>
          <Text style={styles.name}>{member.display_name || 'Narys'}</Text>
          <Text style={styles.role}>{member.role === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
        </View>
      ))}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  camp: { color: '#4b5563', fontSize: 17 },
  heading: { color: '#1c1c1e', fontSize: 18, fontWeight: '700', marginTop: 8 },
  member: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: 12, borderRadius: 10, backgroundColor: '#fff' },
  name: { flexShrink: 1, color: '#1c1c1e', fontSize: 15 },
  role: { color: '#2f6f4f', fontSize: 13 },
});
