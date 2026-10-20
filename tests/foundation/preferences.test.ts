import { describe, expect, it } from 'vitest';
import { buildGroupProfile, overlapDates, median, privateDateConflicts } from '../../src/lib/engine/preferences.ts';
import type { PreferenceMember } from '../../src/lib/engine/preferences.ts';
import { datePairs, validRanges } from '../../src/lib/shared/preferences.ts';
const range = (start: string, end: string) => ({ start, end });
const r = (start: number,end: number) => range(`2026-12-${String(start).padStart(2,'0')}`,`2026-12-${String(end).padStart(2,'0')}`);
const person = (overrides: Partial<PreferenceMember> = {}): PreferenceMember => ({ ceiling_inr: 45000, available_dates: [r(1,10)], interests: ['beach','food'], pace: 3, room_pref: 'share_ok', food_pref: 'no_pref', ...overrides });
describe('date windows, measured in nights', () => {
  it('finds the all-member overlap and never mutates inputs', () => {
    const members=[person(),person({available_dates:[r(4,12)]}),person({available_dates:[r(2,8)]}),person({available_dates:[r(3,9)]})];
    const copy=structuredClone(members);
    expect(overlapDates(members,3)).toEqual({ranges:[r(4,8)],maxParticipants:4,everyoneAvailable:true});
    expect(members).toEqual(copy);
  });
  it('handles no common overlap by returning maximum attendance, with no names or exclusion list', () => {
    const dates=overlapDates([person({available_dates:[r(1,5)]}),person({available_dates:[r(2,6)]}),person({available_dates:[r(12,17)]})],3);
    expect(dates).toEqual({ranges:[r(2,5)],maxParticipants:2,everyoneAvailable:false});
    expect(privateDateConflicts(dates,[r(12,17)],3)).toEqual([{...r(2,5),can_attend:false}]);
    expect(privateDateConflicts(dates,[r(1,5)],3)[0].can_attend).toBe(true);
  });
  it('does not count overlapping ranges from one person twice; accepts multiple disjoint ranges', () => {
    expect(overlapDates([person({available_dates:[r(1,5),r(2,7),r(12,17)]}),person({available_dates:[r(12,16)]})],3))
      .toEqual({ranges:[r(12,16)],maxParticipants:2,everyoneAvailable:true});
    expect(overlapDates([person({available_dates:[r(1,3),r(3,5)]})],4).everyoneAvailable).toBe(true);
  });
  it('returns no ranges when nobody has a stay long enough, and handles leap dates', () => {
    expect(overlapDates([person({available_dates:[r(1,2)]})],3)).toEqual({ranges:[],maxParticipants:0,everyoneAvailable:false});
    expect(overlapDates([],3).everyoneAvailable).toBe(false);
    expect(overlapDates([{available_dates:[range('2028-02-28','2028-03-02')]}],3).ranges).toEqual([range('2028-02-28','2028-03-02')]);
    expect(() => overlapDates([person()],0)).toThrow('InvalidTripLength');
    expect(validRanges([range('2026-02-30','2026-03-04')])).toBe(false);
    expect(validRanges([r(1,6)],{start:'2026-12-02',end:'2026-12-10',nights:3})).toBe(false);
    expect(validRanges([r(2,4)],{start:'2026-12-02',end:'2026-12-10',nights:3})).toBe(false);
    expect(() => datePairs(['2026-12-01'])).toThrow();
  });
});
it('returns only aggregate GroupProfile fields from a four-person trip', () => {
  const members=[person(),person({ceiling_inr:55000,pace:4,interests:['food'],room_pref:'own_room',food_pref:'veg'}),person({ceiling_inr:65000,pace:2,interests:['culture'],food_pref:'jain'}),person({ceiling_inr:75000,pace:5,interests:[],food_pref:'non_veg'})]
    .map((member,i) => ({...member,id:`private-id-${i}`,name:`secret-name-${i}`,notes:'private note'}));
  const profile=buildGroupProfile(members,3);
  expect(profile.groupCeiling).toBe(45000);expect(profile.paceTarget).toBe(3.5);
  expect(profile.roomPlan).toEqual({ownRooms:1,sharedRooms:2,totalRooms:3});
  expect(profile.interestVector.food).toBe(.5);expect(profile.interestVector.beach).toBe(.25);
  expect(Object.values(profile.interestVector).reduce((a,b)=>a+b,0)).toBe(1);
  expect(profile.foodConstraints).toEqual(['jain','non_veg','veg']);
  function safe(value: unknown) {
    if (Array.isArray(value)) value.forEach(safe);
    else if(value && typeof value==='object') for(const[key,item]of Object.entries(value)){expect(['id','name','member_id','display_name','ceiling_inr','members','notes','excluded','unavailable_members']).not.toContain(key);safe(item);}
  }
  safe(profile);const json=JSON.stringify(profile);
  for(const secret of ['private-id','secret-name','private note','55000','65000','75000'])expect(json).not.toContain(secret);
});
it('uses a true median and twin-sharing room math, including odd sharing groups', () => {
  expect(median([5,1,4,2])).toBe(3);expect(median([5,1,2])).toBe(2);
  for(const[rooms,shared]of [[0,2],[1,2],[2,1],[3,1],[4,0]]) {
    const members=Array.from({length:4},(_,i)=>person({room_pref:i<rooms?'own_room':'share_ok'}));
    expect(buildGroupProfile(members,3).roomPlan).toEqual({ownRooms:rooms,sharedRooms:shared,totalRooms:rooms+shared});
  }
  expect(buildGroupProfile([person({interests:[]})],3).interestVector.food).toBe(0);
  expect(() => median([])).toThrow();expect(() => buildGroupProfile([],3)).toThrow();
});

it('matches a brute-force night-by-night calendar across varied multi-range inputs', () => {
  let seed=17;
  const random=(n:number)=>{seed=(seed*1664525+1013904223)>>>0;return seed%n;};
  for(let attempt=0;attempt<80;attempt++){
    const nights=1+random(5);
    const dates=Array.from({length:4},()=>Array.from({length:random(4)},()=>{const start=1+random(12);return {start,end:start+1+random(6)};}));
    const members=dates.map(ranges=>({available_dates:ranges.map(({start,end})=>r(start,end))}));
    const counts=Array.from({length:20},(_,i)=>{const start=i+1;return dates.filter(ranges=>Array.from({length:nights},(_,j)=>start+j).every(n=>ranges.some(range=>range.start<=n&&range.end>=n+1))).length;});
    const maximum=Math.max(...counts);
    const expected=counts.flatMap((count,i)=>count===maximum&&count>0?[i+1]:[]);
    const result=overlapDates(members,nights);
    const starts=result.ranges.flatMap(range=>{const first=Number(range.start.slice(-2)),last=Number(range.end.slice(-2))-nights;return Array.from({length:last-first+1},(_,i)=>first+i);});
    expect(result.maxParticipants).toBe(maximum);expect([...new Set(starts)].sort((a,b)=>a-b)).toEqual(expected);
  }
});
