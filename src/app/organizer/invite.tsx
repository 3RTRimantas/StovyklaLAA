import * as Linking from 'expo-linking';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { Camp, CampRole } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

const androidDownloadUrl = process.env.EXPO_PUBLIC_ANDROID_DOWNLOAD_URL?.trim();

export default function InviteOrganizerScreen() {
  const { camp, role, session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (role !== 'organizer' || !camp || !session) return <Redirect href="/" />;
  return <InviteComposer key={camp.id} camp={camp} canInviteOrganizers={camp.created_by === session.user.id} />;
}

function InviteComposer({ camp, canInviteOrganizers }: { camp: Camp; canInviteOrganizers: boolean }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CampRole>('participant');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [invitation, setInvitation] = useState<{ token: string; code: string; email: string; role: CampRole } | null>(null);

  async function createInvite() {
    const recipient = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      setError('Įveskite galiojantį el. pašto adresą.');
      return;
    }
    setSaving(true);
    setError(null);
    setCopied(false);
    try {
      const { data, error } = await supabase.rpc('create_camp_invite_with_code', {
        p_camp_id: camp.id, p_email: recipient, p_role: role,
      }).single<{ token: string; code: string }>();
      if (error) throw error;
      setInvitation({ ...data, email: recipient, role });
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko sukurti pakvietimo.'));
    } finally {
      setSaving(false);
    }
  }

  const subject = `Kvietimas į renginį „${camp.name}“`;
  const webInvitation = invitation ? `https://event.abuklik.lt/invite?token=${encodeURIComponent(invitation.token)}` : '';
  const body = invitation ? [
    'Sveiki!',
    invitation.role === 'organizer'
      ? `Kviečiame organizuoti renginį „${camp.name}“.`
      : `Kviečiame dalyvauti renginyje „${camp.name}“.`,
    `Pakvietimo kodas: ${invitation.code}\nPrisijungimo el. paštas: ${invitation.email}`,
    `Atverti pakvietimą naršyklėje:\n${webInvitation}`,
    androidDownloadUrl?.startsWith('https://')
      ? `Atsisiųsti „Lietaus vaikų renginius“ („Android“):\n${androidDownloadUrl}`
      : null,
    Platform.OS !== 'web'
      ? `Atverti pakvietimą programėlėje „Lietaus vaikų renginiai“:\n${Linking.createURL('invite', { queryParams: { token: invitation.token } })}`
      : null,
    'Prisijunkite nurodytu el. pašto adresu. Kodą galima įvesti svetainėje arba programėlėje.',
    'Pakvietimas galioja 7 dienas nuo sukūrimo.',
  ].filter(Boolean).join('\n\n') : '';

  async function openEmail() {
    if (!invitation) return;
    const recipient = encodeURIComponent(invitation.email).replace('%40', '@');
    try {
      const emailBody = body.replace(/\r?\n/g, '\r\n');
      await Linking.openURL(`mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`);
    } catch {
      setError('Nepavyko atverti pašto programos. Gali bendrinti pakvietimą.');
    }
  }

  async function shareInvite() {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(`${subject}\n\n${body}`);
        setCopied(true);
        return;
      }
      await Share.share({ title: subject, message: body });
    } catch {
      setError('Nepavyko bendrinti pakvietimo. Gali atverti el. laišką.');
    }
  }

  return (
    <CampForm title="Kviesti į stovyklą">
      {invitation ? (
        <>
          <CampMessage>{`Pakvietimas paruoštas. Gavėjas ${invitation.email}.`}</CampMessage>
          <CampAction onPress={openEmail}>Atverti el. laišką</CampAction>
          <CampAction secondary onPress={shareInvite}>{Platform.OS === 'web' ? 'Kopijuoti pakvietimą' : 'Bendrinti pakvietimą'}</CampAction>
          {copied && <CampMessage>Pakvietimas nukopijuotas.</CampMessage>}
          <CampAction secondary onPress={() => { setInvitation(null); setEmail(''); setError(null); }}>Kurti kitą pakvietimą</CampAction>
        </>
      ) : (
        <>
          <CampField label="Gavėjo el. paštas" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={email} onChangeText={setEmail} editable={!saving} />
          {canInviteOrganizers && (
            <View style={styles.roles}>
              {(['participant', 'organizer'] as const).map((value) => (
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: role === value }}
                  onPress={() => setRole(value)} disabled={saving}
                  style={[styles.role, role === value && styles.selected]}>
                  <Text style={styles.roleText}>{value === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <CampMessage>Pakvietimą galės priimti tik šiuo el. paštu prisijungęs gavėjas.</CampMessage>
          <CampAction disabled={saving} onPress={createInvite}>{saving ? 'Kuriama…' : 'Sukurti pakvietimą'}</CampAction>
        </>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  roles: { flexDirection: 'row', gap: 8 },
  role: { flex: 1, padding: 11, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#cbd8d0', alignItems: 'center' },
  selected: { backgroundColor: '#e8f0ec', borderColor: '#2f6f4f' },
  roleText: { color: '#1f4d36', fontSize: 15 },
});
