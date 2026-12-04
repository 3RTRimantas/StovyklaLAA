import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampForm, CampMessage } from '@/components/camp-form';
import { useSession } from '@/providers/session-provider';

export default function CampsScreen() {
  const router = useRouter();
  const { session, camp, memberships, canOrganize, selectCamp, refreshMembership, membershipError, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (!session) return <Redirect href="/login" />;

  return (
    <CampForm title="Mano stovyklos">
      {membershipError && <CampMessage error>{membershipError}</CampMessage>}
      {membershipError && (
        <CampAction disabled={loading} onPress={() => void refreshMembership().catch(() => {})}>Bandyti dar kartą</CampAction>
      )}
      {!memberships.length && !membershipError && <CampMessage>Dar nesi prisijungęs prie stovyklos.</CampMessage>}
      {memberships.map((membership) => (
        <Pressable
          key={membership.camp.id}
          accessibilityRole="button"
          accessibilityState={{ selected: membership.camp.id === camp?.id }}
          style={styles.card}
          onPress={() => {
            selectCamp(membership.camp.id);
            router.replace('/camp');
          }}
        >
          <View style={styles.heading}>
            <Text style={styles.name}>{membership.camp.name}</Text>
            <Text style={styles.role}>{membership.role === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
          </View>
          <Text style={styles.dates}>{membership.camp.starts_on} – {membership.camp.ends_on}</Text>
        </Pressable>
      ))}
      {canOrganize && (
        <CampAction onPress={() => router.push({ pathname: '/organizer/settings', params: { mode: 'new' } })}>
          Kurti stovyklą
        </CampAction>
      )}
      <CampAction secondary onPress={() => router.push('/join')}>Įvesti pakvietimo kodą</CampAction>
    </CampForm>
  );
}

const styles = StyleSheet.create({
  card: { padding: 15, borderRadius: 12, backgroundColor: '#fff', gap: 6 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { color: '#1c1c1e', fontSize: 17, fontWeight: '600', flexShrink: 1 },
  role: { color: '#2f6f4f', fontSize: 13 },
  dates: { color: '#4b5563', fontSize: 14 },
});
