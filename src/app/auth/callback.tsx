import { useEffect, useState } from 'react';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { completeAuthRedirect } from '@/lib/redirect';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    code?: string;
    error?: string;
    error_description?: string;
    '#'?: string;
  }>();
  const fragment = new URLSearchParams(params['#']);
  const callbackError =
    params.error_description ?? fragment.get('error_description') ??
    params.error ?? fragment.get('error');
  const { code } = params;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    completeAuthRedirect(code, callbackError)
      .then(() => {
        if (active) {
          router.replace('/');
        }
      })
      .catch((e: unknown) => {
        if (active) {
          setError(e instanceof Error ? e.message : 'Nepavyko užbaigti prisijungimo');
        }
      });

    return () => {
      active = false;
    };
  }, [code, callbackError, router]);

  return (
    <View style={styles.container}>
      {error ? (
        <>
          <Text style={styles.error}>{error}</Text>
          <Link href="/login" replace style={styles.link}>Grįžti į prisijungimą</Link>
        </>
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
  link: {
    color: '#2f6f4f',
    marginTop: 16,
    textDecorationLine: 'underline',
  },
});
