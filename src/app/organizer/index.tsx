import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AttendanceSummary } from '@/components/activity-attendance';
import { CampAction, CampForm, CampMessage, campErrorMessage } from '@/components/camp-form';
import { formatDayShort, formatTimeRange, toDayKey } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { EventActivityAttendance, EventMember } from '@/lib/types';
import { useSession } from '@/providers/session-provider';

export default function OrganizerScreen() {
  const router = useRouter();
  const { camp, role, session, loading } = useSession();
  const campId = role === 'organizer' ? camp?.id : undefined;
  const [roster, setRoster] = useState<{ campId: string; members: EventMember[] | null }>({ campId: '', members: [] });
  const [activities, setActivities] = useState<{ key: string; rows: EventActivityAttendance[] | null }>();
  const [revision, setRevision] = useState(0);
  const activityKey = `${campId}:${revision}`;
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!campId) return;
    let active = true;
    void supabase.rpc('list_event_members', { p_camp_id: campId }).then(({ data, error }) => {
      if (active) setRoster({ campId, members: error ? null : data as EventMember[] });
    });
    return () => { active = false; };
  }, [campId]));

  useFocusEffect(useCallback(() => {
    if (!campId) return;
    let active = true;
    void supabase.rpc('list_event_activity_attendance', { p_camp_id: campId }).then(({ data, error }) => {
      if (active) setActivities({ key: activityKey, rows: error ? null : data as EventActivityAttendance[] });
    }, () => {
      if (active) setActivities({ key: activityKey, rows: null });
    });
    return () => { active = false; };
  }, [campId, activityKey]));

  if (loading) return <ActivityIndicator />;
  if (!camp || !campId || !session) return <Redirect href="/" />;
  const ownerId = camp.created_by;
  const userId = session.user.id;

  async function removeMember(memberId: string) {
    if (removing) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      const { error } = await supabase.rpc('remove_event_member', { p_camp_id: campId, p_user_id: memberId });
      if (error) throw error;
      setRoster(current => current.campId === campId && current.members
        ? { campId, members: current.members.filter(member => member.user_id !== memberId) } : current);
      setRemovingId(null);
      setRevision((value) => value + 1);
    } catch (reason) {
      setRemoveError(campErrorMessage(reason, 'Nepavyko pašalinti nario iš renginio.'));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <CampForm title="Organizatoriaus sritis">
      <Text style={styles.camp}>{camp.name}</Text>
      <CampAction onPress={() => router.push('/organizer/activity')}>Pridėti veiklą</CampAction>
      <CampAction secondary onPress={() => router.push('/organizer/settings')}>Redaguoti renginį</CampAction>
      <CampAction secondary onPress={() => router.push({ pathname: '/organizer/settings', params: { mode: 'new' } })}>
        Kurti kitą renginį
      </CampAction>
      <CampAction secondary onPress={() => router.push('/organizer/invite')}>Kviesti el. paštu</CampAction>
      {Platform.OS === 'web' && (
        <CampAction secondary onPress={() => router.push('/organizer/invite-import')}>Importuoti pakvietimus</CampAction>
      )}
      <CampAction secondary onPress={() => router.push('/organizer/groups')}>Dalyvių grupės</CampAction>
      <CampAction secondary onPress={() => router.push('/event/messages')}>Dalyvių žinutės</CampAction>
      <AttendanceSummary key={campId} kind="event" id={campId} revision={revision} />
      <CampMessage>{camp.participant_limit == null
        ? 'Renginio vietų skaičius neribotas' : `Renginio vietų limitas: ${camp.participant_limit}`}</CampMessage>
      <View style={styles.memberHeading}>
        <Text accessibilityRole="header" style={styles.heading}>Veiklų registracijos</Text>
        <Pressable accessibilityRole="button" onPress={() => setRevision((value) => value + 1)} style={styles.refresh}>
          <Text style={styles.role}>Atnaujinti veiklų skaičius</Text>
        </Pressable>
      </View>
      {activities?.key !== activityKey ? <ActivityIndicator /> : activities.rows === null ? (
        <CampMessage error>Nepavyko įkelti veiklų registracijų.</CampMessage>
      ) : activities.rows.length === 0 ? <CampMessage>Renginyje dar nėra veiklų.</CampMessage> : (
        activities.rows.map((activity) => (
          <Pressable key={activity.id} accessibilityRole="button"
            style={styles.member} onPress={() => router.push(`/event/activity/${activity.id}`)}>
            <View style={styles.memberHeading}>
              <Text style={styles.name}>{activity.title}</Text>
              <Text style={styles.role}>{activity.participant_limit == null ? `${activity.total_people} žm.`
                : `${activity.total_people} iš ${activity.participant_limit}`}</Text>
            </View>
            <Text style={styles.detail}>{formatDayShort(toDayKey(activity.starts_at))} · {formatTimeRange(activity)}</Text>
          </Pressable>
        ))
      )}
      <Text accessibilityRole="header" style={styles.heading}>Prie renginio prisijungę nariai</Text>
      {roster.campId !== campId ? <ActivityIndicator /> : roster.members === null ? (
        <CampMessage error>Nepavyko įkelti renginio narių.</CampMessage>
      ) : roster.members.map((member) => {
        const canRemove = member.user_id !== ownerId && member.user_id !== userId
          && (member.role === 'participant' || userId === ownerId);
        const name = member.display_name || member.email || 'Narys';
        return (
          <View key={member.user_id} style={styles.member}>
            <View style={styles.memberHeading}>
              <Text style={styles.name}>{name}</Text>
              <Text style={styles.role}>{member.role === 'organizer' ? 'Organizatorius' : 'Dalyvis'}</Text>
            </View>
            {member.email && <Text style={styles.detail}>{member.email}</Text>}
            {!member.has_invitation_name && <Text style={styles.detail}>Vardas pagal paskyrą</Text>}
            {canRemove && removingId !== member.user_id && (
              <CampAction danger secondary disabled={removing} onPress={() => {
                setRemovingId(member.user_id);
                setRemoveError(null);
              }}>Pašalinti iš renginio</CampAction>
            )}
            {canRemove && removingId === member.user_id && (
              <>
                <CampMessage>{`Ar pašalinti „${name}“? Šis narys praras prieigą prie renginio, o ankstesni pakvietimai taps negaliojantys.`}</CampMessage>
                {removeError && <CampMessage error>{removeError}</CampMessage>}
                <CampAction danger disabled={removing} onPress={() => void removeMember(member.user_id)}>
                  {removing ? 'Šalinama…' : 'Patvirtinti pašalinimą'}
                </CampAction>
                <CampAction secondary disabled={removing} onPress={() => setRemovingId(null)}>Atšaukti</CampAction>
              </>
            )}
          </View>
        );
      })}
    </CampForm>
  );
}

const styles = StyleSheet.create({
  camp: { color: '#4b5563', fontSize: 17 },
  heading: { color: '#1c1c1e', fontSize: 18, fontWeight: '700', marginTop: 8 },
  member: { gap: 7, padding: 12, borderRadius: 10, backgroundColor: '#fff' },
  memberHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  name: { flexShrink: 1, color: '#1c1c1e', fontSize: 15 },
  role: { color: '#2f6f4f', fontSize: 13 },
  refresh: { paddingVertical: 9, paddingHorizontal: 3 },
  detail: { color: '#4b5563', fontSize: 14 },
});
