import { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { inviteToken, readPendingInvite } from '@/lib/camp-invites';
import { useSession } from '@/providers/session-provider';

export default function RootRedirect() {
  const { session, camp, loading, membershipError } = useSession();
  const [token, setToken] = useState<string | null | undefined>();
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void readPendingInvite().then((value) => {
      if (active) setToken(inviteToken(value ?? undefined));
    });
    return () => { active = false; };
  }, [userId]);

  if (loading || (session && token === undefined)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator accessibilityLabel="Kraunama" size="large" color="#2f6f4f" />
      </View>
    );
  }
  if (!session) {
    return <Redirect href="/login" />;
  }
  if (token) {
    return <Redirect href={{ pathname: '/invite', params: { token } }} />;
  }
  if (membershipError && !camp) {
    return <Redirect href="/camps" />;
  }
  if (!camp) {
    return <Redirect href="/join" />;
  }
  return <Redirect href="/camp" />;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
