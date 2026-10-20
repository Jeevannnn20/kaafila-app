import 'server-only';
import { randomBytes } from 'node:crypto';
import { buildGroupProfile } from '../engine/preferences.ts';
import type { PreferenceMember } from '../engine/preferences.ts';
import { datePairs, dateDay, interests, validRanges } from '../shared/preferences.ts';
import { computePlanPure, privateViewPure } from './plan.ts';
import { createCommandStore } from './supabase.ts';
import type { CommandStore, MemberRecord, MemberSummary, OrganiserStatus, PlanSnapshot, PrivateInput, PrivateView } from './types.ts';

export interface CreateTripInput {
  name: string; destination?: string;
  dates?: { start_date?: string; end_date?: string }; memberNames: string[];
  origin_city?: string; date_window_start?: string; date_window_end?: string; trip_length_nights?: number;
  destination_mode?: 'fixed' | 'shortlist' | 'open'; destination_shortlist?: string[];
}
const token = () => randomBytes(24).toString('base64url');
function requiredText(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('InvalidInput');
  return value.trim();
}
function privateArgs(input: PrivateInput): Record<string, unknown> {
  if (input.ceiling_inr != null && (!Number.isInteger(input.ceiling_inr) || input.ceiling_inr <= 0 || input.ceiling_inr > 2147483647)) throw new Error('InvalidInput');
  if (!Array.isArray(input.deal_breakers) || input.deal_breakers.some(x => typeof x !== 'string') ||
      (input.ideal_day !== null && typeof input.ideal_day !== 'string') ||
      (input.deferred !== undefined && typeof input.deferred !== 'boolean')) throw new Error('InvalidInput');
  if (!validRanges(input.available_dates || []) || (input.interests && (input.interests.length>4 || new Set(input.interests).size!==input.interests.length || input.interests.some(i => !interests.includes(i)))) ||
      (input.pace != null && (!Number.isInteger(input.pace) || input.pace<1 || input.pace>5)) ||
      (input.room_pref != null && !['share_ok','own_room'].includes(input.room_pref)) ||
      (input.food_pref != null && !['veg','jain','non_veg','no_pref'].includes(input.food_pref)) ||
      (input.notes != null && typeof input.notes !== 'string')) throw new Error('InvalidInput');
  return { ceiling_inr: input.ceiling_inr ?? null, deal_breakers: input.deal_breakers, ideal_day: input.ideal_day, deferred: input.deferred ?? false,
    available_dates: (input.available_dates || []).flatMap(r => [r.start,r.end]), interests: input.interests || [],
    pace: input.pace ?? null, room_pref: input.room_pref ?? null, food_pref: input.food_pref ?? null, notes: input.notes ?? null };

}
export function createDataLayer(store: CommandStore, appURL: string) {
  const base = new URL(appURL);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid app URL');
  return {
    async createTrip(input: CreateTripInput) {
      const name = requiredText(input.name);
      if (!Array.isArray(input.memberNames) || !input.memberNames.length) throw new Error('InvalidInput');
      const organiserToken = token(), inviteCode = token();
      const members = input.memberNames.map(name => ({ display_name: requiredText(name), member_token: token() }));
      const dates = input.dates ?? {};
      for (const date of [dates.start_date, dates.end_date]) {
        if (date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw new Error('InvalidInput');
      }
      if (dates.start_date && dates.end_date && dates.end_date < dates.start_date) throw new Error('InvalidInput');
      if (input.destination_mode && !['fixed','shortlist','open'].includes(input.destination_mode)) throw new Error('InvalidInput');
      if (input.destination_shortlist && (!Array.isArray(input.destination_shortlist) || input.destination_shortlist.some(v => typeof v !== 'string' || !v.trim()))) throw new Error('InvalidInput');
      if (Boolean(input.date_window_start) !== Boolean(input.date_window_end)) throw new Error('InvalidInput');
      if (input.date_window_start && input.date_window_end && dateDay(input.date_window_end)<=dateDay(input.date_window_start)) throw new Error('InvalidInput');
      if (input.trip_length_nights !== undefined && (!Number.isInteger(input.trip_length_nights) || input.trip_length_nights<1 || input.trip_length_nights>32767 || !input.date_window_start || !input.date_window_end || dateDay(input.date_window_end)-dateDay(input.date_window_start)<input.trip_length_nights)) throw new Error('InvalidInput');
      const result = await store.call<{ id: string }>('createTrip', {
        name, destination: input.destination_mode && input.destination_mode !== 'fixed' ? null : input.destination?.trim() || null, ...dates,
        origin_city: input.origin_city?.trim() || null, date_window_start: input.date_window_start, date_window_end: input.date_window_end,
        trip_length_nights: input.trip_length_nights, destination_mode: input.destination_mode || 'fixed', destination_shortlist: input.destination_shortlist || [],
        organiser_token: organiserToken, invite_code: inviteCode, members,
      });
      return { trip_id: result.id, organiser_link: new URL(`/o/${organiserToken}`, base).href,
        invite_link: new URL(`/j/${inviteCode}`, base).href };
    },
    async joinByInvite(inviteCode: string) {
      return store.call<MemberSummary[]>('joinByInvite', { invite_code: requiredText(inviteCode) });
    },
    async getMemberByToken(memberToken: string) {
      return store.call<MemberRecord>('getMemberByToken', { member_token: requiredText(memberToken) });
    },
    async submitPrivate(memberToken: string, input: PrivateInput) {
      return store.call<{ status: 'ANSWERED' | 'DEFERRED'; version: number }>('submitPrivate', {
        member_token: requiredText(memberToken), ...privateArgs(input),
      });
    },
    async confirmPrivate(memberToken: string, expectedVersion?: number) {
      return store.call<{ status: 'CONFIRMED' }>('confirmPrivate', { member_token: requiredText(memberToken), expected_version: expectedVersion });
    },
    async editPrivate(memberToken: string, input: PrivateInput) {
      if (input.ceiling_inr == null || input.deferred) throw new Error('InvalidInput');
      return store.call<{ status: 'ANSWERED'; version: number }>('editPrivate', {
        member_token: requiredText(memberToken), ...privateArgs(input),
      });
    },
    async getOrganiserStatus(organiserToken: string) {
      return store.call<OrganiserStatus>('getOrganiserStatus', { organiser_token: requiredText(organiserToken) });
    },
    async computePlan(tripID: string) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tripID)) throw new Error('InvalidInput');
      const snapshot = await store.call<PlanSnapshot>('computePlan', { trip_id: tripID });
      return computePlanPure(snapshot);
    },
    async getGroupProfile(tripID: string) {
      if (!/^[0-9a-f-]{36}$/i.test(tripID)) throw new Error('InvalidInput');
      const snapshot = await store.call<{ nights: number; members: (Omit<PreferenceMember,'available_dates'> & { available_dates: string[] })[] }>('getPreferenceSnapshot', { trip_id: tripID });
      return buildGroupProfile(snapshot.members.map(m => ({ ...m, available_dates: datePairs(m.available_dates) })), snapshot.nights);
    },
    async getPrivateView(memberToken: string) {
      const view = await store.call<PrivateView>('getPrivateView', { member_token: requiredText(memberToken) });
      return privateViewPure(view.my_ceiling, view.my_share);
    },
    async publish(organiserToken: string) {
      return store.call<{ status: 'PUBLISHED' }>('publish', { organiser_token: requiredText(organiserToken) });
    },
  };
}
// Lazy construction allows builds and pure tests without evaluating secrets.
const layer = () => createDataLayer(createCommandStore(), process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000');
export const createTrip = (input: CreateTripInput) => layer().createTrip(input);
export const joinByInvite = (code: string) => layer().joinByInvite(code);
export const getMemberByToken = (token: string) => layer().getMemberByToken(token);
export const submitPrivate = (token: string, input: PrivateInput) => layer().submitPrivate(token, input);
export const confirmPrivate = (token: string, version?: number) => layer().confirmPrivate(token, version);
export const editPrivate = (token: string, input: PrivateInput) => layer().editPrivate(token, input);
export const getOrganiserStatus = (token: string) => layer().getOrganiserStatus(token);
export const computePlan = (id: string) => layer().computePlan(id);
export const getPrivateView = (token: string) => layer().getPrivateView(token);
export const publish = (token: string) => layer().publish(token);

export const getGroupProfile = (id: string) => layer().getGroupProfile(id);
