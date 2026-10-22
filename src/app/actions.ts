'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import {submitReview,advanceReview,reviewCommand,type PrivateVeto} from '@/lib/server/review';
import { tripWindowError } from '@/lib/shared/trip-window';
import { getDestinationNames } from '@/lib/server/catalog';
import { generatePlans } from '@/lib/server/plans';
import { createServerClient } from '@/lib/server/supabase';
import { getMemberByToken, createTrip, submitPrivate, editPrivate, confirmPrivate, publish } from '@/lib/server/data';
import { InvalidLink, memberLinkForInvite, memberScreen, checkToken } from '@/lib/server/screens';
import { dealBreakers, validBudget } from '@/lib/shared/intake';
import { interests, validRanges } from '@/lib/shared/preferences';
import type { DateRange, Interest, RoomPreference, FoodPreference } from '@/lib/shared/preferences';
export interface ActionResult { error?: string; url?: string; version?: number }
const message = (error: unknown) => error instanceof InvalidLink ? 'This private link is no longer available.' :
  error instanceof Error && error.message === 'StaleConfirmation' ? 'Your answer changed in another tab. Reload and check the latest read-back before confirming.' :
  'That didn’t save. Please try again. Your answer has not been confirmed.';
export async function createTripAction(form: FormData): Promise<ActionResult> {
  const name = String(form.get('name') || '').trim();
  const choice = String(form.get('destination') || '');
  const destination = choice === 'Other' ? String(form.get('otherDestination') || '').trim() : choice;
  const names = form.getAll('memberName').map(value => String(value).trim());
  const start_date = String(form.get('start_date') || '') || undefined;
  const end_date = String(form.get('end_date') || '') || undefined;
  const mode = String(form.get('destination_mode') || 'fixed');
  const shortlist = String(form.get('destination_shortlist') || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = String(form.get('origin_city') || '').trim();
  const windowStart = String(form.get('date_window_start') || '');
  const windowEnd = String(form.get('date_window_end') || '');
  const nights = Number(form.get('trip_length_nights'));
  if (!origin || !windowStart || !windowEnd || !Number.isInteger(nights) || nights<1 || !['fixed','shortlist','open'].includes(mode) || (mode==='shortlist' && !shortlist.length)) return { error: 'Add your origin, a date window, trip length and destination choice.' };
  if (!name || (mode==='fixed' && !destination) || names.length < 3 || names.some(n => !n) || new Set(names.map(n => n.toLowerCase())).size !== names.length) {
    return { error: 'Add a trip name, destination and at least three different names, including yourself.' };
  }
  const windowError=tripWindowError(windowStart,windowEnd,nights);
  if(windowError)return {error:windowError};
  if (start_date && end_date && end_date < start_date) return { error: 'The end date must be on or after the start date.' };
  try {
    if(mode==='fixed' && choice!=='Other' && !(await getDestinationNames()).includes(choice)) return {error:'Choose a catalog destination or select Other.'};
    const trip = await createTrip({ name, destination, dates: { start_date, end_date }, memberNames: names, origin_city: origin, date_window_start: windowStart, date_window_end: windowEnd, trip_length_nights: nights, destination_mode: mode as 'fixed' | 'shortlist' | 'open', destination_shortlist: shortlist });
    return { url: new URL(trip.organiser_link).pathname };
  } catch { return { error: 'We couldn’t save the trip right now. Your details are still here; please try again.' }; }
}
export async function chooseMemberAction(code: string, memberID: string) {
  const jar = await cookies(); const cookieName = `kaafila_member_${memberID}`;
  let result;
  try { result = await memberLinkForInvite(code, memberID, jar.get(cookieName)?.value); }
  catch (error) {
    if (error instanceof Error && error.message === 'AlreadyClaimed') redirect(`/j/${code}?claimed=1`);
    redirect('/link-unavailable');
  }
  jar.set(cookieName, result!.token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
  redirect(result!.path);
}

export async function submitAnswerAction(token: string, form: FormData): Promise<ActionResult> {
  const amount = Number(String(form.get('budget') || '').replace(/,/g, ''));
  const tags = form.getAll('deal_breaker').map(String);
  if (!validBudget(amount)) return { error: 'Enter a whole-rupee total of at least ₹1,000.' };
  if (tags.some(tag => !dealBreakers.some(option => option.tag === tag))) return { error: 'Choose deal-breakers from the available options.' };
  try {
    const own = await memberScreen(token);
    const preference = preferenceForm(form);
    if (!validRanges(preference.available_dates, own.window) || (own.window.nights && !preference.available_dates.length)) return { error: 'Choose dates inside the trip window, long enough for this trip.' };
    const result = await submitPrivate(token, { ceiling_inr: amount, deal_breakers: [...new Set(tags)], ...preference });
    revalidatePath(`/m/${token}`);
    return { version: result.version };
  } catch (error) { return { error: message(error) }; }
}
export async function confirmAnswerAction(token: string, version: number): Promise<ActionResult> {
  if (!Number.isInteger(version) || version < 1) return { error: 'Reload to check your latest read-back.' };
  try { await confirmPrivate(token, version);
    const member=await getMemberByToken(token);
    const {data:trip,error}=await createServerClient().from('trips').select('status').eq('id',member.trip_id).single();
    if(error)throw new Error('Plan status unavailable');
    if(trip.status==='READY')await generatePlans(member.trip_id);
    revalidatePath('/g/[invite_code]','page'); revalidatePath('/m/[member_token]','page'); return {}; }
  catch (error) { return { error: message(error) }; }
}
export async function editAnswerAction(token: string): Promise<ActionResult> {
  try {
    const own = await memberScreen(token);
    if (!own.input?.ceiling_inr) return { error: 'Add your own budget first.' };
    const result = await editPrivate(token, own.input);
    revalidatePath(`/m/${token}`); return { version: result.version };
  } catch (error) { return { error: message(error) }; }
}
function preferenceForm(form: FormData) {
  const starts = form.getAll('available_start').map(String), ends = form.getAll('available_end').map(String);
  if (starts.length !== ends.length) throw new Error('InvalidInput');
  const available_dates: DateRange[] = starts.map((start,i) => ({ start, end: ends[i] }));
  const selected = form.getAll('interest').map(String);
  const pace = Number(form.get('pace'));
  const room = String(form.get('room_pref')), food = String(form.get('food_pref'));
  if (selected.length>4 || new Set(selected).size !== selected.length || selected.some(i => !interests.includes(i as Interest)) ||
    !Number.isInteger(pace) || pace<1 || pace>5 || !['share_ok','own_room'].includes(room) || !['veg','jain','non_veg','no_pref'].includes(food)) throw new Error('InvalidInput');
  return { available_dates, interests: selected as Interest[], pace, room_pref: room as RoomPreference, food_pref: food as FoodPreference,
    ideal_day: String(form.get('idealDay') || '').trim() || null, notes: String(form.get('anythingElse') || '').trim() || null };
}
export async function deferAnswerAction(token: string, form?: FormData): Promise<ActionResult> {
  try {
    const own = await memberScreen(token);
    const input = form ? preferenceForm(form) : own.input;
    const amount = form ? Number(form.get('budget')) : own.input?.ceiling_inr;
    if (input?.available_dates && !validRanges(input.available_dates, own.window)) return { error: 'Check the dates before saving.' };
    await submitPrivate(token, { ...input, ceiling_inr: amount && validBudget(amount) ? amount : null,
      deal_breakers: form ? form.getAll('deal_breaker').map(String) : own.input?.deal_breakers || [], ideal_day: input?.ideal_day || null, deferred: true });
    revalidatePath(`/m/${token}`); return {};
  } catch (error) { return { error: message(error) }; }
}

export async function publishPlanAction(token: string): Promise<ActionResult> {
  try {
    checkToken(token);
    const {data:trip,error}=await createServerClient().from('trips').select('id').eq('organiser_token',token).single();
    if(error||!trip)throw new InvalidLink();
    await generatePlans(trip.id);
    await publish(token); // Rechecks every confirmation atomically; UI gating is not authorization.
    revalidatePath(`/o/${token}`);
    revalidatePath('/g/[invite_code]', 'page');
    revalidatePath('/m/[member_token]', 'page');
    return {};
  } catch {
    return { error: 'Everyone needs to confirm their current answer before you can reveal the plan. Refresh and try again.' };
  }
}

function refreshReview(){revalidatePath('/g/[invite_code]','page');revalidatePath('/m/[member_token]','page');revalidatePath('/o/[organiser_token]','page');}
export async function submitPlanReviewAction(token:string,ranks:string[],vetoes:PrivateVeto[]):Promise<ActionResult>{
 try{checkToken(token);await submitReview(token,ranks,vetoes);refreshReview();return {};}catch{refreshReview();return {error:'Your review could not be saved. Refresh to check the current options and try again.'};}
}
export async function reactToPlanAction(code:string,planID:string,kind:string):Promise<ActionResult>{
 try{checkToken(code);if(!/^[-a-f0-9]{36}$/i.test(planID)||!['👍','🤔'].includes(kind))throw Error('InvalidReaction');await reviewCommand('react',{invite_code:code,plan_id:planID,kind});revalidatePath(`/g/${code}`);return {};}catch{return {error:'That reaction did not save. Refresh and try again.'};}
}
export async function lockNowAction(token:string):Promise<ActionResult>{
 try{checkToken(token);const client=createServerClient();const{data:trip,error}=await client.from('trips').select('id').eq('organiser_token',token).single();if(error||!trip)throw Error('NotFound');const result=await advanceReview(trip.id,token);refreshReview();if(result.status==='WAITING')return {error:'Wait until everyone ranks, or until 24 hours have passed.'};return {};}catch{refreshReview();return {error:'The current plans cannot be locked yet. Refresh and check the review status.'};}
}
