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
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CampAction } from '@/components/camp-form';
import { canUseExpoGoOAuthRedirect, completeAuthRedirect, getAuthRedirectUrl } from '@/lib/redirect';
import { prepareNativePkce } from '@/lib/native-pkce';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

const isExpoGo = isRunningInExpoGo();
const useExternalGoogleBrowser = isExpoGo && Platform.OS === 'android';
const googleNeedsDevelopmentBuild = isExpoGo && !useExternalGoogleBrowser;
const confirmationNotice = 'Jei el. paštas dar nepatvirtintas, patikrinkite gautus laiškus. Jei paskyrą jau turite, prisijunkite turimu slaptažodžiu.';

export default function LoginScreen() {
  const { session, loading: sessionLoading } = useSession();
  const [signingIn, setSigningIn] = useState(false);
  const [emailAuth, setEmailAuth] = useState(googleNeedsDevelopmentBuild);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (sessionLoading) {
    return (
      <View style={styles.loading}>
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
      if (error?.code === 'invalid_credentials') {
        setShowPasswordReset(true);
        throw new Error('Patikrinkite el. paštą ir šiai programėlei nustatytą slaptažodį.');
      }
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
      if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
        throw new Error('Paskyra šiuo el. paštu jau sukurta. Pasirinkite „Prisijungti“.');
      }
      if (error) {
        throw error;
      }
      if (!data.session) {
        setNotice(confirmationNotice);
      }
    });

  const resetPassword = () =>
    runAuth(async () => {
      if (Platform.OS !== 'web') {
        prepareNativePkce();
      }
      const recipient = email.trim();
      const { error } = await supabase.auth.resetPasswordForEmail(recipient, {
        redirectTo: getAuthRedirectUrl(),
      });
      if (error?.code === 'over_email_send_rate_limit' || error?.code === 'over_request_rate_limit') {
        throw new Error('Per daug užklausų. Pabandykite po kelių minučių.');
      }
      if (error) {
        throw new Error('Nepavyko išsiųsti slaptažodžio atkūrimo laiško. Bandykite vėliau.');
      }
      const openLink = Platform.OS === 'web'
        ? 'Nuorodą atverkite toje pačioje naršyklėje, kurioje jos paprašėte.'
        : 'Nuorodą atverkite tame pačiame įrenginyje, kuriame jos paprašėte.';
      setNotice(`Jei šiuo adresu yra paskyra, slaptažodžio atkūrimo nuoroda išsiųsta į ${recipient}.\n\n${openLink}`);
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

  const emailActionDisabled = signingIn || !email.trim() || !password;
  const resendDisabled = signingIn || !email.trim();

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        bottomOffset={16}
      >
        <View style={styles.content}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>Lietaus vaikų renginiai</Text>
            <Text style={styles.subtitle}>Renginių ir veiklų kalendorius</Text>
          </View>

          {googleNeedsDevelopmentBuild ? (
            <Text style={styles.notice}>
              „Google“ prisijungimui „iPhone“ reikia programėlės kūrimo versijos.
            </Text>
          ) : (
            <CampAction disabled={signingIn} onPress={signInWithGoogle}>Prisijungti su Google</CampAction>
          )}

          {emailAuth ? (
            <View style={styles.emailForm}>
              <TextInput
                accessibilityLabel="El. paštas"
                style={styles.input}
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  setShowPasswordReset(false);
                  setError(null);
                  setNotice(null);
                }}
                editable={!signingIn}
                placeholder="El. paštas"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                placeholderTextColor="#68736d"
              />
              <TextInput
                accessibilityLabel="Slaptažodis"
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Slaptažodis (min. 6 simboliai)"
                secureTextEntry
                autoCapitalize="none"
                placeholderTextColor="#68736d"
              />
              <CampAction disabled={emailActionDisabled} onPress={signInWithEmail}>Prisijungti</CampAction>
              <CampAction secondary disabled={emailActionDisabled} onPress={signUpWithEmail}>Sukurti paskyrą</CampAction>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: resendDisabled }}
                style={[styles.linkButton, resendDisabled && styles.disabled]}
                onPress={resendConfirmation}
                disabled={resendDisabled}
              >
                <Text style={styles.linkText}>Siųsti patvirtinimo laišką dar kartą</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable accessibilityRole="button" style={styles.linkButton} onPress={() => setEmailAuth(true)}>
              <Text style={styles.linkText}>arba prisijungti el. paštu</Text>
            </Pressable>
          )}

          {signingIn && <ActivityIndicator color="#2f6f4f" />}
          {notice && <Text style={styles.notice}>{notice}</Text>}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {showPasswordReset && (
            <Pressable
              accessibilityRole="button"
              accessibilityHint="Siunčia slaptažodžio atkūrimo laišką į įvestą el. paštą"
              accessibilityState={{ disabled: resendDisabled }}
              style={[styles.linkButton, resendDisabled && styles.disabled]}
              onPress={resetPassword}
              disabled={resendDisabled}
            >
              <Text style={styles.linkText}>Pamiršau slaptažodį</Text>
            </Pressable>
          )}
        </View>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f7f7f8' },
  scroll: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center', backgroundColor: '#f7f7f8' },
  container: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 28,
  },
  content: { width: '100%', maxWidth: 360, gap: 16 },
  heading: { gap: 6, marginBottom: 8 },
  title: { textAlign: 'center', fontSize: 28, fontWeight: '700', color: '#1c1c1e' },
  subtitle: { textAlign: 'center', fontSize: 16, color: '#6b7280' },
  linkButton: { alignSelf: 'center', paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' },
  linkText: { color: '#2f6f4f', fontSize: 14, textAlign: 'center', textDecorationLine: 'underline' },
  disabled: { opacity: 0.6 },
  notice: { color: '#4b5563', textAlign: 'center' },
  emailForm: { gap: 10 },
  input: {
    minHeight: 48,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#1c1c1e',
  },
  error: { color: '#a12922', textAlign: 'center' },
});
