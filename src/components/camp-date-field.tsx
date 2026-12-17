import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { format, parseISO } from 'date-fns';
import { useState } from 'react';
import { Keyboard, Modal, Platform, StyleSheet, View } from 'react-native';

import { CampAction, CampField } from '@/components/camp-form';
import { isCampDate } from '@/lib/format';

export function CampDateField({ label, value, onChange, minimum, maximum, editable }: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  minimum?: string;
  maximum?: string;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);

  if (Platform.OS === 'web') {
    return <CampField label={label} value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" maxLength={10} editable={editable} />;
  }

  const picker = open && (
    <DateTimePicker
      value={parseISO(value + 'T12:00:00')}
      minimumDate={minimum && isCampDate(minimum) ? parseISO(minimum + 'T00:00:00') : undefined}
      maximumDate={maximum ? parseISO(maximum + 'T23:59:59') : undefined}
      mode="date"
      presentation="dialog"
      display={Platform.OS === 'ios' ? 'inline' : 'default'}
      locale="lt-LT"
      accentColor="#2f6f4f"
      positiveButton={{ label: 'Pasirinkti' }}
      negativeButton={{ label: 'Atšaukti' }}
      onDismiss={() => setOpen(false)}
      onValueChange={(_event, date) => {
        setOpen(false);
        onChange(format(date, 'yyyy-MM-dd'));
      }}
    />
  );

  return (
    <View>
      <CampAction secondary disabled={!editable} onPress={() => { Keyboard.dismiss(); setOpen(true); }}>
        {label + ' · ' + value}
      </CampAction>
      {Platform.OS === 'ios' ? (
        <Modal transparent animationType="fade" visible={open} onRequestClose={() => setOpen(false)}>
          <View style={styles.overlay}>
            <View accessibilityViewIsModal style={styles.calendar}>
              {picker}
              <CampAction secondary onPress={() => setOpen(false)}>Atšaukti</CampAction>
            </View>
          </View>
        </Modal>
      ) : picker}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: '#0006' },
  calendar: { width: '100%', maxWidth: 420, padding: 14, gap: 12, borderRadius: 16, backgroundColor: '#fff' },
});
