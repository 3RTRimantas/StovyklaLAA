import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { CampAction, CampMessage } from '@/components/camp-form';
import { supabase } from '@/lib/supabase';
import type { ActivityAttendanceSummary, ActivityRegistrationEntry } from '@/lib/types';

interface AttendanceTarget {
  kind: 'event' | 'activity';
  id: string;
}

export function AttendanceSummary({ kind, id, revision = 0 }: AttendanceTarget & { revision?: number }) {
  const [result, setResult] = useState<{ key: string; summary: ActivityAttendanceSummary | null }>();
  const [expanded, setExpanded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const requestKey = `${kind}:${id}:${revision}:${refresh}`;
  const summary = result?.key === requestKey ? result.summary : undefined;

  useFocusEffect(useCallback(() => {
    let active = true;
    const request = kind === 'event'
      ? supabase.rpc('get_event_attendance_summary', { p_camp_id: id })
      : supabase.rpc('get_activity_attendance_summary', { p_activity_id: id });
    void request.maybeSingle()
      .then(
        ({ data, error }) => {
          if (active) setResult({ key: requestKey, summary: error ? null : data as ActivityAttendanceSummary | null });
        },
        () => {
          if (active) setResult({ key: requestKey, summary: null });
        }
      );
    return () => { active = false; };
  }, [kind, id, requestKey]));

  return (
    <View style={styles.section}>
      <View style={styles.headingRow}>
        <Text accessibilityRole="header" style={styles.title}>
          {kind === 'event' ? 'Renginio dalyvių suvestinė' : 'Veiklos dalyvių suvestinė'}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => setRefresh((current) => current + 1)} style={styles.refresh}>
          <Text style={styles.refreshText}>Atnaujinti</Text>
        </Pressable>
      </View>
      {summary === undefined ? (
        <ActivityIndicator accessibilityLabel="Kraunama dalyvių suvestinė" color="#2f6f4f" />
      ) : summary === null ? (
        <CampMessage error>Nepavyko įkelti dalyvių suvestinės.</CampMessage>
      ) : (
        <>
          <View style={styles.card}>
            <AttendanceCount label="Iš viso dalyvių" value={summary.total_people} prominent />
            <AttendanceCount label="Suaugusieji" value={summary.adult_count} />
            <AttendanceCount label="Vaikai" value={summary.child_count} />
            <View style={styles.ageGroups}>
              <AgeGroup label="0–6 m." count={summary.children_0_6} />
              <AgeGroup label="7–12 m." count={summary.children_7_12} />
              <AgeGroup label="13–17 m." count={summary.children_13_17} />
            </View>
            {summary.unspecified_people > 0 && (
              <AttendanceCount label="Ankstesnėse registracijose nepatikslinta" value={summary.unspecified_people} />
            )}
          </View>
          {summary.registration_count > 0 && (
            <CampAction secondary onPress={() => setExpanded(!expanded)}>
              {expanded ? 'Slėpti registracijas' : 'Registracijos'}
            </CampAction>
          )}
          {expanded && summary.registration_count > 0 && (
            <RegistrationList key={requestKey} kind={kind} id={id} />
          )}
        </>
      )}
    </View>
  );
}

function AttendanceCount({ label, value, prominent }: { label: string; value: number; prominent?: boolean }) {
  return (
    <View style={styles.countRow}>
      <Text style={[styles.countLabel, prominent && styles.prominent]}>{label}</Text>
      <Text style={[styles.countValue, prominent && styles.prominent]}>{value}</Text>
    </View>
  );
}

function AgeGroup({ label, count }: { label: string; count: number }) {
  return (
    <View style={styles.ageGroup}>
      <Text style={styles.countValue}>{count}</Text>
      <Text style={styles.ageLabel}>{label}</Text>
    </View>
  );
}

function RegistrationList({ kind, id }: AttendanceTarget) {
  const [entries, setEntries] = useState<ActivityRegistrationEntry[] | null>();

  useFocusEffect(useCallback(() => {
    let active = true;
    const request = kind === 'event'
      ? supabase.rpc('list_event_registrations', { p_camp_id: id })
      : supabase.rpc('list_activity_registrations', { p_activity_id: id });
    void request
      .then(
        ({ data, error }) => {
          if (active) setEntries(error ? null : data as ActivityRegistrationEntry[]);
        },
        () => {
          if (active) setEntries(null);
        }
      );
    return () => { active = false; };
  }, [kind, id]));

  if (entries === undefined) return <ActivityIndicator accessibilityLabel="Kraunamos registracijos" color="#2f6f4f" />;
  if (entries === null) return <CampMessage error>Nepavyko įkelti registracijų. Atnaujinkite suvestinę.</CampMessage>;
  if (!entries.length) return <CampMessage>Šiuo metu registracijų nėra.</CampMessage>;
  return (
    <View style={styles.entries}>
      {entries.map((entry) => (
        <View key={entry.user_id} style={styles.entry}>
          <Text selectable style={styles.email}>{entry.email ?? 'Paskyra be el. pašto'}</Text>
          <Text style={styles.entryDescription}>
            {entry.adult_count === null || entry.child_count === null
              ? `Bendras skaičius ${entry.people_count}. Sudėtis nepatikslinta.`
              : `Suaugusieji ${entry.adult_count} · Vaikai ${entry.child_count}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, paddingTop: 6 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { color: '#1c1c1e', fontSize: 18, fontWeight: '700', flexShrink: 1 },
  refresh: { paddingVertical: 9, paddingHorizontal: 3 },
  refreshText: { color: '#2f6f4f', fontSize: 14, fontWeight: '600' },
  card: { padding: 14, gap: 9, borderRadius: 12, backgroundColor: '#fff' },
  countRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  countLabel: { color: '#374151', fontSize: 15, flexShrink: 1 },
  countValue: { color: '#1f4d36', fontSize: 17, fontWeight: '700' },
  prominent: { fontSize: 19, fontWeight: '700' },
  ageGroups: { flexDirection: 'row', gap: 6 },
  ageGroup: { flex: 1, alignItems: 'center', paddingVertical: 8, gap: 3, borderRadius: 8, backgroundColor: '#e8f0ec' },
  ageLabel: { color: '#374151', fontSize: 13 },
  entries: { gap: 7 },
  entry: { backgroundColor: '#fff', borderRadius: 9, padding: 12, gap: 4 },
  email: { color: '#1c1c1e', fontSize: 15, fontWeight: '600' },
  entryDescription: { color: '#4b5563', fontSize: 14 },
});
