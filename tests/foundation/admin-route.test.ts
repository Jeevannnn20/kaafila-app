import { afterEach, expect, it, vi } from 'vitest';
const overview=vi.hoisted(()=>vi.fn());
vi.mock('../../src/lib/server/catalog.ts',()=>({getCatalogOverview:overview}));
import { GET } from '../../src/app/admin/catalog/route';
afterEach(()=>{vi.unstubAllEnvs();overview.mockReset();});
it('rejects the admin page with HTTP 401 and no counts when no valid token is supplied',async()=>{
 vi.stubEnv('ADMIN_TOKEN','synthetic-route-token');
 for(const header of [undefined,'Bearer wrong','Basic invalid']){
  const response=await GET(new Request('http://localhost/admin/catalog',{headers:header?{Authorization:header}:{}}));
  expect(response.status).toBe(401);expect(response.headers.get('www-authenticate')).toContain('Basic');expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).not.toContain('synthetic-route-token');
 }
 expect(overview).not.toHaveBeenCalled();
});
it('renders counts, freshness and four source groups only after server authorization, escaping text',async()=>{
 vi.stubEnv('ADMIN_TOKEN','synthetic-route-token');
 overview.mockResolvedValue([{id:'id',name:'Goa <script>',country:'India',stays:8,pois:6,transport_bands:4,oldest_checked_on:'2026-10-20',newest_checked_on:'2026-10-21',source_mix:{curated:5,sample:14}}]);
 const response=await GET(new Request('http://localhost/admin/catalog',{headers:{Authorization:'Bearer synthetic-route-token'}}));
 expect(response.status).toBe(200);expect(overview).toHaveBeenCalledWith('synthetic-route-token');
 const html=await response.text();expect(html).toContain('8 stays · 6 POIs · 4 transport bands');expect(html).toContain('Goa &lt;script&gt;');
 for(const value of ['2026-10-20','2026-10-21','curated: 5','sample: 14','mindcase: 0','places: 0'])expect(html).toContain(value);
 expect(html).not.toContain('synthetic-route-token');
});
