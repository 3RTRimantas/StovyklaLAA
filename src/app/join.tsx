import { useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { campErrorMessage } from '@/components/camp-form';
import { inviteToken } from '@/lib/camp-invites';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

export default function JoinScreen() {
  const { session, camp, loading: sessionLoading, refreshMembership } = useSession();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!sessionLoading && !session) {
    return <Redirect href="/login" />;
  }
  const join = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Įvesk pakvietimo kodą');
      return;
    }
    const token = inviteToken(trimmed);
    if (token) {
      router.push({ pathname: '/invite', params: { token } });
      return;
    }
    setError(null);
    setJoining(true);
    try {
      const { data: campId, error: rpcError } = await supabase.rpc('join_camp', {
        p_invite_code: trimmed,
      });
      if (rpcError) {
        throw new Error(
          rpcError.message.includes('nerastas') ? 'Toks pakvietimo kodas nerastas' : rpcError.message
        );
      }
      if ((await refreshMembership(campId))?.id !== campId) {
        throw new Error('Nepavyko įkelti stovyklos. Bandykite dar kartą.');
      }
      router.replace('/camp');
    } catch (e) {
      setError(campErrorMessage(e, 'Nepavyko prisijungti prie stovyklos.'));
    } finally {
      setJoining(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.emoji}>⛺</Text>
        <Text style={styles.title}>Prisijunk prie stovyklos</Text>
        <Text style={styles.subtitle}>
          Įvesk pakvietimo kodą, kurį davė stovyklos organizatorius
        </Text>

        <TextInput
          style={styles.input}
          value={code}
          onChangeText={setCode}
          accessibilityLabel="Pakvietimo kodas"
          placeholder="Pvz. K7M4PX"
          autoCapitalize="characters"
          autoCorrect={false}
          placeholderTextColor="#9ca3af"
        />

        <Pressable
          style={[styles.button, joining && styles.buttonDisabled]}
          onPress={join}
          disabled={joining}
        >
          {joining ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Prisijungti</Text>
          )}
        </Pressable>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        {camp && (
          <Pressable onPress={() => router.replace('/camps')} style={styles.signOut}>
            <Text style={styles.signOutText}>Renginiai</Text>
          </Pressable>
        )}

        <Pressable
          style={styles.signOut}
          onPress={() => supabase.auth.signOut({ scope: 'local' })}
        >
          <Text style={styles.signOutText}>Atsijungti</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#f7f7f8',
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emoji: {
    fontSize: 56,
    marginBottom: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1c1c1e',
  },
  subtitle: {
    fontSize: 15,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 32,
  },
  input: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 18,
    textAlign: 'center',
    letterSpacing: 2,
    color: '#1c1c1e',
  },
  button: {
    backgroundColor: '#2f6f4f',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 32,
    marginTop: 16,
    minWidth: 200,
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
    marginTop: 16,
    textAlign: 'center',
  },
  signOut: {
    marginTop: 48,
  },
  signOutText: {
    color: '#6b7280',
    fontSize: 14,
  },
});
