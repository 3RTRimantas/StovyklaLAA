import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useSession } from '@/providers/session-provider';

export default function RootRedirect() {
  const { session, camp, loading } = useSession();

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator accessibilityLabel="Kraunama" size="large" color="#2f6f4f" />
      </View>
    );
  }
  if (!session) {
    return <Redirect href="/login" />;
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
