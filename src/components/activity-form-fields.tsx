import { addDays, format, parseISO } from 'date-fns';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CampDateField } from '@/components/camp-date-field';
import { CampAction, CampField, CampMessage } from '@/components/camp-form';
import { CapacityField } from '@/components/registration-capacity';
import type { ActivityFormValues } from '@/lib/activity-form-values';
import { isCampDate, normalizeTimeInput } from '@/lib/format';

export function ActivityFormFields({ value, onChange, eventStart, eventEnd, editable, compact = false }: {
  value: ActivityFormValues;
  onChange: (value: ActivityFormValues) => void;
  eventStart: string;
  eventEnd: string;
  editable: boolean;
  compact?: boolean;
}) {
  const [detailsOpen, setDetailsOpen] = useState(Boolean(value.location || value.description || value.endDay));
  const lastEndDay = isCampDate(eventEnd) ? format(addDays(parseISO(eventEnd), 1), 'yyyy-MM-dd') : undefined;
  function setField<Key extends keyof ActivityFormValues>(key: Key, next: ActivityFormValues[Key]) {
    onChange({ ...value, [key]: next });
  }

  function setStartDay(day: string) {
    const endDay = value.endDay && isCampDate(day) && isCampDate(value.endDay) && value.endDay <= day
      ? null : value.endDay;
    onChange({ ...value, day, endDay });
  }

  return (
    <>
      <CampField label="Veiklos pavadinimas" value={value.title} onChangeText={(text) => setField('title', text)}
        maxLength={100} editable={editable} />
      <CampDateField label="Veiklos data" value={value.day} onChange={setStartDay}
        minimum={eventStart} maximum={isCampDate(eventEnd) ? eventEnd : undefined} editable={editable} />
      <View style={styles.timeRow}>
        <TimeField label="Pradžia" value={value.startTime} onChangeText={(text) => setField('startTime', text)}
          editable={editable} />
        <TimeField label="Pabaiga" value={value.endTime} onChangeText={(text) => setField('endTime', text)}
          editable={editable} />
      </View>
      <CampMessage>Įveskite, pvz., 9 arba 930.</CampMessage>
      <CapacityField label="Maksimalus veiklos dalyvių skaičius" value={value.limit}
        onChange={(text) => setField('limit', text)} editable={editable} />
      {compact && <CampAction secondary disabled={!editable} onPress={() => setDetailsOpen(!detailsOpen)}>
        {detailsOpen ? 'Suskleisti papildomus laukus' : 'Vieta, aprašymas ir pabaigos data'}
      </CampAction>}
      {(!compact || detailsOpen) && (
        <>
          <CampDateField label="Veiklos pabaigos data" value={value.endDay ?? value.day}
            onChange={(date) => setField('endDay', date === value.day ? null : date)}
            minimum={value.day} maximum={lastEndDay} editable={editable} />
          <CampField label="Vieta" value={value.location} onChangeText={(text) => setField('location', text)}
            maxLength={120} editable={editable} />
          <CampField label="Aprašymas" value={value.description} onChangeText={(text) => setField('description', text)}
            multiline maxLength={1500} editable={editable} />
        </>
      )}
    </>
  );
}

function TimeField({ label, value, onChangeText, editable }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  editable: boolean;
}) {
  return (
    <View style={styles.timeColumn}>
      <CampField label={label} value={value} onChangeText={onChangeText}
        onBlur={() => {
          const normalized = normalizeTimeInput(value);
          if (normalized && normalized !== value) onChangeText(normalized);
        }} inputMode="numeric" selectTextOnFocus placeholder="09:30" editable={editable} />
    </View>
  );
}

const styles = StyleSheet.create({
  timeRow: { flexDirection: 'row', gap: 10 },
  timeColumn: { flex: 1 },
});
