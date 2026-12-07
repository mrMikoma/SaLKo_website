import { describe, expect, test } from "bun:test";
import { BillingContext, BillingFlight, BillLine, billPeriod, correctPayerBill } from "../../utilities/billing";

const ctx: BillingContext = {
  purposes: new Map([["HAR", { code: "HAR", name: "Harrastus", payer: "pic", isTraining: false }]]),
  rates: [
    { registration: "OH-CON", validFrom: "2000-01-01", centsPerHourWithFee: 6000, centsPerHourWithoutFee: 12000, minimumLocalMinutes: 30 },
  ],
  aliases: new Map([["matti", "m"], ["maija", "n"]]),
  userNames: new Map([["m", "Matti"], ["n", "Maija"]]),
  feeSeasons: new Set(),
  freeHour: { enabled: false, aircraft: [], paidMinutes: 600, freeMinutes: 60 },
};

const flight = (over: Partial<BillingFlight> = {}): BillingFlight => ({
  id: "f1",
  registration: "OH-CON",
  sheetRow: 5,
  flightDate: "2026-06-01",
  picName: "Matti",
  secondName: null,
  departure: "EFSA",
  arrival: "EFSA",
  takeoff: "10:00",
  landing: "10:40",
  airborneMinutes: 40,
  landings: 1,
  purposeCode: "HAR",
  status: "Tarkistettu",
  inputHash: "old",
  ...over,
});

const billedFor = (f: BillingFlight): BillLine[] =>
  billPeriod({ flights: [f], earlierEligible: new Map(), changed: [] }, ctx).payers[0].lines;

const correct = (billed: BillLine[], now: BillingFlight | null) =>
  correctPayerBill("user:m", billed, new Map([["f1", now]]), ctx);

describe("period charges", () => {
  const charge = { id: 1, payerKey: "user:m", payerName: "Matti", userId: "m", date: null, description: "Hallipaikka", amountCents: 5000 };

  test("go on the same bill as the payer's flights", () => {
    const bill = billPeriod({ flights: [flight()], earlierEligible: new Map(), changed: [], charges: [charge] }, ctx);
    expect(bill.payers).toHaveLength(1);
    expect(bill.payers[0].totalCents).toBe(13000);
    expect(bill.payers[0].flights).toBe(1);
  });

  test("alone make a bill", () => {
    const bill = billPeriod({ flights: [], earlierEligible: new Map(), changed: [], charges: [charge] }, ctx);
    expect(bill.totalCents).toBe(5000);
  });
});

describe("correctPayerBill", () => {
  test("a changed time is priced again", () => {
    const result = correct(billedFor(flight()), flight({ airborneMinutes: 50, inputHash: "new" }));
    expect(result.lines.map((l) => [l.kind, l.minutes, l.amountCents, l.inputHash])).toEqual([["flight", 50, 10000, "new"]]);
    expect(result.changes[0]).toMatchObject({ beforeCents: 8000, afterCents: 10000 });
  });

  test("a local flight corrected under the minimum gets it", () => {
    const result = correct(billedFor(flight()), flight({ airborneMinutes: 20 }));
    expect(result.lines.map((l) => [l.kind, l.minutes])).toEqual([["flight", 20], ["minimum", 10]]);
  });

  test("a short flight billed without a minimum (a series) stays without", () => {
    const billed = billedFor(flight({ airborneMinutes: 20 })).filter((l) => l.kind === "flight");
    expect(correct(billed, flight({ airborneMinutes: 25 })).lines.map((l) => l.kind)).toEqual(["flight"]);
  });

  test("a removed flight costs nothing and is no longer flagged", () => {
    const result = correct(billedFor(flight()), null);
    expect(result.lines).toMatchObject([{ kind: "flight", minutes: 0, amountCents: 0, inputHash: null }]);
  });

  test("a new payer: nothing here, and the old hash so they are billed later", () => {
    const result = correct(billedFor(flight()), flight({ picName: "Maija", inputHash: "new" }));
    expect(result.lines).toMatchObject([{ minutes: 0, amountCents: 0, inputHash: "old" }]);
    expect(result.warnings[0]).toContain("Maija");
  });

  test("a flight that can't be priced blocks", () => {
    const result = correct(billedFor(flight()), flight({ airborneMinutes: null }));
    expect(result.blockers).toHaveLength(1);
    expect(result.lines).toEqual([]);
  });
});
