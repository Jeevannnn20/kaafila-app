import 'server-only';
import { requireAdmin } from './admin.ts';
import { createServerClient } from './supabase.ts';
export interface CatalogCount {id:string;name:string;country:string;stays:number;pois:number;transport_bands:number;oldest_checked_on:string;newest_checked_on:string;source_mix:Record<string,number>}
export async function getCatalogOverview(token:string|undefined):Promise<CatalogCount[]> {
 requireAdmin(token); // Authorize before client construction or any database call.
 const{data,error}=await createServerClient().rpc('kaafila_catalog_overview');
 if(error)throw new Error('Could not load the catalog. Verify the catalog migration and server connection.');
 return data as CatalogCount[];
}

// Public trip creation needs names only; the privileged client stays on the server.
export async function getDestinationNames():Promise<string[]> {
 const {data,error}=await createServerClient().from('destinations').select('name').order('name');
 if(error)throw new Error('Could not load destinations. Please try again.');
 return (data||[]).map(row=>row.name as string);
}
