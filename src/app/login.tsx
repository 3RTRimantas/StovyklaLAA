import { useState } from 'react';
import { isRunningInExpoGo } from 'expo';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Redirect } from 'expo-router';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { canUseExpoGoOAuthRedirect, completeAuthRedirect, getAuthRedirectUrl } from '@/lib/redirect';
import { prepareNativePkce } from '@/lib/native-pkce';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

const isExpoGo = isRunningInExpoGo();
const useExternalGoogleBrowser = isExpoGo && Platform.OS === 'android';
const googleNeedsDevelopmentBuild = isExpoGo && !useExternalGoogleBrowser;
const confirmationNotice = 'Patikrinkite el. paštą. Patvirtinę adresą grįžkite čia ir prisijunkite.';

export default function LoginScreen() {
  const { session, loading: sessionLoading } = useSession();
  const [signingIn, setSigningIn] = useState(false);
  const [emailAuth, setEmailAuth] = useState(googleNeedsDevelopmentBuild);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (sessionLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#2f6f4f" />
      </View>
    );
  }

  if (session) {
    return <Redirect href="/" />;
  }

  const runAuth = async (action: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    setSigningIn(true);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nepavyko prisijungti');
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogle = () =>
    runAuth(async () => {
      const redirectTo = getAuthRedirectUrl();
      if (useExternalGoogleBrowser && !canUseExpoGoOAuthRedirect(redirectTo)) {
        throw new Error(
          '„Supabase“ nepriima šio vietinio tinklo adreso. „Google“ prisijungimui naudokite „Expo Go“ per USB arba programėlės kūrimo versiją.',
        );
      }

      const isNative = Platform.OS !== 'web';
      if (isNative) {
        prepareNativePkce();
      }

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          skipBrowserRedirect: isNative,
          redirectTo,
          queryParams: useExternalGoogleBrowser ? { prompt: 'select_account' } : undefined,
        },
      });
      if (error) {
        throw error;
      }
      if (!isNative) {
        return;
      }
      if (!data.url) {
        throw new Error('Nepavyko gauti prisijungimo nuorodos');
      }
      if (new URL(data.url).searchParams.get('code_challenge_method') !== 's256') {
        throw new Error('Nepavyko paruošti saugaus „Google“ prisijungimo. Atnaujinkite programėlę.');
      }

      if (useExternalGoogleBrowser) {
        await Linking.openURL(data.url);
        setNotice('Naršyklėje pasirinkite „Google“ paskyrą ir leiskite atverti „Expo Go“.');
        return;
      }

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'success' && 'url' in result) {
        const { searchParams, hash } = new URL(result.url);
        const fragment = new URLSearchParams(hash.slice(1));
        const callbackError =
          searchParams.get('error_description') ?? fragment.get('error_description') ??
          searchParams.get('error') ?? fragment.get('error');
        await completeAuthRedirect(searchParams.get('code'), callbackError);
      }
    });

  const signInWithEmail = () =>
    runAuth(async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error?.code === 'email_not_confirmed') {
        throw new Error('Pirmiausia patvirtinkite el. paštą. Jei reikia, išsiųskite naują laišką.');
      }
      if (error) {
        throw error;
      }
    });

  const signUpWithEmail = () =>
    runAuth(async () => {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: getAuthRedirectUrl() },
      });
      if (error) {
        throw error;
      }
      if (!data.session) {
        setNotice(confirmationNotice);
      }
    });

  const resendConfirmation = () =>
    runAuth(async () => {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: getAuthRedirectUrl() },
      });
      if (error) {
        throw error;
      }
      setNotice(confirmationNotice);
    });

  return (
    <View style={styles.container}>
      <Text style={styles.emoji}>⛺</Text>
      <Text style={styles.title}>Lietaus vaikų renginiai</Text>
      <Text style={styles.subtitle}>Stovyklos veiklų kalendorius</Text>

      {googleNeedsDevelopmentBuild ? (
        <Text style={styles.notice}>
          „Google“ prisijungimui „iPhone“ reikia programėlės kūrimo versijos.
        </Text>
      ) : (
        <Pressable
          style={[styles.button, signingIn && styles.buttonDisabled]}
          onPress={signInWithGoogle}
          disabled={signingIn}
        >
          <Text style={styles.buttonText}>Prisijungti su Google</Text>
        </Pressable>
      )}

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
              disabled={signingIn || !email.trim() || !password}
            >
              <Text style={styles.buttonText}>Prisijungti</Text>
            </Pressable>
            <Pressable
              style={[styles.smallButton, styles.secondaryButton, { flex: 1 }]}
              onPress={signUpWithEmail}
              disabled={signingIn || !email.trim() || !password}
            >
              <Text style={styles.secondaryButtonText}>Sukurti paskyrą</Text>
            </Pressable>
          </View>
          <Pressable
            style={[styles.resendButton, (signingIn || !email.trim()) && styles.buttonDisabled]}
            onPress={resendConfirmation}
            disabled={signingIn || !email.trim()}
          >
            <Text style={styles.linkText}>Siųsti patvirtinimo laišką dar kartą</Text>
          </Pressable>
        </View>
      )}

      {signingIn ? <ActivityIndicator color="#2f6f4f" /> : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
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
    textAlign: 'center',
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
  resendButton: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  notice: {
    color: '#4b5563',
    marginTop: 12,
    textAlign: 'center',
    maxWidth: 320,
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
