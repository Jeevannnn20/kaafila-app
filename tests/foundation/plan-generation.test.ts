import {afterEach,expect,it,vi} from 'vitest';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('../../src/lib/server/supabase.ts',()=>({createServerClient:()=>({rpc})}));
import {generatePlans} from '../../src/lib/server/plans';
afterEach(()=>{vi.unstubAllEnvs();rpc.mockReset();});
it('persists a safe NoFit for older trips missing catalog-planning settings',async()=>{
 vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','test-only-hash-key');
 rpc.mockResolvedValueOnce({data:{trip:{destination_mode:'fixed',destination:'Goa',destination_shortlist:[],origin_city:null,trip_length_nights:null,min_responders:3,plan_inputs_hash:null,plan_revision:null},revision:'legacy-revision',members:Array.from({length:3},()=>({status:'CONFIRMED',ceiling_inr:50000,deal_breakers:[],available_dates:[],interests:null,pace:null,room_pref:null,food_pref:null})),destinations:[],stays:[],bands:[],pois:[]},error:null});
 rpc.mockResolvedValueOnce({data:{cached:false},error:null});
 expect(await generatePlans('11111111-1111-4111-8111-111111111111')).toEqual({cached:false});
 const args=rpc.mock.calls[1][1];expect(args.p_action).toBe('save');expect(args.p_args.plans).toEqual([]);expect(JSON.stringify(args)).not.toContain('50000');
});
