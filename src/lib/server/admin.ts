import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
export class AdminUnauthorized extends Error { constructor(){super('AdminUnauthorized');} }
export function validAdminToken(token:string|undefined,expected=process.env.ADMIN_TOKEN):boolean {
 if(!expected||!token)return false;
 return timingSafeEqual(createHash('sha256').update(token).digest(),createHash('sha256').update(expected).digest());
}
export function adminTokenFromHeader(authorization:string|null):string|undefined {
 if(!authorization)return;
 if(authorization.startsWith('Bearer '))return authorization.slice(7);
 if(authorization.startsWith('Basic ')){
  const decoded=Buffer.from(authorization.slice(6),'base64').toString('utf8'),split=decoded.indexOf(':');
  if(split>=0&&decoded.slice(0,split)==='admin')return decoded.slice(split+1);
 }
}
export function requireAdmin(token:string|undefined){if(!validAdminToken(token))throw new AdminUnauthorized();}
