import { useCallback, useState } from 'react';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { resolveActivityPhotos } from '@/lib/activity-photos';
import { formatTimeRange } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Activity, Participation, ParticipationStatus } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function ActivityDetailScreen() {
  const router = useRouter();
  const { id: activityId } = useLocalSearchParams<{ id: string }>();
  const { session, camp, role, loading: sessionLoading } = useSession();

  const [activity, setActivity] = useState<Activity | null>(null);
  const [image, setImage] = useState<string>();
  const [participation, setParticipation] = useState<Participation | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!activityId || !session) {
      return;
    }
    const { data: activityData } = await supabase
      .from('activities')
      .select('id, camp_id, title, location, starts_at, ends_at, description, image_url')
      .eq('id', activityId)
      .maybeSingle();
    const { data: participationData } = await supabase
      .from('participation')
      .select('activity_id, user_id, status, people_count')
      .eq('activity_id', activityId)
      .eq('user_id', session.user.id)
      .maybeSingle();

    const photo = activityData?.image_url;
    const images = await resolveActivityPhotos([photo ?? null]);
    setActivity((activityData as Activity) ?? null);
    setImage(photo ? images.get(photo) : undefined);
    setParticipation((participationData as Participation) ?? null);
    setLoading(false);
  }, [activityId, session]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  if (!sessionLoading && !session) return <Redirect href="/login" />;
  if (loading || sessionLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#2f6f4f" />
      </View>
    );
  }

  if (!activity) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>Veikla nerasta</Text>
      </View>
    );
  }

  const going = participation?.status === 'going';

  const setStatus = async (status: ParticipationStatus) => {
    if (!session || saving) {
      return;
    }
    setSaving(true);
    const next: Participation = {
      activity_id: activity.id,
      user_id: session.user.id,
      status,
      people_count:
        participation?.people_count && participation.people_count > 0
          ? participation.people_count
          : 1,
    };
    const { error } = await supabase
      .from('participation')
      .upsert(next, { onConflict: 'activity_id,user_id' });
    if (!error) {
      setParticipation(next);
    }
    setSaving(false);
  };

  const setPeopleCount = async (count: number) => {
    if (!session || saving || !participation) {
      return;
    }
    const next = Math.max(1, count);
    setSaving(true);
    const updated: Participation = { ...participation, people_count: next };
    const { error } = await supabase
      .from('participation')
      .upsert(updated, { onConflict: 'activity_id,user_id' });
    if (!error) {
      setParticipation(updated);
    }
    setSaving(false);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.navBar}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>← Atgal</Text>
        </Pressable>
        {role === 'organizer' && camp?.id === activity.camp_id && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/organizer/activity', params: { id: activity.id } })}
            hitSlop={8}
          >
            <Text style={styles.back}>Redaguoti veiklą</Text>
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {image ? (
          <Image source={{ uri: image }} style={styles.image} />
        ) : null}

        <Text style={styles.time}>{formatTimeRange(activity)}</Text>
        <Text style={styles.title}>{activity.title}</Text>
        {activity.location ? (
          <Text style={styles.location}>📍 {activity.location}</Text>
        ) : null}
        {activity.description ? (
          <Text style={styles.description}>{activity.description}</Text>
        ) : null}

        <View style={styles.divider} />

        <Text style={styles.sectionTitle}>Dalyvavimas</Text>
        <View style={styles.toggleRow}>
          <Pressable
            style={[styles.toggle, going ? styles.toggleActive : null]}
            onPress={() => setStatus('going')}
            disabled={saving}
          >
            <Text
              style={[
                styles.toggleText,
                going ? styles.toggleTextActive : null,
              ]}
            >
              Dalyvausiu
            </Text>
          </Pressable>
          <Pressable
            style={[styles.toggle, !going ? styles.toggleActive : null]}
            onPress={() => setStatus('not_going')}
            disabled={saving}
          >
            <Text
              style={[
                styles.toggleText,
                !going ? styles.toggleTextActive : null,
              ]}
            >
              Nedalyvausiu
            </Text>
          </Pressable>
        </View>

        {going ? (
          <View style={styles.peopleRow}>
            <Text style={styles.peopleLabel}>Kiek asmenų dalyvaus:</Text>
            <Pressable
              style={styles.stepperButton}
              onPress={() => setPeopleCount((participation?.people_count ?? 1) - 1)}
              disabled={saving || (participation?.people_count ?? 1) <= 1}
            >
              <Text style={styles.stepperText}>−</Text>
            </Pressable>
            <Text style={styles.peopleCount}>{participation?.people_count ?? 1}</Text>
            <Pressable
              style={styles.stepperButton}
              onPress={() => setPeopleCount((participation?.people_count ?? 1) + 1)}
              disabled={saving}
            >
              <Text style={styles.stepperText}>+</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#f7f7f8',
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  back: {
    color: '#2f6f4f',
    fontSize: 16,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f7f7f8',
  },
  emptyText: {
    color: '#6b7280',
    fontSize: 15,
  },
  content: {
    padding: 16,
    gap: 8,
    paddingBottom: 40,
  },
  image: {
    width: '100%',
    height: 180,
    borderRadius: 14,
    marginBottom: 8,
  },
  time: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2f6f4f',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1c1c1e',
  },
  location: {
    fontSize: 15,
    color: '#6b7280',
  },
  description: {
    fontSize: 15,
    lineHeight: 22,
    color: '#374151',
    marginTop: 8,
  },
  divider: {
    height: 1,
    backgroundColor: '#e5e7eb',
    marginVertical: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1c1c1e',
    marginBottom: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  toggle: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  toggleActive: {
    backgroundColor: '#2f6f4f',
    borderColor: '#2f6f4f',
  },
  toggleText: {
    color: '#374151',
    fontSize: 15,
    fontWeight: '600',
  },
  toggleTextActive: {
    color: '#ffffff',
  },
  peopleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 16,
  },
  peopleLabel: {
    fontSize: 15,
    color: '#374151',
    flexShrink: 1,
  },
  stepperButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#1c1c1e',
  },
  peopleCount: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1c1c1e',
    minWidth: 24,
    textAlign: 'center',
  },
});
