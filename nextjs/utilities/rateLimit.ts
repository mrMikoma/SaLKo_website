/**
 * Counts events per key, such as failed logins per email address, and blocks
 * the key for a while once there are too many within a time window. The
 * counts live in this server process's memory: the site runs as one process,
 * and a restart forgetting them is acceptable.
 */

interface Entry {
  times: number[]; // when the events happened, oldest first
  blockedUntil: number;
}

// One store per process, whichever bundle imports this module: the login form's
// server action and NextAuth's route may load their own copies of it
const STORE_KEY = Symbol.for("salko.rateLimits");
type Stores = Map<string, Map<string, Entry>>;
const globalStores = globalThis as unknown as Record<symbol, Stores | undefined>;
const stores: Stores = (globalStores[STORE_KEY] ??= new Map());

// The most keys a limiter keeps. Past it, quiet keys are forgotten first;
// if everything is recent (someone trying thousands of addresses), the
// least recently hit keys go, blocked ones last, down to 90 % so that the
// next prune is many hits away.
export const MAX_KEYS = 10_000;

export class RateLimiter {
  private readonly entries: Map<string, Entry>;

  /**
   * @param name    separates this limiter's counts from the others'
   * @param limit   events allowed within the window
   * @param windowMs the window, in milliseconds
   * @param blockMs how long the key is then blocked
   */
  constructor(
    name: string,
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly blockMs: number
  ) {
    if (!stores.has(name)) stores.set(name, new Map());
    this.entries = stores.get(name)!;
  }

  /** Milliseconds until the key may try again; 0 when it isn't blocked */
  blockedFor(key: string, now = Date.now()): number {
    const entry = this.entries.get(key);
    return entry && entry.blockedUntil > now ? entry.blockedUntil - now : 0;
  }

  /**
   * Records an event; the one that reaches the limit blocks the key. Returns
   * a function that takes this event back, and the block if it caused one.
   */
  hit(key: string, now = Date.now()): () => void {
    if (this.entries.size >= MAX_KEYS) this.prune(now);
    const entry = this.entries.get(key) ?? { times: [], blockedUntil: 0 };
    entry.times = entry.times.filter((time) => time > now - this.windowMs);
    entry.times.push(now);
    const before = entry.times.slice(0, -1);
    const blocks = entry.times.length >= this.limit;
    if (blocks) {
      entry.blockedUntil = now + this.blockMs;
      entry.times = [];
    }
    // Last in the map's order: the most recently hit
    this.entries.delete(key);
    this.entries.set(key, entry);

    let undone = false;
    return () => {
      if (undone || this.entries.get(key) !== entry) return;
      undone = true;
      if (blocks) {
        if (entry.blockedUntil !== now + this.blockMs) return;
        entry.blockedUntil = 0;
        entry.times = [...before, ...entry.times];
      } else {
        const index = entry.times.indexOf(now);
        if (index !== -1) entry.times.splice(index, 1);
      }
    };
  }

  /** Forgets the key, e.g. after a successful login */
  reset(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number) {
    for (const [key, entry] of this.entries) {
      const lastEvent = entry.times.at(-1) ?? 0;
      if (entry.blockedUntil <= now && lastEvent <= now - this.windowMs) this.entries.delete(key);
    }
    const target = Math.floor(MAX_KEYS * 0.9);
    for (const blocked of [false, true]) {
      for (const [key, entry] of this.entries) {
        if (this.entries.size <= target) return;
        if (entry.blockedUntil > now === blocked) this.entries.delete(key);
      }
    }
  }

  /** How many keys it holds, for tests */
  get size(): number {
    return this.entries.size;
  }
}

/**
 * The visitor's address: Cloudflare's header first, as the site is behind
 * Cloudflare, then the proxies' X-Forwarded-For. The server's firewall lets
 * only Cloudflare reach the web ports (infra/terraform/modules/hetzner), so a
 * visitor can't set the header by skipping Cloudflare. Requests over the
 * private network can, so per-IP limits still only add to per-account ones.
 */
export function clientIp(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * The address to count by: an IPv6 address as its /64 network, which one
 * connection usually gets whole, so that changing the end of the address
 * doesn't start a new count
 */
export function ipKey(ip: string): string {
  const address = ip.toLowerCase().split("%")[0];
  if (!address.includes(":") || address.includes(".")) return address;
  const [head, tail] = address.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** "15 minuutin" / "1 minuutin": how long to wait, in Finnish, rounded up */
export const waitText = (ms: number) => `${Math.max(1, Math.ceil(ms / 60_000))} minuutin`;
