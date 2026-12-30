import { createHmac } from "crypto";
import type { PoolClient } from "pg";
import connectionPool from "@/utilities/db";
import { WORKSPACE_DOMAIN } from "@/utilities/googleWorkspace";

/**
 * A Google login with an address the site doesn't know creates a member
 * account. So when an account is anonymised, deleted or given another email,
 * its old address and Google ID go on a list that refuses this (auth.ts):
 * otherwise a removed member with a working Workspace account would be back
 * at the next login. Only keyed hashes are stored, so the list doesn't keep
 * the details that were erased. The key is NEXTAUTH_SECRET: changing it
 * empties the list in practice.
 *
 * An admin lets the person back in by creating an account for the address.
 */

type Queryable = { query: PoolClient["query"] };

const hash = (kind: "email" | "google", value: string) =>
  createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "")
    .update(`blocked-login:${kind}:${value}`)
    .digest("hex");

/** The keys of an account; an address outside the Workspace can't log in with Google */
export function blockedLoginKeys(email: string | null, googleId: string | null): string[] {
  const address = email?.trim().toLowerCase() ?? "";
  return [
    ...(address.endsWith(`@${WORKSPACE_DOMAIN}`) ? [hash("email", address)] : []),
    ...(googleId ? [hash("google", googleId)] : []),
  ];
}

export async function blockLogins(db: Queryable, email: string | null, googleId: string | null): Promise<void> {
  await db.query(
    "INSERT INTO blocked_logins (key_hash) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING",
    [blockedLoginKeys(email, googleId)]
  );
}

/** An admin gave an account this address: a later login may use it again */
export async function unblockEmail(db: Queryable, email: string): Promise<void> {
  await db.query("DELETE FROM blocked_logins WHERE key_hash = ANY($1::text[])", [blockedLoginKeys(email, null)]);
}

export async function isLoginBlocked(email: string, googleId: string | null): Promise<boolean> {
  const found = await connectionPool.query("SELECT 1 FROM blocked_logins WHERE key_hash = ANY($1::text[]) LIMIT 1", [
    blockedLoginKeys(email, googleId),
  ]);
  return found.rows.length > 0;
}
