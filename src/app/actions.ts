'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createTrip, submitPrivate, editPrivate, confirmPrivate, publish } from '@/lib/server/data';
import { InvalidLink, memberLinkForInvite, memberScreen, checkToken } from '@/lib/server/screens';
import { combineIdealDay, dealBreakers, validBudget } from '@/lib/shared/intake';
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
  if (!name || !['Goa', 'Da Nang', 'Other'].includes(choice) || !destination || names.length < 3 || names.some(n => !n) || new Set(names.map(n => n.toLowerCase())).size !== names.length) {
    return { error: 'Add a trip name, destination and at least three different names, including yourself.' };
  }
  if (start_date && end_date && end_date < start_date) return { error: 'The end date must be on or after the start date.' };
  try {
    const trip = await createTrip({ name, destination, dates: { start_date, end_date }, memberNames: names });
    return { url: new URL(trip.organiser_link).pathname };
  } catch { return { error: 'We couldn’t create the trip. Check the dates and try again.' }; }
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
    await memberScreen(token);
    const result = await submitPrivate(token, { ceiling_inr: amount, deal_breakers: [...new Set(tags)],
      ideal_day: combineIdealDay(String(form.get('idealDay') || ''), String(form.get('anythingElse') || '')) });
    revalidatePath(`/m/${token}`);
    return { version: result.version };
  } catch (error) { return { error: message(error) }; }
}
export async function confirmAnswerAction(token: string, version: number): Promise<ActionResult> {
  if (!Number.isInteger(version) || version < 1) return { error: 'Reload to check your latest read-back.' };
  try { await confirmPrivate(token, version); revalidatePath(`/m/${token}`); return {}; }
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
export async function deferAnswerAction(token: string): Promise<ActionResult> {
  try {
    const own = await memberScreen(token);
    await submitPrivate(token, { ceiling_inr: null, deal_breakers: own.input?.deal_breakers || [], ideal_day: own.input?.ideal_day || null, deferred: true });
    revalidatePath(`/m/${token}`); return {};
  } catch (error) { return { error: message(error) }; }
}

export async function publishPlanAction(token: string): Promise<ActionResult> {
  try {
    checkToken(token);
    await publish(token); // Rechecks every confirmation atomically; UI gating is not authorization.
    revalidatePath(`/o/${token}`);
    revalidatePath('/g/[invite_code]', 'page');
    revalidatePath('/m/[member_token]', 'page');
    return {};
  } catch {
    return { error: 'Everyone needs to confirm their current answer before you can reveal the plan. Refresh and try again.' };
  }
}
