import type { SharedPlan, PrivatePlan } from '@/lib/server/plans';
import { formatINR } from '@/lib/shared/intake';
import { priceLabel } from '@/lib/shared/prices';
import type { PriceProvenance } from '@/lib/shared/prices';
function PriceLabel({provenance}:{provenance:PriceProvenance[]}) {
 return <span className="helper price-provenance">{priceLabel(provenance)}</span>;
}
export function PlanCard({plan,own,expanded=false}:{plan:SharedPlan;own?:PrivatePlan['own'];expanded?:boolean}) {
 const s=plan.summary;
 const stays=s.stays.map(({source,checked_on})=>({source,checked_on}));
 const provenance=s.price_provenance?.length?s.price_provenance:[...stays,{source:s.transport.source,checked_on:s.transport.checked_on}];
 return <article className="option-card" aria-label={`${s.destination} plan`}>
 {plan.ruled_out&&<p className="plan-notice" role="status">This plan was ruled out</p>}
 <p className="plan-confidence">Inside everyone’s range.</p>
 <p className="option-price">{formatINR(plan.per_person_base_inr)} <span>base per person</span></p>
 <PriceLabel provenance={provenance}/>
 {own && <p className="private-plan">Your share ≈ {formatINR(own.share)} · {formatINR(own.spare)} spare. Only you see this.<PriceLabel provenance={provenance}/>{own.premium>0 && <span>Your own-room premium: {formatINR(own.premium)}.<PriceLabel provenance={stays}/></span>}</p>}
 <h2>{s.destination}</h2><p>{s.dates.start} – {s.dates.end} · {s.nights} nights</p>
 <ul>{s.stays.map(stay=><li key={stay.id}><strong>{stay.name}</strong> · {stay.kind}<PriceLabel provenance={[stay]}/></li>)}</ul>
 <p className="plan-transport">{s.transport.mode} · band {formatINR(s.transport.typical_inr_low)}–{formatINR(s.transport.typical_inr_high)} per person</p>
 <PriceLabel provenance={[s.transport]}/>
 <p className="helper">Includes the transport midpoint and daily allowance. Room choices can change your private share. Sample/curated prices need verification.</p>
 <details open={expanded}><summary>See day by day</summary>{s.itinerary.days.map(day=><section key={day.day}><h3>Day {day.day}</h3><dl>{day.slots.map(slot=><div key={slot.slot}><dt>{slot.slot}</dt><dd>{slot.text}</dd></div>)}</dl></section>)}<p className="helper">Activity entry prices are unverified; the daily allowance covers estimated spending. A zero item estimate means unknown, not free entry. {s.composer_source==='template'?'Deterministic itinerary.':'Grounded Gemini itinerary.'}</p></details></article>;
}
