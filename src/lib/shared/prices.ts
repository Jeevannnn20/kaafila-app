export interface PriceProvenance {source:string;checked_on:string}
export function priceLabel(provenance:PriceProvenance[]):string {
 const checked=provenance.map(p=>p.checked_on).sort()[0];
 const sources=[...new Set(provenance.map(p=>p.source))].sort();
 return `indicative · checked ${checked} · ${sources.join(' / ')}`;
}
