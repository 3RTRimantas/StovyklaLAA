import { useCallback, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EventMonthCalendar } from '@/components/event-month-calendar';
import { availablePlacesLabel } from '@/components/registration-capacity';
import { resolveActivityPhotos } from '@/lib/activity-photos';
import { campDays, formatDayLabel, formatDayShort, formatTimeRange, toDayKey } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, EventRegistration, Participation } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

const activityFilters = [
  { value: 'all', label: 'Visos veiklos' },
  { value: 'going', label: 'Mano veiklos' },
] as const;

export default function CampScreen() {
  const { session, camp, loading } = useSession();
  if (loading) {
    return (
      <View style={styles.empty}>
        <ActivityIndicator accessibilityLabel="Kraunama" size="large" color="#2f6f4f" />
      </View>
    );
  }
  if (!camp || !session) return <Redirect href="/" />;
  return <CampCalendar key={`${session.user.id}:${camp.id}`} />;
}

function CampCalendar() {
  const { session, camp, role, refreshMembership, membershipError } = useSession();
  const router = useRouter();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [images, setImages] = useState(new Map<string, string>());
  const [goingIds, setGoingIds] = useState<Set<string>>(new Set());
  const [registration, setRegistration] = useState<EventRegistration>();
  const [filter, setFilter] = useState<(typeof activityFilters)[number]['value']>('all');
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const loadVersion = useRef(0);

  const campId = camp?.id;
  const userId = session?.user.id;
  const days = camp ? campDays(camp.starts_on, camp.ends_on) : [];
  const today = toDayKey(new Date().toISOString());
  const selectedDay = chosenDay && days.includes(chosenDay) ? chosenDay
    : days.includes(today) ? today : days[0] ?? null;

  const load = useCallback(async () => {
    if (!campId || !userId) {
      return;
    }
    const version = ++loadVersion.current;
    setRefreshing(true);
    setLoadError(false);
    try {
      const [calendarResult, participationResult, registrationResult] = await Promise.all([
        supabase
          .from('activities')
          .select('id, camp_id, title, location, starts_at, ends_at, description, image_url, participant_limit')
          .eq('camp_id', campId)
          .order('starts_at'),
        supabase
          .from('participation')
          .select('activity_id, activities!inner(camp_id)')
          .eq('user_id', userId)
          .eq('status', 'going')
          .eq('activities.camp_id', campId),
        supabase.rpc('get_my_event_registration', { p_camp_id: campId }).single(),
      ]);
      if (calendarResult.error) throw calendarResult.error;

      const list = (calendarResult.data as Activity[]) ?? [];
      const photos = await resolveActivityPhotos(list.map(({ image_url }) => image_url));
      if (version !== loadVersion.current) return;

      setActivities(list);
      setImages(photos);
      if (!registrationResult.error) setRegistration(registrationResult.data as EventRegistration);
      if (participationResult.error) {
        setLoadError(true);
      } else {
        setGoingIds(new Set(
          ((participationResult.data ?? []) as Pick<Participation, 'activity_id'>[]).map((p) => p.activity_id)
        ));
      }
    } catch {
      if (version === loadVersion.current) setLoadError(true);
    } finally {
      if (version === loadVersion.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [campId, userId]);

  const refreshCalendar = useCallback(() => {
    void refreshMembership().catch(() => {});
    void load();
  }, [load, refreshMembership]);

  useFocusEffect(
    useCallback(() => {
      refreshCalendar();
      const onFocus = () => { void load(); };
      if (Platform.OS === 'web') window.addEventListener('focus', onFocus);
      const foreground = Platform.OS === 'web' ? undefined : AppState.addEventListener('change', (state) => {
        if (state === 'active') onFocus();
      });
      return () => {
        loadVersion.current++;
        if (Platform.OS === 'web') window.removeEventListener('focus', onFocus);
        foreground?.remove();
      };
    }, [load, refreshCalendar])
  );

  if (!camp) {
    return <Redirect href="/" />;
  }

  const goingDays = new Set(activities
    .filter(({ id }) => goingIds.has(id))
    .map(({ starts_at }) => toDayKey(starts_at)));
  const dayActivities = activities.filter(
    ({ id, starts_at }) => (filter === 'all' || goingIds.has(id)) && toDayKey(starts_at) === selectedDay
  );
  const emptyMessage = filter === 'all' ? 'Ši diena dar be veiklų 🌞'
    : goingDays.size ? 'Šią dieną neturi pasirinktų veiklų.'
      : 'Pasirink veiklos dalyvius ir veikla atsiras čia.';

  const signOut = async () => {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        throw error;
      }
    } catch {
      setSignOutError('Nepavyko atsijungti. Bandykite dar kartą.');
    } finally {
      setSigningOut(false);
    }
  };

  const web = Platform.OS === 'web';
  const booked = registration?.status === 'going'
    ? (registration.adult_count ?? 0) + (registration.child_ages?.length ?? 0) : 0;
  const canStartRegistration = booked === 0 && registration?.available_places !== 0;
  const registrationLabel = booked > 0 ? 'Tvarkyti dalyvavimą' : canStartRegistration ? 'Dalyvausiu' : 'Registracijos būsena';
  const calendarHeader = (
    <>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.campName}>{camp.name}</Text>
          {role === 'organizer' ? (
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>Organizatorius</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.signOutRow}>
          <Pressable accessibilityRole="button" onPress={signOut} disabled={signingOut} hitSlop={8}>
            <Text style={styles.signOut}>{signingOut ? 'Atsijungiama…' : 'Atsijungti'}</Text>
          </Pressable>
        </View>
        <View style={styles.headerActions}>
          <Pressable accessibilityRole="button" onPress={() => router.dismissTo('/')} style={styles.headerAction}>
            <Text style={styles.headerActionText}>‹ Renginiai</Text>
          </Pressable>
          {role === 'participant' && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/event/messages')} style={styles.headerAction}>
              <Text style={styles.headerActionText}>Žinutės organizatoriams</Text>
            </Pressable>
          )}
          {Platform.OS === 'web' ? (
            <Pressable accessibilityRole="button" onPress={refreshCalendar} disabled={refreshing} style={styles.headerAction}>
              <Text style={styles.headerActionText}>{refreshing ? 'Atnaujinama…' : 'Atnaujinti kalendorių'}</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => router.push('/reminders')} style={styles.headerAction}>
              <Text style={styles.headerActionText}>Priminimai</Text>
            </Pressable>
          )}
          {role === 'organizer' && (
            <Pressable accessibilityRole="button" onPress={() => router.push('/organizer')} style={styles.headerAction}>
              <Text style={styles.headerActionText}>Organizatoriaus sritis</Text>
            </Pressable>
          )}
        </View>
        {signOutError ? <Text style={styles.error}>{signOutError}</Text> : null}
        {!loadError && membershipError && <Text style={styles.error}>{membershipError}</Text>}
      </View>

      <View style={styles.registration}>
        <View style={styles.registrationText}>
          <Text accessibilityRole="header" style={styles.registrationTitle}>Dalyvavimas renginyje</Text>
          {registration && (
            <Text style={styles.cardLocation}>
              {booked > 0 ? `Užregistruota ${booked} žm.` : availablePlacesLabel(registration.available_places, booked)}
            </Text>
          )}
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push({
          pathname: '/event/registration',
          params: { id: camp.id, ...(canStartRegistration ? { intent: 'attend' } : {}) },
        })} style={[styles.registrationAction, canStartRegistration && styles.registrationPrimary]}>
          <Text style={[styles.registrationActionText, canStartRegistration && styles.registrationPrimaryText]}>
            {registrationLabel}
          </Text>
        </Pressable>
      </View>

      {web ? (
        selectedDay && <EventMonthCalendar days={days} selectedDay={selectedDay} today={today}
          activityDays={new Set(activities.map(({ starts_at }) => toDayKey(starts_at)))}
          goingDays={goingDays} onSelect={setChosenDay} />
      ) : (
        <CalendarDays days={days} selectedDay={selectedDay} goingDays={goingDays} onSelect={setChosenDay} />
      )}

      <View accessibilityRole="tablist" style={styles.filters}>
        {activityFilters.map(({ value, label }) => (
          <Pressable
            key={value}
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === value }}
            onPress={() => setFilter(value)}
            style={[styles.filterButton, filter === value && styles.filterButtonActive]}
          >
            <Text style={[styles.filterText, filter === value && styles.filterTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {selectedDay && (
        <View style={styles.dayHeading}>
          <Text style={styles.dayTitle}>{formatDayLabel(selectedDay)}</Text>
          {role === 'organizer' && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/organizer/activity', params: { day: selectedDay } })}
              style={styles.headerAction}
            >
              <Text style={styles.headerActionText}>Pridėti veiklą</Text>
            </Pressable>
          )}
        </View>
      )}

      {loadError && (
        <Pressable accessibilityRole="button" onPress={refreshCalendar} style={styles.reload}>
          <Text style={styles.error}>Nepavyko atnaujinti kalendoriaus. Bandyti dar kartą.</Text>
        </Pressable>
      )}
    </>
  );

  return (
    <SafeAreaView style={styles.safe}>
      {!web && calendarHeader}
      <FlatList
        data={dayActivities}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={web ? calendarHeader : undefined}
        contentContainerStyle={[styles.list, web && styles.webList]}
        ListEmptyComponent={loadError ? undefined : (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>{loading ? 'Kraunama…' : emptyMessage}</Text>
          </View>
        )}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshCalendar} />}
        renderItem={({ item }) => (
          <Pressable
            style={[styles.card, web && styles.webCard]}
            onPress={() => router.push(`/event/activity/${item.id}`)}
          >
            {item.image_url && images.has(item.image_url) && (
              <Image source={{ uri: images.get(item.image_url) }} style={styles.thumbnail} />
            )}
            <View style={styles.cardContent}>
              <View style={styles.cardTop}>
                <Text style={styles.cardTime}>{formatTimeRange(item)}</Text>
                {goingIds.has(item.id) ? (
                  <View style={styles.goingBadge}>
                    <Text style={styles.goingText}>Užregistruota</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              {item.location ? (
                <Text style={styles.cardLocation}>📍 {item.location}</Text>
              ) : null}
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

function CalendarDays({ days, selectedDay, goingDays, onSelect }: {
  days: string[];
  selectedDay: string | null;
  goingDays: Set<string>;
  onSelect: (day: string) => void;
}) {
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dayBar}
      >
        {days.map((day) => {
          const selected = selectedDay === day;
          const hasGoing = goingDays.has(day);
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityLabel={hasGoing ? `${formatDayLabel(day)}, yra mano veiklų` : formatDayLabel(day)}
              accessibilityState={{ selected }}
              style={[styles.dayChip, selected && styles.dayChipActive]}
              onPress={() => onSelect(day)}
            >
              <Text style={[styles.dayChipText, selected && styles.dayChipTextActive]}>{formatDayShort(day)}</Text>
              {hasGoing && <View style={[styles.dayDot, selected && styles.dayDotActive]} />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
    backgroundColor: '#f7f7f8',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  headerAction: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 10,
    backgroundColor: '#e8f0ec',
    borderRadius: 8,
  },
  headerActionText: {
    color: '#215338',
    fontSize: 13,
    fontWeight: '600',
  },
  registration: { marginHorizontal: 16, marginTop: 6, marginBottom: 8, paddingVertical: 9, paddingHorizontal: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    borderRadius: 9, borderWidth: 1, borderColor: '#cbd8d0', backgroundColor: '#fff' },
  registrationText: { flex: 1, gap: 2 },
  registrationTitle: { color: '#215338', fontSize: 15, fontWeight: '700' },
  registrationAction: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center',
    maxWidth: '52%', borderColor: '#cbd8d0', borderWidth: 1, borderRadius: 8 },
  registrationActionText: { color: '#215338', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  registrationPrimary: { backgroundColor: '#2f6f4f', borderColor: '#2f6f4f' },
  registrationPrimaryText: { color: '#fff' },
  campName: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1c1c1e',
    flexShrink: 1,
  },
  roleBadge: {
    backgroundColor: '#e8f0ec',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  roleText: {
    color: '#2f6f4f',
    fontSize: 12,
    fontWeight: '600',
  },
  signOutRow: {
    alignItems: 'flex-end',
    marginTop: 4,
  },
  signOut: {
    color: '#2f6f4f',
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  error: {
    color: '#c0392b',
    marginTop: 4,
  },
  dayBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  dayChip: {
    flexDirection: 'row',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  dayChipActive: {
    backgroundColor: '#2f6f4f',
    borderColor: '#2f6f4f',
  },
  dayChipText: {
    color: '#374151',
    fontSize: 14,
    fontWeight: '500',
  },
  dayChipTextActive: {
    color: '#ffffff',
  },
  dayDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#2f6f4f',
  },
  dayDotActive: {
    backgroundColor: '#dff2e4',
  },
  filters: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 4,
    padding: 3,
    gap: 3,
    borderRadius: 10,
    backgroundColor: '#e8f0ec',
  },
  filterButton: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
  },
  filterButtonActive: {
    backgroundColor: '#2f6f4f',
  },
  filterText: {
    color: '#215338',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  filterTextActive: {
    color: '#ffffff',
  },
  dayTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#1c1c1e',
    paddingVertical: 8,
    textTransform: 'capitalize',
    flexShrink: 1,
  },
  dayHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 8,
  },
  list: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 10,
  },
  webList: { paddingHorizontal: 0 },
  webCard: { marginHorizontal: 16 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardContent: {
    flex: 1,
    gap: 4,
  },
  thumbnail: {
    width: 58,
    height: 58,
    borderRadius: 8,
    backgroundColor: '#e5e7eb',
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTime: {
    fontSize: 13,
    fontWeight: '600',
    color: '#2f6f4f',
  },
  goingBadge: {
    backgroundColor: '#dff2e4',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  goingText: {
    color: '#1e5c36',
    fontSize: 11,
    fontWeight: '600',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1c1c1e',
  },
  cardLocation: {
    fontSize: 13,
    color: '#6b7280',
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    color: '#6b7280',
    fontSize: 15,
    textAlign: 'center',
  },
  reload: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
});
