// Who is online, by account: each signed-in sailor's connections, so friends can be
// told when someone comes online and friends' chat can reach them in any sea.

/** @type {Map<string, Set<{ ws: any, name: string, sea: string }>>} */
const byKey = new Map();

export function addOnline(key, conn) {
  let set = byKey.get(key);
  if (!set) byKey.set(key, (set = new Set()));
  set.add(conn);
}

export function removeOnline(key, conn) {
  const set = byKey.get(key);
  if (!set) return;
  set.delete(conn);
  if (!set.size) byKey.delete(key);
}

export function isOnline(key) { return byKey.has(key); }

/** Which sea a signed-in sailor is in (the first connection's), or null. */
export function seaOf(key) {
  const set = byKey.get(key);
  if (!set) return null;
  for (const c of set) return c.sea;
  return null;
}

/** Send a message to every connection of these accounts. */
export function notify(keys, msg) {
  const data = JSON.stringify(msg);
  for (const k of keys) for (const c of byKey.get(k) ?? []) if (c.ws.readyState === 1) c.ws.send(data);
}
