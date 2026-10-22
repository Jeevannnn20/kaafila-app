import 'server-only';
import type { MemberStatus, TripStatus } from './types.ts';
export class IllegalTransition extends Error {
  constructor() { super('IllegalTransition'); this.name = 'IllegalTransition'; }
}
export const memberTransitions: Readonly<Record<MemberStatus, readonly MemberStatus[]>> = {
  INVITED: ['ANSWERED', 'DEFERRED', 'DROPPED'],
  ANSWERED: ['CONFIRMED', 'DEFERRED', 'DROPPED'],
  CONFIRMED: ['ANSWERED', 'DEFERRED', 'DROPPED'],
  DEFERRED: ['ANSWERED', 'DROPPED'], DROPPED: [],
};
export const tripTransitions: Readonly<Record<TripStatus, readonly TripStatus[]>> = {
  INTAKE: ['READY'], READY: ['INTAKE', 'PUBLISHED', 'LOCKED'], PUBLISHED: ['INTAKE', 'READY', 'LOCKED'], LOCKED: ['INTAKE'],
};
export function assertMemberTransition(from: MemberStatus, to: MemberStatus): void {
  if (from !== to && !memberTransitions[from].includes(to)) throw new IllegalTransition();
}
export function assertTripTransition(from: TripStatus, to: TripStatus): void {
  if (from !== to && !tripTransitions[from].includes(to)) throw new IllegalTransition();
}
