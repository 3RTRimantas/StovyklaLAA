import { Redirect } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { sendCampInvitations } from '@/lib/camp-invites';
import type { InviteDelivery } from '@/lib/camp-invites';
import { formatEventDates } from '@/lib/format';
import { invitationLimit, reviewInvitations } from '@/lib/invite-import';
import type { Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function ImportInvitationsScreen() {
  const { camp, role, session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (Platform.OS !== 'web' || role !== 'organizer' || !camp || !session) return <Redirect href="/" />;
  return <InvitationImport key={`${session.user.id}:${camp.id}`} camp={camp} />;
}

function InvitationImport({ camp }: { camp: Camp }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [review, setReview] = useState<ReturnType<typeof reviewInvitations> | null>(null);
  const [deliveries, setDeliveries] = useState<InviteDelivery[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  function showPreview(text: string, csv: boolean) {
    setError(null);
    setReview(null);
    setDeliveries([]);
    try {
      setReview(reviewInvitations(text, csv));
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko perskaityti adresų sąrašo.'));
    }
  }

  async function loadCsv(file: File) {
    setFileName(null);
    setReview(null);
    setDeliveries([]);
    setError(null);
    if (file.size > 1_000_000) {
      setError('CSV failas gali būti iki 1 MB.');
      return;
    }
    setPreviewing(true);
    try {
      const csv = await file.text();
      setInput('');
      setFileName(file.name);
      showPreview(csv, true);
    } catch {
      setError('Nepavyko atverti CSV failo.');
    } finally {
      setPreviewing(false);
    }
  }

  const pending = review?.valid.filter((email) =>
    !deliveries.some((delivery) => delivery.email === email && delivery.status !== 'failed')) ?? [];

  async function send() {
    if (busy || !pending.length) return;
    setBusy(true);
    setError(null);
    try {
      for (let offset = 0; offset < pending.length; offset += invitationLimit) {
        const emails = pending.slice(offset, offset + invitationLimit);
        const batch = await sendCampInvitations(camp.id, emails);
        setDeliveries((previous) => [...previous.filter(({ email }) => !emails.includes(email)), ...batch]);
      }
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsiųsti pakvietimų.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CampForm title="Importuoti dalyvių pakvietimus">
      <View style={styles.destination}>
        <Text style={styles.destinationLabel}>Renginys, į kurį kviečiate</Text>
        <Text style={styles.eventName}>{camp.name}</Text>
        <Text style={styles.eventDates}>{formatEventDates(camp.starts_on, camp.ends_on)}</Text>
      </View>
      <View style={styles.panel}>
        <CampField
          label="Įklijuokite el. pašto adresus"
          placeholder={'ona@example.com\njonas@example.com'}
          multiline
          value={input}
          editable={!busy && !previewing}
          onChangeText={(text) => {
            setInput(text);
            setFileName(null);
            setReview(null);
            setDeliveries([]);
            setError(null);
          }}
        />
        <CampMessage>Rašykite po vieną adresą eilutėje arba atskirkite adresus tarpais, kableliais ar kabliataškiais.</CampMessage>
        <CampAction secondary disabled={busy || previewing || !input.trim()} onPress={() => showPreview(input, false)}>
          Peržiūrėti adresų sąrašą
        </CampAction>
      </View>
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Arba įkelkite CSV failą</Text>
        <CampMessage>
          Faile kiekvienam gavėjui skirkite atskirą eilutę. Jei yra keli stulpeliai, adresų stulpelį pavadinkite „email“ arba „El. paštas“.
        </CampMessage>
        <input ref={fileInput} hidden aria-label="CSV failas" type="file" accept=".csv,text/csv" disabled={busy || previewing}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void loadCsv(file);
          }} />
        <CampAction secondary disabled={busy || previewing} onPress={() => fileInput.current?.click()}>
          {previewing ? 'Skaitomas failas…' : 'Pasirinkti CSV failą'}
        </CampAction>
        {fileName && <CampMessage>{fileName}</CampMessage>}
      </View>
      {!review && (
        <CampMessage>Peržiūroje patikrinkite gavėjus. Laiškai išsiunčiami paspaudus „Siųsti pakvietimus“.</CampMessage>
      )}
      {review && (
        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>Pakvietimų peržiūra</Text>
          <CampMessage>{`Gavėjai (${review.valid.length})\n${review.valid.join('\n')}`}</CampMessage>
          {!!review.invalid.length && <CampMessage error>{`Netinkami (${review.invalid.length})\n${review.invalid.join('\n')}`}</CampMessage>}
          {!!review.duplicates.length && (
            <CampMessage>{`Pasikartojantys adresai (${review.duplicates.length})\n${review.duplicates.join('\n')}`}</CampMessage>
          )}
          <Text style={styles.sectionTitle}>{`Pakvietimai į „${camp.name}“`}</Text>
          <CampAction disabled={busy || !pending.length} onPress={send}>
            {busy ? 'Siunčiama…' : `Siųsti pakvietimus (${pending.length})`}
          </CampAction>
        </View>
      )}
      {!!deliveries.length && (
        <CampMessage>{deliveries.map(({ email, status, message }) => `${email} · ${status === 'failed'
          ? message || 'siuntimas nepavyko' : status === 'already_sent' ? 'jau išsiųsta' : 'pateikta siųsti'}`).join('\n')}</CampMessage>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  destination: {
    padding: 16, gap: 4, backgroundColor: '#e8f0ec', borderColor: '#c4d9cc', borderWidth: 1, borderRadius: 12,
  },
  destinationLabel: { color: '#215338', fontSize: 14, fontWeight: '600' },
  eventName: { color: '#193326', fontSize: 22, fontWeight: '700' },
  eventDates: { color: '#435b4e', fontSize: 14 },
  panel: {
    gap: 10, padding: 14, backgroundColor: '#fff', borderColor: '#dce4df', borderWidth: 1, borderRadius: 12,
  },
  sectionTitle: { color: '#26332a', fontSize: 16, fontWeight: '700' },
});
