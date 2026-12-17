export type CampRole = 'participant' | 'organizer';

export interface InviteRecipient {
  email: string;
  firstName: string;
  lastName: string;
}

export interface EventMember {
  user_id: string;
  display_name: string;
  email: string | null;
  role: CampRole;
  has_invitation_name: boolean;
}

export type ParticipationStatus = 'going' | 'not_going';

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface Camp {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  created_by: string;
  participant_limit: number | null;
}

export interface CampMember {
  camp_id: string;
  user_id: string;
  role: CampRole;
}

export interface CampGroup {
  id: string;
  name: string;
}

export interface CampParticipant {
  user_id: string;
  display_name: string;
  email: string | null;
  group_id: string | null;
  last_message_at: string | null;
}

export interface CampMessageEntry {
  id: string;
  sender_id: string;
  body: string;
  sent_at: string;
}

export interface Activity {
  id: string;
  camp_id: string;
  title: string;
  location: string | null;
  starts_at: string;
  ends_at: string | null;
  description: string | null;
  image_url: string | null;
  participant_limit: number | null;
}

export interface Participation {
  activity_id: string;
  user_id: string;
  status: ParticipationStatus;
  people_count: number;
}

export interface ActivityRegistration extends Pick<Participation, 'status' | 'people_count'> {
  adult_count: number | null;
  child_ages: number[] | null;
}

export interface EventRegistration {
  status: ParticipationStatus | null;
  adult_count: number | null;
  child_ages: number[] | null;
  available_places: number | null;
  booked_activities: number;
}

export interface EventActivity extends Activity {
  booked_people: number;
  available_places: number | null;
}

export interface ActivityBooking extends Omit<ActivityRegistration, 'status' | 'people_count'> {
  status: ParticipationStatus | null;
  people_count: number | null;
  adult_positions: number[] | null;
  child_positions: number[] | null;
  available_places: number | null;
}

export interface EventActivityAttendance extends Pick<Activity, 'id' | 'title' | 'starts_at' | 'ends_at' | 'participant_limit'> {
  total_people: number;
}

export interface ActivityAttendanceSummary {
  registration_count: number;
  total_people: number;
  adult_count: number;
  child_count: number;
  children_0_6: number;
  children_7_12: number;
  children_13_17: number;
  unspecified_people: number;
}

export interface ActivityRegistrationEntry {
  user_id: string;
  email: string | null;
  people_count: number;
  adult_count: number | null;
  child_count: number | null;
}
