import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampForm, CampMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

const eventDate = new Intl.DateTimeFormat('lt-LT', { dateStyle: 'long', timeZone: 'UTC' });

export function EventsScreen() {
  const router = useRouter();
  const { session, memberships, canOrganize, selectCamp, refreshMembership, membershipError, loading } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  if (!session) {
    return (
      <CampForm title="Renginiai" showBack={false}>
        <CampMessage>Prisijunk, kad matytum savo renginius.</CampMessage>
        <CampAction onPress={() => router.push('/login')}>Prisijungti</CampAction>
      </CampForm>
    );
  }

  const signOut = async () => {
    setSigningOut(true);
    setSignOutError(false);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <CampForm title="Renginiai" showBack={false}>
      {membershipError && <CampMessage error>{membershipError}</CampMessage>}
      {membershipError && (
        <CampAction disabled={loading} onPress={() => void refreshMembership().catch(() => {})}>Bandyti dar kartą</CampAction>
      )}
      {!memberships.length && !membershipError && (
        <CampMessage>Dar nesi prisijungęs prie jokio renginio. Turėdamas pakvietimą, įvesk jo kodą.</CampMessage>
      )}
      {memberships.map(({ camp, role }) => (
        <Pressable
          key={camp.id}
          accessibilityRole="button"
          accessibilityHint="Atidaro renginio kalendorių"
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          onPress={() => {
            selectCamp(camp.id);
            router.push('/camp');
          }}
        >
          <View style={styles.details}>
            <Text style={styles.name}>{camp.name}</Text>
            <Text style={styles.dates}>
              {eventDate.format(new Date(camp.starts_on))}
              {camp.ends_on !== camp.starts_on && ` – ${eventDate.format(new Date(camp.ends_on))}`}
            </Text>
            <Text style={styles.role}>{role === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
          </View>
          <Text aria-hidden style={styles.chevron}>›</Text>
        </Pressable>
      ))}
      {canOrganize && (
        <CampAction onPress={() => router.push({ pathname: '/organizer/settings', params: { mode: 'new' } })}>
          Kurti renginį
        </CampAction>
      )}
      <CampAction secondary onPress={() => router.push('/join')}>Įvesti pakvietimo kodą</CampAction>
      {signOutError && <CampMessage error>Nepavyko atsijungti. Bandykite dar kartą.</CampMessage>}
      <Pressable accessibilityRole="button" disabled={signingOut} onPress={signOut} style={styles.signOut}>
        <Text style={styles.role}>{signingOut ? 'Atsijungiama…' : 'Atsijungti'}</Text>
      </Pressable>
    </CampForm>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff',
    padding: 15, borderRadius: 12, borderWidth: 1, borderColor: '#dce4df',
  },
  pressed: { backgroundColor: '#e8f0ec' },
  details: { flex: 1, gap: 4 },
  name: { color: '#1c1c1e', fontSize: 17, fontWeight: '600' },
  role: { color: '#2f6f4f', fontSize: 13, fontWeight: '600' },
  dates: { color: '#4b5563', fontSize: 14 },
  chevron: { color: '#2f6f4f', fontSize: 26 },
  signOut: { alignSelf: 'center', padding: 10 },
});
