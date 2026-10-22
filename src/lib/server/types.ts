import 'server-only';
import type { DateRange, Interest, RoomPreference, FoodPreference } from '../shared/preferences.ts';
export type MemberStatus = 'INVITED' | 'ANSWERED' | 'CONFIRMED' | 'DEFERRED' | 'DROPPED';
export type TripStatus = 'INTAKE' | 'READY' | 'PUBLISHED' | 'LOCKED';
export interface MemberSummary { display_name: string; status: MemberStatus }
export interface MemberRecord extends MemberSummary { id: string; trip_id: string }
export interface OrganiserStatus {
  members: MemberSummary[];
  counts: { total: number; active: number; answered: number; confirmed: number; invited: number; deferred: number; dropped: number };
}
export interface PrivateInput { ceiling_inr?: number | null; deal_breakers: string[]; ideal_day: string | null; deferred?: boolean; available_dates?: DateRange[]; interests?: Interest[]; pace?: number | null; room_pref?: RoomPreference | null; food_pref?: FoodPreference | null; notes?: string | null }
export interface Option {
  id: string; destination: string; title: string; per_person_inr: number;
  tags: string[]; notes: string | null; checked_on: string;
}
export interface PlanSnapshot {
  trip: { destination: string | null; min_responders: number };
  members: { status: MemberStatus; ceiling_inr: number | null; deal_breakers: string[] }[];
  options: Option[];
}
// Only the published group projection may expose the unattributed minimum.
// Never serialize the internal snapshot or per-member inputs to shared screens.
export interface Plan { group_max_inr: number; options: Option[] }
export interface PrivateView { my_ceiling: number; my_share: number; my_spare: number }
export interface CommandStore { call<T>(action: string, args: Record<string, unknown>): Promise<T> }

export interface GroupPlan {
  name: string; status: TripStatus; confirmed: number; total: number; previously_published: boolean;
  group_max_inr?: number;
  options?: Pick<Option, 'id' | 'title' | 'per_person_inr' | 'tags' | 'checked_on'>[];
}
