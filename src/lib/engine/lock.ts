import 'server-only';
export interface LockPlan {id:string;vetoed:boolean;headroom:number;score:number}
export interface Ballot {memberId:string;ranks:{planId:string;rank:number}[]}
export interface LockInput {plans:LockPlan[];members:string[];ballots:Ballot[];reviewStartedAt:string;now:number;organiserRequested?:boolean}
export function decideLock(input:LockInput):{status:'waiting'|'regenerate'}|{status:'lock';winnerId:string} {
 const {plans,members,ballots}=input;
 if(!members.length||new Set(members).size!==members.length||new Set(plans.map(p=>p.id)).size!==plans.length||plans.some(p=>!Number.isFinite(p.headroom)||!Number.isFinite(p.score)))throw Error('InvalidReview');
 if(!plans.length)return {status:'waiting'};
 const ids=new Set(plans.map(p=>p.id)),seen=new Set<string>();
 for(const ballot of ballots){
  if(!members.includes(ballot.memberId)||seen.has(ballot.memberId)||ballot.ranks.length!==plans.length||new Set(ballot.ranks.map(r=>r.planId)).size!==plans.length||new Set(ballot.ranks.map(r=>r.rank)).size!==plans.length||ballot.ranks.some(r=>!ids.has(r.planId)||!Number.isInteger(r.rank)||r.rank<1||r.rank>plans.length))throw Error('InvalidRanking');
  seen.add(ballot.memberId);
 }
 const eligible=plans.filter(p=>!p.vetoed);
 if(!eligible.length)return {status:'regenerate'};
 const started=Date.parse(input.reviewStartedAt);
 if(!Number.isFinite(started)||!Number.isFinite(input.now))throw Error('InvalidClock');
 if(seen.size!==members.length&&!(input.organiserRequested&&input.now-started>=24*60*60*1000))return {status:'waiting'};
 const sum=(id:string)=>ballots.reduce((total,b)=>total+b.ranks.find(r=>r.planId===id)!.rank,0)+(members.length-ballots.length)*(plans.length+1)/2;
 eligible.sort((a,b)=>sum(a.id)-sum(b.id)||b.headroom-a.headroom||b.score-a.score||(a.id<b.id?-1:a.id>b.id?1:0));
 return {status:'lock',winnerId:eligible[0].id};
}
