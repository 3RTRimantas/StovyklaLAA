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
