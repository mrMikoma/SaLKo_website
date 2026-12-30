/**
 * Work that must run one at a time waits here for its turn, before it takes a
 * database connection. The Postgres advisory locks alone would do, but each
 * waiter would hold one of the pool's ten connections, and a few saves at once
 * would stall every page. The site runs as one process, and the locks still
 * cover a second one.
 */

// One map per process, whichever bundle imports this module
const STORE_KEY = Symbol.for("salko.turns");
const globalTurns = globalThis as unknown as Record<symbol, Map<string, Promise<void>> | undefined>;
const lastInLine: Map<string, Promise<void>> = (globalTurns[STORE_KEY] ??= new Map());

/** Whether someone has the key's turn or waits for it */
export const isTaken = (key: string) => lastInLine.has(key);

/**
 * Waits for the key's turn; returns the function that ends it, or null when
 * the turn didn't come in time
 */
export async function takeTurn(key: string, waitMs: number): Promise<(() => void) | null> {
  const before = lastInLine.get(key) ?? Promise.resolve();
  let end!: () => void;
  const mine = new Promise<void>((resolve) => (end = resolve));
  const last = before.then(() => mine);
  lastInLine.set(key, last);
  void last.then(() => {
    if (lastInLine.get(key) === last) lastInLine.delete(key);
  });

  let timer: ReturnType<typeof setTimeout>;
  const inTime = await Promise.race([
    before.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), waitMs);
    }),
  ]);
  clearTimeout(timer!);
  if (!inTime) {
    end();
    return null;
  }
  return end;
}
