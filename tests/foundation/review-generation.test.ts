import {afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn(),generate:vi.fn()}));
vi.mock('../../src/lib/server/supabase.ts',()=>({createServerClient:()=>({rpc:mocks.rpc})}));
vi.mock('../../src/lib/server/plans.ts',()=>({generatePlans:mocks.generate}));
import {advanceReview} from '../../src/lib/server/review';
afterEach(()=>vi.resetAllMocks());
it('automatically invokes M3 regeneration after an all-vetoed review is atomically excluded',async()=>{
 mocks.rpc.mockResolvedValueOnce({data:{status:'READY',version:1,revision:'current',reviewStartedAt:'2026-10-22T00:00:00Z',members:['m'],ballots:[],plans:[{id:'p',vetoed:true,headroom:1000,score:3}]},error:null});
 mocks.rpc.mockResolvedValueOnce({data:{status:'REGENERATE'},error:null});mocks.generate.mockResolvedValue({cached:false});
 expect(await advanceReview('trip')).toEqual({status:'REGENERATE'});expect(mocks.rpc.mock.calls[1][1].p_args.mode).toBe('regenerate');expect(mocks.generate).toHaveBeenCalledWith('trip');
});
