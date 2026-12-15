import { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { EventsScreen } from '@/components/events-screen';
import { inviteToken, readPendingInvite } from '@/lib/camp-invites';
import { useSession } from '@/providers/session-provider';

export default function HomeScreen() {
  const { session, loading } = useSession();
  if (loading) return <LoadingEvents />;
  return session ? <SignedInHome key={session.user.id} /> : <EventsScreen />;
}

function SignedInHome() {
  const [token, setToken] = useState<string | null | undefined>();
  useEffect(() => {
    let active = true;
    void readPendingInvite().then((value) => {
      if (active) setToken(inviteToken(value ?? undefined));
    });
    return () => { active = false; };
  }, []);

  if (token === undefined) return <LoadingEvents />;
  if (token) {
    return <Redirect href={{ pathname: '/invite', params: { token } }} />;
  }
  return <EventsScreen />;
}

function LoadingEvents() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator accessibilityLabel="Kraunama" size="large" color="#2f6f4f" />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
