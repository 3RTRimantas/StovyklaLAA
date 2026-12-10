import { useFocusEffect, Redirect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Linking } from 'react-native';

import { CampAction, CampForm, CampMessage } from '@/components/camp-form';
import { canUsePushReminders, readPushReminders, updatePushReminders } from '@/lib/push-reminders';
import { useSession } from '@/providers/session-provider';

export default function RemindersScreen() {
  const { session, loading } = useSession();
  if (loading) return <ActivityIndicator />;
  if (!session) return <Redirect href="/login" />;

  if (!canUsePushReminders) {
    return (
      <CampForm title="Priminimai">
        <CampMessage>Priminimai veikia „Android“ programėlės versijoje su įjungtu pranešimų siuntimu.</CampMessage>
      </CampForm>
    );
  }
  return <ReminderSettings key={session.user.id} userId={session.user.id} />;
}

function ReminderSettings({ userId }: { userId: string }) {
  const working = useRef(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const value = await readPushReminders();
      if (isActive() && !working.current) setEnabled(value);
    } catch {
      if (isActive() && !working.current) setError('Nepavyko patikrinti priminimų būsenos.');
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void refresh(() => active);
    return () => { active = false; };
  }, [refresh]));

  async function toggleReminders() {
    if (working.current || enabled === null) return;
    working.current = true;
    setSaving(true);
    setError(null);
    setPermissionDenied(false);
    try {
      const result = await updatePushReminders(userId, !enabled);
      if (result === 'permission-denied') {
        setPermissionDenied(true);
      } else {
        setEnabled(!enabled);
      }
    } catch {
      setError('Nepavyko pakeisti priminimų nustatymo. Bandykite dar kartą.');
    } finally {
      working.current = false;
      setSaving(false);
    }
  }

  return (
    <CampForm title="Priminimai">
      <CampMessage>Gausite priminimus apie veiklas, kurias pažymėjote „Dalyvausiu“. Rytojaus veiklų sąrašas siunčiamas 20:00 Lietuvos laiku, o apie kiekvieną veiklą primenama likus 30 min.</CampMessage>
      {enabled === null ? (
        error ? <CampAction onPress={() => { setError(null); void refresh(); }}>Bandyti dar kartą</CampAction>
          : <ActivityIndicator />
      ) : (
        <>
          <CampMessage>{enabled ? 'Priminimai šiame telefone įjungti.' : 'Priminimai šiame telefone išjungti.'}</CampMessage>
          <CampAction disabled={saving} onPress={toggleReminders}>
            {saving ? 'Saugoma…' : enabled ? 'Išjungti priminimus' : 'Įjungti priminimus'}
          </CampAction>
        </>
      )}
      {permissionDenied && (
        <>
          <CampMessage>Suteikite leidimą rodyti pranešimus telefono nustatymuose ir bandykite dar kartą.</CampMessage>
          <CampAction secondary onPress={() => void Linking.openSettings().catch(() => {
            setError('Nepavyko atverti telefono nustatymų.');
          })}>Telefono nustatymai</CampAction>
        </>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
  );
}
