import { useState } from 'react';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Redirect } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const { session, loading: sessionLoading } = useSession();
  const [signingIn, setSigningIn] = useState(false);
  const [emailAuth, setEmailAuth] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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

  const runAuth = async (action: () => Promise<{ error: { message: string } | null }>) => {
    setError(null);
    setSigningIn(true);
    const { error: authError } = await action();
    setSigningIn(false);
    if (authError) {
      setError(authError.message);
    }
  };

  const getRedirectUrl = () => {
    if (Constants.appOwnership === 'expo' && Constants.expoConfig?.hostUri) {
      return `exp://${Constants.expoConfig.hostUri}/--/auth/callback`;
    }
    return Linking.createURL('/auth/callback');
  };

  const signInWithGoogle = async () => {
    setError(null);
    setSigningIn(true);
    try {
      const redirectTo = getRedirectUrl();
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

  const signInWithEmail = () =>
    runAuth(() => supabase.auth.signInWithPassword({ email, password }));

  const signUpWithEmail = () =>
    runAuth(() => supabase.auth.signUp({ email, password }));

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

      {!emailAuth ? (
        <Pressable style={styles.linkButton} onPress={() => setEmailAuth(true)}>
          <Text style={styles.linkText}>arba prisijungti el. paštu</Text>
        </Pressable>
      ) : (
        <View style={styles.emailForm}>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="El. paštas"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholderTextColor="#9ca3af"
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Slaptažodis (min. 6 simboliai)"
            secureTextEntry
            autoCapitalize="none"
            placeholderTextColor="#9ca3af"
          />
          <View style={styles.emailButtons}>
            <Pressable
              style={[styles.smallButton, styles.button, { flex: 1 }]}
              onPress={signInWithEmail}
              disabled={signingIn || !email || !password}
            >
              <Text style={styles.buttonText}>Prisijungti</Text>
            </Pressable>
            <Pressable
              style={[styles.smallButton, styles.secondaryButton, { flex: 1 }]}
              onPress={signUpWithEmail}
              disabled={signingIn || !email || !password}
            >
              <Text style={styles.secondaryButtonText}>Sukurti paskyrą</Text>
            </Pressable>
          </View>
        </View>
      )}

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
  secondaryButton: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#2f6f4f',
  },
  secondaryButtonText: {
    color: '#2f6f4f',
    fontSize: 15,
    fontWeight: '600',
  },
  linkButton: {
    marginTop: 20,
  },
  linkText: {
    color: '#2f6f4f',
    fontSize: 14,
    textDecorationLine: 'underline',
  },
  emailForm: {
    marginTop: 20,
    width: '100%',
    maxWidth: 320,
    gap: 10,
  },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#1c1c1e',
  },
  emailButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  smallButton: {
    minWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  error: {
    color: '#c0392b',
    marginTop: 20,
    textAlign: 'center',
  },
});
