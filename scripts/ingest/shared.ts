import { readdir, readFile } from 'node:fs/promises';
export const categories=['food','nightlife','beach','nature','culture','adventure'] as const;
export const reviewTags=['good_for_groups','nightlife_nearby','quiet','walkable','dorm_style'] as const;
export type Row=Record<string,unknown>;
export function object(value: unknown): Row { return value!==null && typeof value==='object' && !Array.isArray(value) ? value as Row : {}; }
export function text(value: unknown): string { return typeof value==='string'?value.trim():''; }
export function number(value: unknown): number | null {
 if(value===null||value===undefined||value==='')return null;
 const n=typeof value==='number'?value:typeof value==='string'?Number(value.replace(/[,₹]/g,'')):NaN;
 return Number.isFinite(n)?n:null;
}
export function listingRows(value: unknown): unknown[] {
 if(Array.isArray(value))return value;
 const root=object(value),data=object(root.data);
 for(const rows of [root.listings,root.results,root.properties,root.data,data.listings,data.results])if(Array.isArray(rows))return rows;
 return [];
}
export async function rawFiles(directory: string) {
 try { return (await readdir(directory)).filter(n=>n.endsWith('.json')).sort().map(name=>`${directory}/${name}`); }
 catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return [];throw new Error('Could not read raw import directory.');}
}
export async function readJSON(path: string): Promise<unknown> {try{return JSON.parse(await readFile(path,'utf8'));}catch{throw new Error('Invalid raw JSON; import stopped without printing its contents.');}}
export function canonicalURL(value: unknown): string {
 const u=new URL(text(value));if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw new Error('Invalid listing URL');
 u.protocol='https:';u.hash='';u.search='';u.hostname=u.hostname.replace(/^www\./,'');
 if(/^airbnb\.(com|co\.in|co\.uk)$/.test(u.hostname))u.hostname='airbnb.com';
 if(u.hostname==='booking.com')u.pathname=u.pathname.replace(/\.[a-z]{2}(?:-[a-z]{2})?\.html$/i,'.html');
 u.pathname=u.pathname.replace(/\/+$/,'')||'/';return u.href;
}
export function dedupeBy<T>(rows:T[],key:(row:T)=>string):T[]{return [...new Map(rows.map(row=>[key(row),row])).values()];}
