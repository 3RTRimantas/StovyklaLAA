import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { supabase } from '@/lib/supabase';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; error_description?: string }>();
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      const description = params.error_description;
      if (typeof description === 'string') {
        setError(decodeURIComponent(description));
        return;
      }
      const code = typeof params.code === 'string' ? params.code : params.code?.[0];
      if (!code) {
        setError('Nerasta prisijungimo priežastis (code)');
        return;
      }
      supabase.auth
        .exchangeCodeForSession(code)
        .then(() => {
          router.replace('/');
        })
        .catch((e: unknown) => {
          setError(e instanceof Error ? e.message : 'Nepavyko užbaigti prisijungimo');
        });
    }, [params, router])
  );

  return (
    <View style={styles.container}>
      {error ? (
        <Text style={styles.error}>{error}</Text>
      ) : (
        <ActivityIndicator size="large" color="#2f6f4f" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f7f7f8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  error: {
    color: '#c0392b',
    textAlign: 'center',
    fontSize: 15,
  },
});
