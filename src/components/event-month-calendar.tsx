import { addDays, addMonths, endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { lt } from 'date-fns/locale';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatDayLabel } from '@/lib/format';

const weekdays = ['Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št', 'Sk'];

export function EventMonthCalendar({ days, selectedDay, today, activityDays, goingDays, onSelect }: {
  days: string[];
  selectedDay: string;
  today: string;
  activityDays: Set<string>;
  goingDays: Set<string>;
  onSelect: (day: string) => void;
}) {
  const month = selectedDay.slice(0, 7);
  const date = parseISO(selectedDay);
  const firstCell = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
  const lastCell = endOfWeek(endOfMonth(date), { weekStartsOn: 1 });
  const availableDays = new Set(days);
  const weeks: string[][] = [];
  for (let week = firstCell; week <= lastCell; week = addDays(week, 7)) {
    weeks.push(weekdays.map((_, day) => format(addDays(week, day), 'yyyy-MM-dd')));
  }

  const previousMonth = format(addMonths(startOfMonth(date), -1), 'yyyy-MM');
  const previous = days.find(day => day.startsWith(previousMonth));
  const next = days.find(day => day.slice(0, 7) > month);
  const showLegend = days.some(day => day.startsWith(month) && activityDays.has(day));

  return (
    <View style={styles.calendar}>
      <View style={styles.monthHeader}>
        <Text accessibilityRole="header" aria-live="polite" style={styles.heading}>
          {format(date, 'LLLL yyyy', { locale: lt })}
        </Text>
        {(previous || next) && (
          <View style={styles.monthActions}>
            <MonthButton label="Ankstesnis mėnuo" icon="‹" day={previous} onSelect={onSelect} />
            <MonthButton label="Kitas mėnuo" icon="›" day={next} onSelect={onSelect} />
          </View>
        )}
      </View>
      <View aria-hidden style={styles.row}>
        {weekdays.map(day => <Text key={day} style={styles.weekday}>{day}</Text>)}
      </View>
      {weeks.map(week => (
        <View key={week[0]} style={styles.row}>
          {week.map(day => {
            const inMonth = day.startsWith(month);
            const number = Number(day.slice(-2));
            if (!inMonth || !availableDays.has(day)) {
              return (
                <View key={day} aria-hidden style={styles.inactiveDay}>
                  {inMonth && <Text style={styles.inactiveText}>{number}</Text>}
                </View>
              );
            }
            const selected = day === selectedDay;
            const hasActivities = activityDays.has(day);
            const going = goingDays.has(day);
            const activityLabel = going ? ', yra mano veiklų' : hasActivities ? ', yra veiklų' : '';
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={`${formatDayLabel(day)}${activityLabel}`}
                accessibilityState={{ selected }}
                aria-current={day === today ? 'date' : undefined}
                onPress={() => onSelect(day)}
                style={({ pressed }) => [
                  styles.day, day === today && styles.today, pressed && styles.pressed,
                  selected && styles.selected,
                ]}
              >
                <Text style={[styles.dayNumber, selected && styles.selectedText]}>{number}</Text>
                {hasActivities && (
                  <View aria-hidden style={[
                    styles.marker, styles.dayMarker, going && styles.goingMarker,
                    selected && styles.selectedMarker, selected && going && styles.selectedGoingMarker,
                  ]} />
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
      {showLegend && (
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View aria-hidden style={styles.marker} />
            <Text style={styles.legendText}>Yra veiklų</Text>
          </View>
          <View style={styles.legendItem}>
            <View aria-hidden style={[styles.marker, styles.goingMarker]} />
            <Text style={styles.legendText}>Mano veiklos</Text>
          </View>
        </View>
      )}
    </View>
  );
}

function MonthButton({ label, icon, day, onSelect }: {
  label: string;
  icon: string;
  day?: string;
  onSelect: (day: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!day}
      onPress={() => { if (day) onSelect(day); }}
      style={({ pressed }) => [styles.monthButton, !day && styles.disabled, pressed && styles.pressed]}
    >
      <Text style={styles.monthIcon}>{icon}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  calendar: {
    backgroundColor: '#ffffff', borderColor: '#dce4df', borderWidth: 1, borderRadius: 16,
    gap: 4, padding: 10, marginHorizontal: 16, marginVertical: 12,
  },
  monthHeader: {
    minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    paddingHorizontal: 4, marginBottom: 2,
  },
  heading: { color: '#1c3328', fontWeight: '700', fontSize: 18, textTransform: 'capitalize', flexShrink: 1 },
  monthActions: { flexDirection: 'row', gap: 4 },
  monthButton: {
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#f0f5f2',
  },
  monthIcon: { color: '#215338', fontSize: 26, lineHeight: 28 },
  disabled: { opacity: 0.4 },
  row: { flexDirection: 'row', gap: 4 },
  weekday: { flex: 1, textAlign: 'center', color: '#58655d', fontSize: 12, fontWeight: '600', paddingVertical: 4 },
  inactiveDay: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  inactiveText: { color: '#7b867f', fontSize: 13 },
  day: {
    flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderColor: 'transparent', borderRadius: 8, backgroundColor: '#f0f5f2',
  },
  pressed: { backgroundColor: '#dcebe1' },
  selected: { backgroundColor: '#2f6f4f', borderColor: '#2f6f4f' },
  today: { borderColor: '#2f6f4f' },
  dayNumber: { color: '#21372b', fontSize: 15, fontWeight: '600' },
  selectedText: { color: '#ffffff' },
  marker: { width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: '#2f6f4f' },
  dayMarker: { position: 'absolute', bottom: 3 },
  goingMarker: { backgroundColor: '#2f6f4f' },
  selectedMarker: { borderColor: '#ffffff' },
  selectedGoingMarker: { backgroundColor: '#ffffff' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingTop: 6, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { color: '#58655d', fontSize: 12 },
});
