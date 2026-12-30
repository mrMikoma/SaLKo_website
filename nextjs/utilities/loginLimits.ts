import { CredentialsSignin } from "next-auth";
import { ipKey, RateLimiter } from "@/utilities/rateLimit";

/**
 * Limits on failed password logins (auth.ts). Per email address from one IP
 * address: 10 failures in 15 minutes, then 15 minutes' wait. Per IP address:
 * 20 failures in a minute, then 10 minutes' wait. Per email address from
 * anywhere: 100 failures in an hour, then 15 minutes' wait; much higher than
 * the first, as otherwise anyone who knows a member's address could keep them
 * out. Unknown addresses count the same way, so the limit doesn't tell which
 * addresses have accounts. Google logins aren't limited: Google checks the
 * password.
 */
const failedLoginsByEmailAndIp = new RateLimiter("login-email-ip", 10, 15 * 60_000, 15 * 60_000);
const failedLoginsByIp = new RateLimiter("login-ip", 20, 60_000, 10 * 60_000);
const failedLoginsByEmail = new RateLimiter("login-email", 100, 60 * 60_000, 15 * 60_000);

/**
 * Wrong current passwords when a logged-in member changes the password
 * (userManagement.ts), per account: the same budget as logins, so a borrowed
 * session can't guess the password faster than the login form allows.
 */
export const failedPasswordChecks = new RateLimiter("password-check", 10, 15 * 60_000, 15 * 60_000);

const emailKey = (email: string) => email.trim().toLowerCase();
const pairKey = (email: string, ip: string) => `${emailKey(email)} ${ipKey(ip)}`;

/** Milliseconds until this email or IP may try again; 0 when neither is blocked */
export const loginBlockedFor = (email: string, ip: string) =>
  Math.max(
    failedLoginsByEmailAndIp.blockedFor(pairKey(email, ip)),
    failedLoginsByIp.blockedFor(ipKey(ip)),
    failedLoginsByEmail.blockedFor(emailKey(email))
  );

/**
 * Counts a login attempt as failed before the password is checked, in the
 * same step as loginBlockedFor, so that attempts sent at once can't all slip
 * under the limit. `undo` takes it back when the attempt didn't fail on the
 * password; `succeeded` also forgets the earlier failures from this address.
 */
export function countLoginAttempt(email: string, ip: string): { undo: () => void; succeeded: () => void } {
  const undos = [
    failedLoginsByEmailAndIp.hit(pairKey(email, ip)),
    failedLoginsByIp.hit(ipKey(ip)),
    failedLoginsByEmail.hit(emailKey(email)),
  ];
  const undo = () => undos.forEach((take) => take());
  return {
    undo,
    succeeded: () => {
      undo();
      failedLoginsByEmailAndIp.reset(pairKey(email, ip));
    },
  };
}

export const TOO_MANY_ATTEMPTS = "too_many_attempts";

/** Thrown from authorize while blocked; the login form tells how long to wait */
export class TooManyLoginAttempts extends CredentialsSignin {
  code = TOO_MANY_ATTEMPTS;
}

export const LOGIN_UNAVAILABLE = "unavailable";

/**
 * Thrown from authorize when the database fails: the login form then says
 * the service is down instead of that the password was wrong
 */
export class LoginUnavailable extends CredentialsSignin {
  code = LOGIN_UNAVAILABLE;
}
