// Candidate only. Never mounted on an HTTP endpoint; no provider credentials here.
const KEY = /^[a-zA-Z0-9_-]{1,96}$/;
const AUTH = /^[\x21-\x7e]{1,4096}$/;
const MILLIS = 120_000;
const err = () => new Error('Transporte autorizado indisponível');
const validId = (value) => typeof value === 'string' && KEY.test(value);
const usableSecret = (value) => typeof value === 'string' && AUTH.test(value);

// TURN-only credentials are not an entitlement or a public SFU session.
// Relay endpoint allowlists are exactly the URLs provisioned by the operator.
function trimIce(servers, allowed) {
 if (!Array.isArray(servers) || !servers.length || servers.length > 4) throw err();
 return servers.map((entry) => {
  const urls = typeof entry?.urls === 'string' ? [entry.urls] : entry?.urls;
  if (!Array.isArray(urls) || !urls.length || urls.length > 8 ||
      !urls.every((url) => typeof url === 'string' && /^turns?:/i.test(url) && allowed.has(url)) ||
      !usableSecret(entry.username) || !usableSecret(entry.credential) ||
      (entry.credentialType !== undefined && entry.credentialType !== 'password')) throw err();
  return {urls: [...urls], username: entry.username, credential: entry.credential};
 });
}

// resolve() verifies current server session, adult/consent/safety policy, and room membership.
// reserve() must enforce atomic external-usage budget + per-session/room limits before issue().
// issue() is an SDK/server adapter. For SFU it must enforce exact room/participant and
// publish/subscribe role, with revocation on ban/end; this layer cannot attest provider behavior.
export function transportGrants({enabled=false, publicLive=false, iceUrls=[], resolve, reserve, issue, now=Date.now}={}) {
 const allowed = new Set(Array.isArray(iceUrls) ? iceUrls : []);
 return async ({request, roomId, use}={}) => {
  try {
   if (enabled !== true || !validId(roomId) || !['private-ice','public-live'].includes(use) ||
       (use === 'public-live' && publicLive !== true) ||
       (use === 'private-ice' && !allowed.size)) throw err();
   const a = await resolve({request,roomId,use});
   if (!validId(a?.userId) || !validId(a.sessionId) || a.roomId !== roomId || a.use !== use ||
       a.canJoin !== true || a.safe !== true || !['host','viewer','participant'].includes(a.role) ||
       (use === 'private-ice' ? a.role !== 'participant' : a.role === 'participant')) throw err();
   const start=now();
   if (!Number.isSafeInteger(start) || !Number.isSafeInteger(a.expiresAt) ||
       a.expiresAt-start < 60_000) throw err();
   const expiresAt = Math.min(start + MILLIS, a.expiresAt);
   const scope = Object.freeze({roomId,use,userId:a.userId,sessionId:a.sessionId,role:a.role,
     canPublish: use === 'public-live' && a.role === 'host',expiresAt});
   if (await reserve(scope) !== true || now() >= expiresAt) throw err();
   const issued = await issue(scope);
   if (!Number.isSafeInteger(issued?.expiresAt) || issued.expiresAt > expiresAt || issued.expiresAt <= now()) throw err();
   if (use === 'private-ice') return {iceServers:trimIce(issued.iceServers,allowed),expiresAt:issued.expiresAt};
   if (!usableSecret(issued.token)) throw err();
   return {broadcastId:roomId, token:issued.token, expiresAt:issued.expiresAt};
  } catch { throw err(); }
 };
}
