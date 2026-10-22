import {expect,it} from 'vitest';
import {decideLock,type LockInput} from '../../src/lib/engine/lock';
const base:LockInput={plans:[{id:'a',vetoed:false,headroom:100,score:2},{id:'b',vetoed:false,headroom:200,score:1}],members:['one','two'],ballots:[],reviewStartedAt:'2026-10-22T00:00:00Z',now:Date.parse('2026-10-22T01:00:00Z')};
const ballot=(memberId:string,order=['a','b'])=>({memberId,ranks:order.map((planId,i)=>({planId,rank:i+1}))});
it('does not lock before complete rankings or an authorised 24-hour override',()=>{
 expect(decideLock({...base,ballots:[ballot('one')]})).toEqual({status:'waiting'});
 expect(decideLock({...base,organiserRequested:true,now:Date.parse('2026-10-22T23:59:59Z')})).toEqual({status:'waiting'});
 expect(decideLock({...base,now:Date.parse('2026-10-24T00:00:00Z')})).toEqual({status:'waiting'});
 expect(decideLock({...base,organiserRequested:true,now:Date.parse('2026-10-23T00:00:00Z')})).toEqual({status:'lock',winnerId:'b'});
});
it('uses rank sum first, then higher private headroom, then score, then stable ID',()=>{
 expect(decideLock({...base,ballots:[ballot('one'),ballot('two')]})).toEqual({status:'lock',winnerId:'a'});
 expect(decideLock({...base,ballots:[ballot('one'),ballot('two',['b','a'])]})).toEqual({status:'lock',winnerId:'b'});
 const plans=base.plans.map(p=>({...p,headroom:100}));expect(decideLock({...base,plans,ballots:[ballot('one'),ballot('two',['b','a'])]})).toEqual({status:'lock',winnerId:'a'});
 for(const order of [plans,[...plans].reverse()])expect(decideLock({...base,plans:order.map(p=>({...p,score:1})),ballots:[ballot('one'),ballot('two',['b','a'])]})).toEqual({status:'lock',winnerId:'a'});
});
it('neutral non-responders add equally and cannot change the winner',()=>{
 expect(decideLock({...base,ballots:[ballot('one')],organiserRequested:true,now:Date.parse('2026-10-23T00:00:00Z')})).toEqual({status:'lock',winnerId:'a'});
});
it('excludes vetoed winners and regenerates only when every candidate was vetoed',()=>{
 expect(decideLock({...base,plans:[{...base.plans[0],vetoed:true},base.plans[1]],ballots:[ballot('one'),ballot('two')]})).toEqual({status:'lock',winnerId:'b'});
 expect(decideLock({...base,plans:base.plans.map(p=>({...p,vetoed:true}))})).toEqual({status:'regenerate'});
 expect(decideLock({...base,plans:[]})).toEqual({status:'waiting'});
});
it('rejects partial, duplicate and foreign ballots',()=>{
 expect(()=>decideLock({...base,ballots:[{memberId:'one',ranks:[{planId:'a',rank:1}]}]})).toThrow('InvalidRanking');
 expect(()=>decideLock({...base,ballots:[ballot('outside')]})).toThrow('InvalidRanking');
 expect(()=>decideLock({...base,ballots:[ballot('one'),ballot('one')]})).toThrow('InvalidRanking');
});
