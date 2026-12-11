import { useEffect, useRef, useState } from 'react';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage } from '@/components/camp-form';
import { completeAuthRedirect, forgetAuthRedirect } from '@/lib/redirect';
import { supabase } from '@/lib/supabase';

const invalidLink = 'Nuoroda nebegalioja arba atidaryta kitame įrenginyje. Paprašykite naujos ir atidarykite ją ten, kur jos prašėte.';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    code?: string;
    error?: string;
    error_code?: string;
    error_description?: string;
    '#'?: string;
  }>();
  const fragment = new URLSearchParams(params['#']);
  const callbackErrorCode = params.error_code ?? fragment.get('error_code');
  const callbackError = callbackErrorCode === 'otp_expired' ? invalidLink : (
    params.error_description ?? fragment.get('error_description') ??
    params.error ?? fragment.get('error')
  );
  const { code } = params;
  const [result, setResult] = useState<{ code?: string; error?: string; userId?: string }>();

  useEffect(() => {
    let active = true;
    completeAuthRedirect(code, callbackError)
      .then((recoveryUserId) => {
        if (!active) return;
        if (recoveryUserId) {
          setResult({ code, userId: recoveryUserId });
        } else {
          router.replace('/');
        }
      })
      .catch((e: unknown) => {
        if (!active) return;
        const authCode = e instanceof Error && 'code' in e ? e.code : null;
        const error = authCode === 'pkce_code_verifier_not_found' ||
          authCode === 'flow_state_expired' || authCode === 'flow_state_not_found'
          ? invalidLink
          : e instanceof Error ? e.message : 'Nepavyko atidaryti prisijungimo nuorodos.';
        setResult({ code, error });
      });

    return () => {
      active = false;
    };
  }, [code, callbackError, router]);

  if (code && result?.code === code && result.userId) {
    return (
      <NewPasswordForm
        key={code}
        userId={result.userId}
        onDone={() => {
          forgetAuthRedirect(code);
          router.replace('/');
        }}
      />
    );
  }

  const error = result?.code === code ? result?.error : null;
  return (
    <View style={styles.container}>
      {error ? (
        <>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Link href="/login" replace style={styles.link}>Grįžti į prisijungimą</Link>
        </>
      ) : (
        <ActivityIndicator size="large" color="#2f6f4f" />
      )}
    </View>
  );
}

function NewPasswordForm({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRequest = useRef(false);

  const savePassword = async () => {
    if (savingRequest.current) return;
    if (password.length < 6) {
      setError('Slaptažodis turi būti bent 6 simbolių.');
      return;
    }
    if (password !== confirmation) {
      setError('Slaptažodžiai nesutampa.');
      return;
    }

    savingRequest.current = true;
    setSaving(true);
    setError(null);
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || session?.user.id !== userId) {
        setError(invalidLink);
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError?.code === 'same_password') {
        setError('Pasirinkite slaptažodį, kurio dar nenaudojote šiai paskyrai.');
        return;
      }
      if (updateError?.code === 'weak_password') {
        setError('Pasirinkite stipresnį slaptažodį.');
        return;
      }
      if (updateError) throw updateError;

      onDone();
    } catch {
      setError('Nepavyko išsaugoti slaptažodžio. Bandykite dar kartą.');
    } finally {
      savingRequest.current = false;
      setSaving(false);
    }
  };

  return (
    <CampForm
      title="Naujas slaptažodis"
      onBack={() => { if (!savingRequest.current) onDone(); }}
      footer={(
        <CampAction disabled={saving || !password || !confirmation} onPress={savePassword}>
          {saving ? 'Saugoma…' : 'Išsaugoti slaptažodį'}
        </CampAction>
      )}
    >
      <CampField
        label="Naujas slaptažodis"
        value={password}
        onChangeText={setPassword}
        editable={!saving}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
      />
      <CampField
        label="Pakartokite naują slaptažodį"
        value={confirmation}
        onChangeText={setConfirmation}
        editable={!saving}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="off"
      />
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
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
