import type { Influencer, InfluencerPlatform } from '../../types'

/** An item on the talent calendar, as the portal and the Director's page both get it. */
export interface TalentCalendarItem {
  id: number
  title: string
  description: string
  start: string
  end: string
  all_day: boolean
  location: string
  /** Only in the portal: "schedule" items come from the crew schedule. */
  source?: 'talent' | 'schedule'
  /** Only for managers: who it's for. Empty means all talent. */
  influencers?: number[]
  influencer_names?: string[]
}

export type TalentSlackStatus = 'pending' | 'sent' | 'not_found' | 'muted' | 'failed' | 'unavailable'

/** A text sent to talent, with who it went to (managers only). */
export interface TalentMessage {
  id: number
  body: string
  to_everyone: boolean
  recipients: { influencer: number; name: string; photo: string | null; slack_status: TalentSlackStatus; slack_status_display: string }[]
  sent_by_name: string | null
  created_at: string
}

/** Someone on the roster, as a Talent user, and their portal login if they have one (managers only). */
export interface TalentRosterRow {
  id: number
  name: string
  photo: string | null
  talent_label: string
  role_display: string
  phone: string
  email: string
  is_active: boolean
  show: number | null
  show_name: string | null
  season: number | null
  week: number | null
  has_login: boolean
  /** Their account's ID while the login is on, for giving them tasks. */
  user: number | null
  login_email: string | null
  last_login: string | null
  /** Only right after making a login or a new password without choosing one. */
  temporary_password?: string
}

export interface PortalOverview {
  name: string
  production_name: string
  time_zone: string
  /** Today ("YYYY-MM-DD") where the production is. */
  today: string
}

export interface PortalAnnouncement {
  id: number
  title: string
  body: string
  pinned: boolean
  created_by_name: string | null
  created_at: string
}

export interface PortalMessage {
  id: number
  body: string
  sent_by_name: string | null
  created_at: string
}

export interface PortalMenuItem {
  id: number
  name: string
  date: string
  meal: string
  meal_display: string
  ingredients: string[]
}

/** The show they're on and their own numbers. Null means not posted yet. */
export type PortalShow =
  | { show: null }
  | {
      show: { name: string; description: string; status_display: string; season: number | null; week: number | null }
      rank: number | null
      cast_size: number
      votes: number | null
      challenge_wins: number | null
      challenges_played: number
    }

export interface InstagramFeed {
  configured: boolean
  posts: { id: string; caption: string; image: string | null; url: string; posted_at: string | null }[]
}

/** A file talent sent to the media team. */
export interface TalentMedia {
  id: number
  influencer: number | null
  influencer_name: string | null
  influencer_photo: string | null
  title: string
  notes: string
  kind: 'photo' | 'video' | 'audio'
  file_name: string
  size: number
  downloaded_at: string | null
  downloaded_by_name: string | null
  created_at: string
}

/** One person's ranking and stats (managers only). */
export interface TalentStatsRow {
  influencer: number
  name: string
  photo: string | null
  show: number
  show_name: string
  season: number | null
  week: number | null
  rank: number | null
  votes: number | null
  challenge_wins: number | null
}

/** Someone's own profile: the roster entry, without the crew's notes. */
export type PortalProfile = Pick<
  Influencer,
  | 'name'
  | 'talent_label'
  | 'photo'
  | 'show_name'
  | 'season'
  | 'week'
  | 'bio'
  | 'handle'
  | 'links'
  | 'phone'
  | 'email'
  | 'address'
  | 'allergies'
  | 'food_allergies'
  | 'dietary_preferences'
  | 'needs'
  | 'agent_name'
  | 'agent_phone'
  | 'agent_email'
  | 'representation'
  | 'travel_needs'
  | 'lodging_needs'
> &
  Required<Pick<Influencer, 'emergency_contacts' | 'disabilities'>> & { platform: InfluencerPlatform }

/** A document or picture on someone's profile. */
export interface TalentFile {
  id: number
  influencer: number
  kind: 'document' | 'picture'
  title: string
  file_name: string
  size: number | null
  /** Hidden from staff who aren't Directors, Assistants or Site Managers. */
  managers_only: boolean
  /** Pictures: the one shown for them across K-Net. */
  is_profile_picture: boolean
  created_at: string
}
