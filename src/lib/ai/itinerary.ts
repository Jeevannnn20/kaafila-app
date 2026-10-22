import 'server-only';
import { z } from 'zod';
const poiSchema=z.object({id:z.uuid(),name:z.string().max(200),category:z.string(),tags:z.array(z.string())});
export const composerInput=z.object({destination:z.string(),dates:z.object({start:z.iso.date(),end:z.iso.date()}),nights:z.number().int().min(1),paceTarget:z.number().min(1).max(5),interests:z.array(z.string()),foodConstraints:z.array(z.string()),pois:z.array(poiSchema)});
export type ComposerInput=z.infer<typeof composerInput>;
const slotSchema=z.object({slot:z.enum(['morning','afternoon','evening']),kind:z.enum(['poi','free','travel']),poi_id:z.uuid().nullable(),est_cost_per_person_inr:z.literal(0),text:z.string().max(240)}).strict();
export const itinerarySchema=z.object({days:z.array(z.object({day:z.number().int().positive(),slots:z.array(slotSchema).length(3)}).strict())}).strict();
export type Itinerary=z.infer<typeof itinerarySchema>;
export function composerRequest(input:ComposerInput) {
  const safe=composerInput.parse(input);
  return {systemInstruction:{parts:[{text:'Compose only from the supplied POIs. Never include traveller names or budgets. Return nights+1 days numbered from 1, with morning, afternoon, evening in order. Each slot is poi, free or travel. A poi slot must use a supplied poi_id and exactly "Visit NAME." using that POI name. Free slots must have null poi_id and exactly "limited data — explore locally". Travel slots must have null poi_id and exactly "Travel to DESTINATION." or "Travel home.". Costs must be 0: unknown/included in the daily allowance, not a claim of free entry. Respect aggregate pace/interests/food constraints without inventing venues. prefer free or low-cost options; if a paid add-on isn\'t clearly worth it for this group, say so and suggest the free alternative; never upsell.'}]},contents:[{role:'user',parts:[{text:JSON.stringify(safe)}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:z.toJSONSchema(itinerarySchema)}};
}
export function validateItinerary(value:unknown,input:ComposerInput):Itinerary {
  const result=itinerarySchema.parse(value);
  if(result.days.length!==input.nights+1)throw new Error('InvalidDays');
  result.days.forEach((day,i)=>{
    if(day.day!==i+1 || day.slots.map(s=>s.slot).join()!=='morning,afternoon,evening')throw new Error('InvalidSlots');
    for(const slot of day.slots) {
      if(slot.kind==='poi') {const poi=input.pois.find(p=>p.id===slot.poi_id);if(!poi||slot.text!==`Visit ${poi.name}.`)throw new Error('UngroundedPOI');}
      else if(slot.poi_id!==null || (slot.kind==='free'?slot.text!=='limited data — explore locally':![`Travel to ${input.destination}.`,'Travel home.'].includes(slot.text)))throw new Error('UngroundedText');
    }
  }); return result;
}
export function templateItinerary(input:ComposerInput):Itinerary {
  let index=0;
  return {days:Array.from({length:input.nights+1},(_,day)=>({day:day+1,slots:(['morning','afternoon','evening'] as const).map((slot,i)=>{
    const travel=day===0&&i===0?`Travel to ${input.destination}.`:day===input.nights&&i===2?'Travel home.':null;
    const poi=travel?null:input.pois[index++];
    return {slot,kind:travel?'travel':poi?'poi':'free',poi_id:poi?.id||null,est_cost_per_person_inr:0,text:travel||(poi?`Visit ${poi.name}.`:'limited data — explore locally')};
  })}))};
}
export async function composeItinerary(raw:ComposerInput,options:{key?:string;model?:string;fetch?:typeof fetch;timeoutMs?:number}={}) {
  const input=composerInput.parse(raw), key=options.key??process.env.GEMINI_API_KEY;
  if(key)for(let attempt=0;attempt<2;attempt++)try {
    const response=await (options.fetch||fetch)(`https://generativelanguage.googleapis.com/v1beta/models/${options.model||process.env.GEMINI_MODEL||'gemini-3.5-flash-lite'}:generateContent`,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify(composerRequest(input)),signal:AbortSignal.timeout(options.timeoutMs??(attempt===0?6500:3500))});
    if(!response.ok)continue;
    const body=await response.json(); const text=body.candidates?.[0]?.content?.parts?.filter((p:{text?:string;thought?:boolean})=>p.text&&!p.thought).map((p:{text:string})=>p.text).join('');
    return {itinerary:validateItinerary(JSON.parse(text),input),source:'gemini' as const};
  }catch { /* Provider errors never include request bodies, keys, or private data in logs. */ }
  return {itinerary:templateItinerary(input),source:'template' as const};
}
