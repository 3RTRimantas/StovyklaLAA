import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CampAction, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { clearPendingInvite, inviteToken, keepPendingInvite } from '@/lib/camp-invites';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

export default function InviteScreen() {
  const { token: rawToken } = useLocalSearchParams<{ token?: string }>();
  const token = inviteToken(typeof rawToken === 'string' ? rawToken : undefined);
  const router = useRouter();
  const { session, loading, refreshMembership } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <ActivityIndicator />;
  if (!token) return <Redirect href="/join" />;
  const validToken = token;

  async function signInWithRecipient() {
    setBusy(true);
    setError(null);
    try {
      await keepPendingInvite(validToken);
      if (session) {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }
      router.replace('/login');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko tęsti prisijungimo. Bandykite dar kartą.'));
    } finally {
      setBusy(false);
    }
  }

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const { data: campId, error } = validToken.length === 6
        ? await supabase.rpc('accept_camp_invite_code', { p_code: validToken })
        : await supabase.rpc('accept_camp_invite', { p_token: validToken });
      if (error) throw error;
      const selected = await refreshMembership(campId);
      if (selected?.id !== campId) throw new Error('Pakvietimas priimtas. Paspausk dar kartą, kad atvertum stovyklą.');
      await clearPendingInvite().catch(() => {});
      router.replace('/camp');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko priimti pakvietimo.'));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (busy) return;
    await clearPendingInvite().catch(() => {});
    router.replace('/');
  }

  return (
    <CampForm title="Pakvietimas į stovyklą" onBack={cancel}>
      {session ? (
        <>
          <CampMessage>{`Prisijungta su ${session.user.email ?? 'tavo paskyra'}.`}</CampMessage>
          <CampAction disabled={busy} onPress={accept}>{busy ? 'Tikrinama…' : 'Priimti pakvietimą'}</CampAction>
          <CampAction secondary disabled={busy} onPress={signInWithRecipient}>Keisti paskyrą</CampAction>
        </>
      ) : (
        <>
          <CampMessage>Prisijunk su el. paštu, į kurį gavai pakvietimą.</CampMessage>
          <CampAction disabled={busy} onPress={signInWithRecipient}>Prisijungti</CampAction>
        </>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
      <CampAction secondary disabled={busy} onPress={cancel}>Atšaukti</CampAction>
    </CampForm>
  );
}
