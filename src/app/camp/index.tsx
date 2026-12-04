import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { campDays, formatDayLabel, formatDayShort, formatTimeRange, toDayKey } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, Participation } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function CampScreen() {
  const { session, camp, role } = useSession();
  const router = useRouter();
  const [activities, setActivities] = useState<Activity[]>([]);
  const [goingIds, setGoingIds] = useState<Set<string>>(new Set());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const days = camp ? campDays(camp.starts_on, camp.ends_on) : [];

  const load = useCallback(async () => {
    if (!camp || !session) {
      return;
    }
    setRefreshing(true);
    const { data: activitiesData } = await supabase
      .from('activities')
      .select('id, camp_id, title, location, starts_at, ends_at, description, image_url')
      .eq('camp_id', camp.id)
      .order('starts_at');
    const { data: participationData } = await supabase
      .from('participation')
      .select('activity_id, status')
      .eq('user_id', session.user.id)
      .eq('status', 'going');

    const list = (activitiesData as Activity[]) ?? [];
    setActivities(list);
    setGoingIds(
      new Set(
        ((participationData ?? []) as Pick<Participation, 'activity_id'>[]).map(
          (p) => p.activity_id
        )
      )
    );
    setLoading(false);
    setRefreshing(false);

    setSelectedDay((current) => {
      const days = campDays(camp.starts_on, camp.ends_on);
      if (current && days.includes(current)) {
        return current;
      }
      const today = toDayKey(new Date().toISOString());
      if (days.includes(today)) {
        return today;
      }
      return days[0] ?? null;
    });
  }, [camp, session]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  if (!camp) {
    return <Redirect href="/" />;
  }

  const dayActivities = selectedDay
    ? activities.filter((a) => toDayKey(a.starts_at) === selectedDay)
    : [];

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

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.campName}>{camp.name}</Text>
          {role === 'organizer' ? (
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>Organizatorius</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.headerTop}>
          <Text style={styles.inviteCode}>Pakvietimo kodas: {camp.invite_code}</Text>
          <Pressable onPress={signOut} disabled={signingOut} hitSlop={8}>
            <Text style={styles.signOut}>{signingOut ? 'Atsijungiama…' : 'Atsijungti'}</Text>
          </Pressable>
        </View>
        {signOutError ? <Text style={styles.error}>{signOutError}</Text> : null}
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dayBar}
        >
          {days.map((day) => (
            <Pressable
              key={day}
              style={[styles.dayChip, selectedDay === day && styles.dayChipActive]}
              onPress={() => setSelectedDay(day)}
            >
              <Text
                style={[
                  styles.dayChipText,
                  selectedDay === day && styles.dayChipTextActive,
                ]}
              >
                {formatDayShort(day)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {selectedDay ? (
        <Text style={styles.dayTitle}>{formatDayLabel(selectedDay)}</Text>
      ) : null}

      {loading ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Kraunama…</Text>
        </View>
      ) : dayActivities.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Ši diena dar be veiklų 🌞</Text>
        </View>
      ) : (
        <FlatList
          data={dayActivities}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={load} />
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.card}
              onPress={() => router.push(`/camp/activity/${item.id}`)}
            >
              <View style={styles.cardTop}>
                <Text style={styles.cardTime}>{formatTimeRange(item)}</Text>
                {goingIds.has(item.id) ? (
                  <View style={styles.goingBadge}>
                    <Text style={styles.goingText}>Dalyvausiu</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              {item.location ? (
                <Text style={styles.cardLocation}>📍 {item.location}</Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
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
  inviteCode: {
    flex: 1,
    fontSize: 12,
    color: '#6b7280',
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
  dayTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: '#1c1c1e',
    paddingHorizontal: 16,
    paddingVertical: 8,
    textTransform: 'capitalize',
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 10,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    gap: 4,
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
  },
});
