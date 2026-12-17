import * as Linking from 'expo-linking';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { sendCampInvitations, validInviteName } from '@/lib/camp-invites';
import { supabase } from '@/lib/supabase';
import type { Camp, CampRole, InviteRecipient } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

const androidDownloadUrl = process.env.EXPO_PUBLIC_ANDROID_DOWNLOAD_URL?.trim();

export default function InviteOrganizerScreen() {
  const { camp, role, session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (role !== 'organizer' || !camp || !session) return <Redirect href="/" />;
  return <InviteComposer key={`${camp.id}:${session.user.id}`} camp={camp} canInviteOrganizers={camp.created_by === session.user.id} />;
}

function InviteComposer({ camp, canInviteOrganizers }: { camp: Camp; canInviteOrganizers: boolean }) {
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [role, setRole] = useState<CampRole>('participant');
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [invitation, setInvitation] = useState<(InviteRecipient & { token: string; code: string; role: CampRole }) | null>(null);

  const isWeb = Platform.OS === 'web';
  const busy = saving || sending;
  const recipient = email.trim().toLowerCase();
  const validRecipient = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient);
  const namesValid = validInviteName(firstName) && validInviteName(lastName);
  const contact = { email: recipient, firstName: firstName.trim(), lastName: lastName.trim() };

  async function createInvite() {
    if (busy) return;
    if (!validRecipient) return setError('Įveskite galiojantį el. pašto adresą.');
    if (!namesValid) return setError('Įrašykite gavėjo vardą ir pavardę.');
    setSaving(true);
    setError(null);
    setCopied(false);
    try {
      const { data, error } = await supabase.rpc('prepare_named_camp_invite', {
        p_camp_id: camp.id, p_email: recipient, p_role: role,
        p_first_name: contact.firstName, p_last_name: contact.lastName,
      }).single<{ token: string; code: string }>();
      if (error) throw error;
      setInvitation({ ...data, ...contact, role });
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko sukurti pakvietimo.'));
    } finally {
      setSaving(false);
    }
  }

  async function sendInvite() {
    if (busy || sentMessage) return;
    if (!validRecipient) return setError('Įveskite galiojantį el. pašto adresą.');
    if (!namesValid) return setError('Įrašykite gavėjo vardą ir pavardę.');
    setSending(true);
    setError(null);
    try {
      const [delivery] = await sendCampInvitations(camp.id, [contact], role);
      if (delivery?.status === 'sent') setSentMessage(`Pakvietimas perduotas pašto serveriui. Gavėjas ${recipient}.`);
      else if (delivery?.status === 'already_sent') setSentMessage(`Pakvietimas adresu ${recipient} jau buvo pateiktas siųsti.`);
      else throw new Error(delivery?.message || 'Nepavyko išsiųsti pakvietimo.');
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsiųsti pakvietimo.'));
    } finally {
      setSending(false);
    }
  }

  function resetInvite() {
    setInvitation(null);
    setEmail('');
    setFirstName('');
    setLastName('');
    setError(null);
    setSentMessage(null);
    setCopied(false);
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
    <CampForm title="Kviesti į renginį">
      {sentMessage ? (
        <>
          <CampMessage>{sentMessage}</CampMessage>
          <CampAction secondary onPress={resetInvite}>Kurti kitą pakvietimą</CampAction>
        </>
      ) : invitation ? (
        <>
          <CampMessage>{`Pakvietimas paruoštas. Gavėjas ${invitation.firstName} ${invitation.lastName} (${invitation.email}).`}</CampMessage>
          {isWeb && <CampAction disabled={busy} onPress={sendInvite}>{sending ? 'Siunčiama…' : 'Siųsti per „Hostinger“'}</CampAction>}
          <CampAction secondary={isWeb} disabled={busy} onPress={openEmail}>Atverti el. laišką</CampAction>
          <CampAction secondary disabled={busy} onPress={shareInvite}>{isWeb ? 'Kopijuoti pakvietimą' : 'Bendrinti pakvietimą'}</CampAction>
          {copied && <CampMessage>Pakvietimas nukopijuotas.</CampMessage>}
          <CampAction secondary disabled={busy} onPress={resetInvite}>Kurti kitą pakvietimą</CampAction>
        </>
      ) : (
        <>
          <CampField label="Vardas" value={firstName} onChangeText={setFirstName} autoCapitalize="words" maxLength={80} editable={!busy} />
          <CampField label="Pavardė" value={lastName} onChangeText={setLastName} autoCapitalize="words" maxLength={80} editable={!busy} />
          <CampField label="Gavėjo el. paštas" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} value={email} onChangeText={setEmail} editable={!busy} />
          {canInviteOrganizers && (
            <View style={styles.roles}>
              {(['participant', 'organizer'] as const).map((value) => (
                <Pressable key={value} accessibilityRole="radio" accessibilityState={{ selected: role === value }}
                  onPress={() => setRole(value)} disabled={busy}
                  style={[styles.role, role === value && styles.selected]}>
                  <Text style={styles.roleText}>{value === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <CampMessage>Vardas, pavardė ir el. paštas privalomi. Renginio sąraše bus rodomas čia nurodytas vardas ir pavardė.</CampMessage>
          {isWeb && <CampAction disabled={busy} onPress={sendInvite}>{sending ? 'Siunčiama…' : 'Siųsti pakvietimą'}</CampAction>}
          <CampAction secondary={isWeb} disabled={busy} onPress={createInvite}>
            {saving ? 'Kuriama…' : isWeb ? 'Paruošti rankiniam siuntimui' : 'Sukurti pakvietimą'}
          </CampAction>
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
