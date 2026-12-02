import { useState } from 'react';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Redirect } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const { session, loading: sessionLoading } = useSession();
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sessionLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#2f6f4f" />
      </View>
    );
  }

  if (session) {
    return <Redirect href="/camp" />;
  }

  const signInWithGoogle = async () => {
    setError(null);
    setSigningIn(true);
    try {
      const redirectTo = Linking.createURL('/auth/callback');
      console.log('[login] redirect URL:', redirectTo);
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { skipBrowserRedirect: true, redirectTo },
      });
      if (oauthError) {
        throw oauthError;
      }
      if (!data.url) {
        throw new Error('Nepavyko gauti prisijungimo nuorodos');
      }

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      console.log('[login] auth session result:', JSON.stringify(result));
      if (result.type === 'success' && 'url' in result && result.url) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(
          result.url
        );
        if (exchangeError) {
          throw exchangeError;
        }
      } else if (result.type !== 'locked') {
        setSigningIn(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nepavyko prisijungti');
      setSigningIn(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>⛺</Text>
      <Text style={styles.title}>StovyklaLAA</Text>
      <Text style={styles.subtitle}>Stovyklos veiklų kalendorius</Text>

      <Pressable
        style={[styles.button, signingIn && styles.buttonDisabled]}
        onPress={signInWithGoogle}
        disabled={signingIn}
      >
        {signingIn ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Text style={styles.buttonText}>Prisijungti su Google</Text>
        )}
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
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
  emoji: {
    fontSize: 64,
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#1c1c1e',
  },
  subtitle: {
    fontSize: 16,
    color: '#6b7280',
    marginTop: 6,
    marginBottom: 40,
  },
  button: {
    backgroundColor: '#2f6f4f',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 32,
    minWidth: 240,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  error: {
    color: '#c0392b',
    marginTop: 20,
    textAlign: 'center',
  },
});
