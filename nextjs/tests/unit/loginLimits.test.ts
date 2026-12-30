import { describe, expect, test } from "bun:test";
import { countLoginAttempt, loginBlockedFor } from "@/utilities/loginLimits";

let n = 0;
const someone = () => ({ email: `testi-${++n}@example.com`, ip: `198.51.100.${n}` });

describe("limits on failed logins", () => {
  test("attempts sent at once are counted before their passwords are checked", () => {
    const { email, ip } = someone();
    for (let i = 0; i < 10; i++) {
      expect(loginBlockedFor(email, ip)).toBe(0);
      countLoginAttempt(email, ip);
    }
    expect(loginBlockedFor(email, ip)).toBeGreaterThan(0);
  });

  test("failures from elsewhere don't lock the member out", () => {
    const { email, ip } = someone();
    for (let i = 0; i < 10; i++) countLoginAttempt(email, "192.0.2.1");
    expect(loginBlockedFor(email, "192.0.2.1")).toBeGreaterThan(0);
    expect(loginBlockedFor(email, ip)).toBe(0);
  });

  test("but a hundred of them, from many addresses, do for a while", () => {
    const { email, ip } = someone();
    for (let i = 0; i < 100; i++) countLoginAttempt(email, `203.0.113.${i}`);
    expect(loginBlockedFor(email, ip)).toBeGreaterThan(0);
  });

  test("a right password isn't counted, and forgets the failures before it", () => {
    const { email, ip } = someone();
    for (let i = 0; i < 9; i++) countLoginAttempt(email, ip);
    countLoginAttempt(email, ip).succeeded();
    for (let i = 0; i < 9; i++) countLoginAttempt(email, ip);
    expect(loginBlockedFor(email, ip)).toBe(0);
    countLoginAttempt(email, ip).undo();
    expect(loginBlockedFor(email, ip)).toBe(0);
  });
});
