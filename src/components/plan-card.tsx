import type { SharedPlan } from '@/lib/server/plans';
import { formatINR } from '@/lib/shared/intake';
export function PlanCard({plan}:{plan:SharedPlan}) {
 const s=plan.summary;
 return <article className="option-card"><h2>{s.destination}</h2><p>{s.dates.start} – {s.dates.end} · {s.nights} nights</p><p className="option-price">{formatINR(plan.per_person_base_inr)} <span>base per person</span></p><p>Inside everyone’s range.</p>
 <ul>{s.stays.map(stay=><li key={stay.id}><strong>{stay.name}</strong> · {stay.kind}<br/><span className="helper">{stay.source} · checked {stay.checked_on}</span></li>)}</ul>
 <p>{s.transport.mode} · indicative band {formatINR(s.transport.typical_inr_low)}–{formatINR(s.transport.typical_inr_high)} per person</p><p className="helper">{s.transport.source} · checked {s.transport.checked_on}. Includes the transport midpoint and daily allowance. Room choices can change your private share. Sample/curated prices need verification.</p>
 <details><summary>Day-by-day itinerary</summary>{s.itinerary.days.map(day=><section key={day.day}><h3>Day {day.day}</h3><dl>{day.slots.map(slot=><div key={slot.slot}><dt>{slot.slot}</dt><dd>{slot.text}</dd></div>)}</dl></section>)}<p className="helper">Activity entry prices are unverified; the daily allowance covers estimated spending. A zero item estimate means unknown, not free entry. {s.composer_source==='template'?'Deterministic itinerary.':'Grounded Gemini itinerary.'}</p></details></article>;
}
