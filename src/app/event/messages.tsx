import { uuid } from 'expo';
import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { CampMessageEntry, CampParticipant } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

const pageSize = 40;
const messageTime = new Intl.DateTimeFormat('lt-LT', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Vilnius',
});

export default function EventMessagesScreen() {
  const { camp, role, session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (!camp || !role || !session) return <Redirect href="/" />;
  const userId = session.user.id;
  return role === 'organizer' ? (
    <OrganizerMessages key={`${userId}:${camp.id}`} campId={camp.id} userId={userId} />
  ) : (
    <Thread key={`${userId}:${camp.id}`} campId={camp.id} participantId={userId} userId={userId} />
  );
}

function OrganizerMessages({ campId, userId }: { campId: string; userId: string }) {
  const [roster, setRoster] = useState<CampParticipant[] | null>(null);
  const [selected, setSelected] = useState<CampParticipant | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState(false);

  useFocusEffect(useCallback(() => {
    let active = true;
    void supabase.rpc('list_camp_participants', { p_camp_id: campId }).then(({ data, error }) => {
      if (!active) return;
      setError(Boolean(error));
      setRoster(error ? [] : data as CampParticipant[]);
    });
    return () => { active = false; };
  }, [campId]));

  if (selected) {
    return <Thread key={selected.user_id} campId={campId} userId={userId} participantId={selected.user_id}
      recipient={selected.display_name || selected.email || 'Dalyvis'} onBack={() => setSelected(null)} />;
  }

  const query = filter.trim().toLowerCase();
  const people = roster?.filter(({ display_name, email }) =>
    display_name.toLowerCase().includes(query) || email?.toLowerCase().includes(query))
    .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''));
  return (
    <CampForm title="Dalyvių žinutės">
      <CampField label="Ieškoti dalyvio pagal vardą ar el. paštą" value={filter} onChangeText={setFilter} />
      {roster === null ? <ActivityIndicator /> : error ? <CampMessage error>Nepavyko įkelti dalyvių.</CampMessage>
        : !people?.length && <CampMessage>Dalyvių nerasta.</CampMessage>}
      {people?.map((person) => (
        <View key={person.user_id} style={styles.message}>
          <CampAction secondary onPress={() => setSelected(person)}>
            {person.email ? `${person.display_name || 'Dalyvis'} · ${person.email}` : person.display_name || 'Dalyvis'}
          </CampAction>
          {person.last_message_at && <Text style={styles.meta}>{`Paskutinė žinutė · ${messageTime.format(new Date(person.last_message_at))}`}</Text>}
        </View>
      ))}
    </CampForm>
  );
}

function Thread({ campId, participantId, userId, recipient, onBack }: {
  campId: string;
  participantId: string;
  userId: string;
  recipient?: string;
  onBack?: () => void;
}) {
  const [entries, setEntries] = useState<CampMessageEntry[] | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const loadRequest = useRef(0);
  const pendingId = useRef<string | null>(null);
  const sending = useRef(false);

  const load = useCallback(async () => {
    const version = ++loadRequest.current;
    const { data, error } = await supabase.from('messages').select('id, sender_id, body, sent_at')
      .eq('camp_id', campId).eq('participant_id', participantId)
      .order('sent_at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    if (version !== loadRequest.current) return;
    setLoadError(Boolean(error));
    if (!error) setEntries(data);
  }, [campId, participantId, limit]);

  useFocusEffect(useCallback(() => {
    void load();
    const refresh = setInterval(() => { void load(); }, 30_000);
    return () => { clearInterval(refresh); loadRequest.current++; };
  }, [load]));

  async function send() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setSendError(null);
    pendingId.current ??= uuid.v4();
    try {
      const { error } = await supabase.rpc('send_camp_message', {
        p_camp_id: campId, p_participant_id: participantId, p_id: pendingId.current, p_body: draft.trim(),
      });
      if (error) throw error;
      pendingId.current = null;
      setDraft('');
      await load();
    } catch (reason) {
      setSendError(campErrorMessage(reason, 'Nepavyko išsiųsti žinutės. Bandykite dar kartą.'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <CampForm title={recipient ? `Pokalbis su ${recipient}` : 'Žinutės organizatoriams'} onBack={onBack}>
      <CampField label="Žinutė" value={draft} multiline maxLength={2000} editable={!busy} onChangeText={(text) => {
        pendingId.current = null;
        setDraft(text);
      }} />
      <CampAction disabled={busy || !draft.trim()} onPress={send}>{busy ? 'Siunčiama…' : 'Siųsti žinutę'}</CampAction>
      {sendError && <CampMessage error>{sendError}</CampMessage>}
      <CampAction secondary onPress={load}>Atnaujinti pokalbį</CampAction>
      {loadError && <CampMessage error>Nepavyko atnaujinti pokalbio.</CampMessage>}
      {!entries && !loadError && <ActivityIndicator />}
      {entries?.length === 0 && <CampMessage>Žinučių dar nėra.</CampMessage>}
      {entries?.map((entry) => (
        <View key={entry.id} style={[styles.message, entry.sender_id === userId && styles.own]}>
          <Text style={styles.meta}>
            {entry.sender_id === userId ? 'Jūs' : entry.sender_id === participantId ? recipient : 'Organizatorius'} · {messageTime.format(new Date(entry.sent_at))}
          </Text>
          <Text selectable style={styles.body}>{entry.body}</Text>
        </View>
      ))}
      {entries?.length === limit && limit < 1000 && (
        <CampAction secondary onPress={() => setLimit(limit + pageSize)}>Rodyti senesnes žinutes</CampAction>
      )}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  message: { backgroundColor: '#fff', borderRadius: 10, padding: 12, gap: 5 },
  own: { backgroundColor: '#e8f0ec' },
  meta: { color: '#47594e', fontSize: 13, fontWeight: '600' },
  body: { color: '#1c1c1e', fontSize: 16, lineHeight: 23 },
});
