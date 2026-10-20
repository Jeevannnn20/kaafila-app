import {afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({from:vi.fn(),select:vi.fn(),order:vi.fn()}));
vi.mock('../../src/lib/server/supabase.ts',()=>({createServerClient:()=>({from:mocks.from})}));
import {getDestinationNames} from '../../src/lib/server/catalog';
afterEach(()=>vi.resetAllMocks());
it('loads catalog names only, including newly added destinations without a code change',async()=>{
 mocks.from.mockReturnValue({select:mocks.select});mocks.select.mockReturnValue({order:mocks.order});mocks.order.mockResolvedValue({data:[{name:'Gokarna'},{name:'New catalog destination'},{name:'Udaipur'}],error:null});
 expect(await getDestinationNames()).toEqual(['Gokarna','New catalog destination','Udaipur']);expect(mocks.from).toHaveBeenCalledWith('destinations');expect(mocks.select).toHaveBeenCalledWith('name');expect(mocks.order).toHaveBeenCalledWith('name');
});
it('does not substitute a stale hard-coded list if the catalog cannot be loaded',async()=>{
 mocks.from.mockReturnValue({select:mocks.select});mocks.select.mockReturnValue({order:mocks.order});mocks.order.mockResolvedValue({data:null,error:{message:'sensitive database details'}});
 await expect(getDestinationNames()).rejects.toThrow('Could not load destinations. Please try again.');
});
