export type CampRole = 'participant' | 'organizer';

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
  invite_code: string;
  created_by: string;
}

export interface CampMember {
  camp_id: string;
  user_id: string;
  role: CampRole;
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
