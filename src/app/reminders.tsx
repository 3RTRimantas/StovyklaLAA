import { useFocusEffect, Redirect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking } from 'react-native';

import { CampAction, CampForm, CampMessage } from '@/components/camp-form';
import { canUsePushReminders, readPushReminders, updatePushReminders } from '@/lib/push-reminders';
import type { PushReminderState } from '@/lib/push-reminders';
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
  const [state, setState] = useState<PushReminderState | null>(null);
  const [saving, setSaving] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const value = await readPushReminders(userId);
      if (isActive() && !working.current) {
        setState(value);
        setError(null);
        if (value.permission === 'granted') setPermissionDenied(false);
      }
    } catch {
      if (isActive() && !working.current) setError('Nepavyko patikrinti priminimų būsenos.');
    }
  }, [userId]);

  useFocusEffect(useCallback(() => {
    let active = true;
    const refreshIfIdle = () => {
      if (!working.current) void refresh(() => active);
    };
    refreshIfIdle();
    const foreground = AppState.addEventListener('change', (status) => {
      if (status === 'active') refreshIfIdle();
    });
    return () => {
      active = false;
      foreground.remove();
    };
  }, [refresh]));

  async function toggleReminders(enable: boolean) {
    if (working.current || state === null) return;
    working.current = true;
    setSaving(true);
    setError(null);
    setPermissionDenied(false);
    try {
      const value = await updatePushReminders(userId, enable);
      setState(value);
      setPermissionDenied(enable && value.permission !== 'granted');
    } catch {
      setError('Nepavyko pakeisti priminimų nustatymo. Bandykite dar kartą.');
    } finally {
      working.current = false;
      setSaving(false);
    }
  }

  const enabled = state?.optedIn && state.permission === 'granted';
  const blocked = state?.permission === 'blocked';

  return (
    <CampForm title="Priminimai">
      <CampMessage>Gausite priminimus apie veiklas, kurias pažymėjote „Dalyvausiu“. Rytojaus veiklų sąrašas siunčiamas 20:00 Lietuvos laiku, o apie kiekvieną veiklą primenama likus 30 min.</CampMessage>
      {state === null ? (
        error ? <CampAction onPress={() => { setError(null); void refresh(); }}>Bandyti dar kartą</CampAction>
          : <ActivityIndicator />
      ) : (
        <>
          <CampMessage>{enabled ? 'Priminimai šiame telefone įjungti.'
            : blocked ? 'Telefono nustatymuose pranešimai išjungti.'
              : 'Priminimai šiame telefone išjungti.'}</CampMessage>
          {!enabled && !blocked && (
            <CampAction disabled={saving} onPress={() => void toggleReminders(true)}>
              {saving ? 'Saugoma…' : 'Įjungti priminimus'}
            </CampAction>
          )}
          {state.optedIn && (
            <CampAction secondary={!enabled} disabled={saving} onPress={() => void toggleReminders(false)}>
              Išjungti priminimus
            </CampAction>
          )}
        </>
      )}
      {(blocked || permissionDenied) && (
        <>
          <CampMessage>Telefono nustatymuose atverkite „Pranešimai“ ir leiskite programėlei juos rodyti.</CampMessage>
          <CampAction secondary onPress={() => void Linking.openSettings().catch(() => {
            setError('Nepavyko atverti telefono nustatymų.');
          })}>Telefono nustatymai</CampAction>
        </>
      )}
      {error && <CampMessage error>{error}</CampMessage>}
    </CampForm>
  );
}
