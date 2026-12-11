import { FunctionsHttpError } from '@supabase/supabase-js';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { invitationLimit, reviewInvitations } from '@/lib/invite-import';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/providers/session-provider';

type Delivery = { email: string; status: 'sent' | 'already_sent' | 'failed'; message?: string };

export default function ImportInvitationsScreen() {
  const { camp, role, session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (Platform.OS !== 'web' || role !== 'organizer' || !camp || !session) return <Redirect href="/" />;
  return <InvitationImport key={`${session.user.id}:${camp.id}`} campId={camp.id} campName={camp.name} />;
}

function InvitationImport({ campId, campName }: { campId: string; campName: string }) {
  const [input, setInput] = useState('');
  const [review, setReview] = useState<ReturnType<typeof reviewInvitations> | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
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
    if (file.size > 1_000_000) {
      setReview(null);
      setError('CSV failas gali būti iki 1 MB.');
      return;
    }
    setPreviewing(true);
    try {
      const csv = await file.text();
      setInput('');
      showPreview(csv, true);
    } catch {
      setReview(null);
      setError('Nepavyko atverti CSV failo.');
    } finally {
      setPreviewing(false);
    }
  }

  const pending = review?.valid.filter((email) =>
    !deliveries.some((delivery) => delivery.email === email && delivery.status !== 'failed')) ?? [];

  async function send() {
    if (busy || !pending.length || pending.length > invitationLimit) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error } = await supabase.functions.invoke<{ deliveries: Delivery[] }>('send-event-invites', {
        body: { campId, emails: pending },
      });
      if (error instanceof FunctionsHttpError) {
        const detail = await error.context.json().catch(() => null);
        if (typeof detail?.message === 'string') throw new Error(detail.message);
      }
      if (error || !data || !Array.isArray(data.deliveries)) throw new Error('Nepavyko išsiųsti pakvietimų. Bandykite dar kartą.');
      setDeliveries((previous) => [...previous.filter(({ email }) => !pending.includes(email)), ...data.deliveries]);
    } catch (reason) {
      setError(campErrorMessage(reason, 'Nepavyko išsiųsti pakvietimų.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CampForm title="Importuoti dalyvių pakvietimus">
      <CampMessage>{campName}</CampMessage>
      <CampField label="Įklijuokite el. pašto adresus" multiline value={input} editable={!busy && !previewing}
        onChangeText={(text) => { setInput(text); setReview(null); setDeliveries([]); setError(null); }} />
      <CampAction secondary disabled={busy || previewing || !input.trim()} onPress={() => showPreview(input, false)}>Peržiūrėti adresų sąrašą</CampAction>
      <input aria-label="Importuoti CSV failą" type="file" accept=".csv,text/csv" disabled={busy || previewing}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void loadCsv(file);
        }} />
      {review && (
        <>
          <CampMessage>{`Gavėjai (${review.valid.length})\n${review.valid.join('\n')}`}</CampMessage>
          {!!review.invalid.length && <CampMessage error>{`Netinkami (${review.invalid.length})\n${review.invalid.join('\n')}`}</CampMessage>}
          {!!review.duplicates.length && <CampMessage>{`Dublikatai (${review.duplicates.length})\n${review.duplicates.join('\n')}`}</CampMessage>}
          {review.valid.length > invitationLimit && <CampMessage error>{`Vienu metu siųskite iki ${invitationLimit} pakvietimų.`}</CampMessage>}
          <CampAction disabled={busy || !pending.length || pending.length > invitationLimit} onPress={send}>
            {busy ? 'Siunčiama…' : `Siųsti pakvietimus (${pending.length})`}
          </CampAction>
        </>
      )}
      {!!deliveries.length && (
        <CampMessage>{deliveries.map(({ email, status, message }) => `${email} · ${status === 'failed'
          ? message || 'siuntimas nepavyko' : status === 'already_sent' ? 'jau išsiųsta' : 'pateikta siųsti'}`).join('\n')}</CampMessage>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
  );
}
