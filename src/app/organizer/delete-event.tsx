import { FunctionsHttpError } from '@supabase/supabase-js';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampField, CampForm, CampMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { Camp } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function DeleteEventScreen() {
  const { campId } = useLocalSearchParams<{ campId: string }>();
  const { camp, role, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (!camp || camp.id !== campId || role !== 'organizer') return <Redirect href="/" />;
  return <ConfirmEventDeletion key={camp.id} camp={camp} />;
}

function ConfirmEventDeletion({ camp }: { camp: Camp }) {
  const router = useRouter();
  const { discardCamp, refreshMembership } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestInProgress = useRef(false);

  async function deleteEvent() {
    if (!confirming || name !== camp.name || requestInProgress.current) return;
    requestInProgress.current = true;
    setDeleting(true);
    setError(null);
    try {
      const { data, error } = await supabase.functions.invoke<{ deleted: boolean }>('delete-event', {
        body: { campId: camp.id, name },
      });
      if (error instanceof FunctionsHttpError) {
        const body = await error.context.json().catch(() => null);
        if (typeof body?.message === 'string') throw new Error(body.message);
      }
      if (error || data?.deleted !== true) throw new Error('Nepavyko ištrinti renginio. Atnaujinkite sąrašą ir bandykite dar kartą.');
      router.dismissTo('/');
      discardCamp(camp.id);
      void refreshMembership().catch(() => {});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Nepavyko ištrinti renginio.');
    } finally {
      requestInProgress.current = false;
      setDeleting(false);
    }
  }

  return (
    <CampForm title={confirming ? 'Patvirtinkite trynimą' : 'Ar ištrinti renginį?'} showBack={false}>
      <View style={styles.warning}>
        <Text style={styles.name}>{camp.name}</Text>
        <CampMessage>
          Bus visam laikui ištrintos veiklos, nuotraukos, dalyvių registracijos ir jų atsakymai, grupės,
          pakvietimai bei žinutės. Išsiųsti pakvietimai nebegalios.
        </CampMessage>
      </View>
      {confirming ? (
        <>
          <CampField
            label="Įrašykite renginio pavadinimą tiksliai taip, kaip nurodyta"
            value={name}
            onChangeText={setName}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!deleting}
          />
          {error && <CampMessage error>{error}</CampMessage>}
          <CampAction danger disabled={deleting || name !== camp.name} onPress={() => void deleteEvent()}>
            {deleting ? 'Trinama…' : 'Ištrinti visam laikui'}
          </CampAction>
        </>
      ) : (
        <CampAction danger secondary onPress={() => setConfirming(true)}>Tęsti trynimą</CampAction>
      )}
      <CampAction secondary disabled={deleting} onPress={() => router.dismissTo('/organizer/settings')}>
        Atšaukti
      </CampAction>
    </CampForm>
  );
}

const styles = StyleSheet.create({
  warning: {
    gap: 6, padding: 14, backgroundColor: '#fff4f2', borderRadius: 12, borderWidth: 1, borderColor: '#e1c0bd',
  },
  name: { color: '#761d19', fontSize: 17, fontWeight: '700' },
});
