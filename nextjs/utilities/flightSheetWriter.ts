import "server-only";

import { DateTime } from "luxon";
import connectionPool from "@/utilities/db";
import { type FlightSheet, getFlightSheet } from "@/utilities/flightSheetSource";
import { flightRowFormats, flightRowFormulaCells } from "@/utilities/flightSheetTemplate";
import {
  checkedCells,
  clearedFlightCells,
  flightCells,
  flightTimes,
  isBilledStatus,
  nameKey,
  PAPER_COLUMNS,
  ParsedFlight,
  ParsedSheet,
  parseFlightSheet,
  parseTimeOfDay,
  planFlightRows,
  ReviewStatus,
  SHEET_ZONE,
  SheetFlightInput,
  type SheetValues,
  typedColumnIndexes,
} from "@/utilities/flightSheetParser";
import { inputHash } from "@/utilities/flightInputHash";
import { takeTurn } from "@/utilities/turns";
import { logger } from "@/utilities/logger";

const log = logger.child({ module: "flight-sheet-writer" });

/**
 * Writes flights into an aircraft's tab of the flight log sheet. Only the
 * input columns are written, into the rows pre-filled with the formulas, so
 * the sheet's running totals keep working; when those run out, the formulas
 * are continued first. A Postgres advisory
 * lock per aircraft keeps two writers from picking the same rows.
 */

export class FlightSheetWriteError extends Error {}

// How long a writer waits for another one on the same aircraft. Each holds
// the lock for a few Sheets requests, which time out after 20 s
// (flightSheetSource.ts), so a hung request doesn't queue everyone for long.
const LOCK_TIMEOUT_MS = 15_000;
const BUSY = "Matkapäiväkirjaan tallennetaan juuri toista lentoa. Yritä hetken päästä uudelleen.";

async function withAircraftLock<T>(
  registration: string,
  work: (tab: { sheetName: string; firstDataRow: number }) => Promise<T>
): Promise<T> {
  // Its turn in this process before a connection: utilities/turns.ts
  const endTurn = await takeTurn(`flight-sheet:${registration}`, LOCK_TIMEOUT_MS);
  if (!endTurn) throw new FlightSheetWriteError(BUSY);
  try {
    return await lockAircraft(registration, work);
  } finally {
    endTurn();
  }
}

async function lockAircraft<T>(
  registration: string,
  work: (tab: { sheetName: string; firstDataRow: number }) => Promise<T>
): Promise<T> {
  const client = await connectionPool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        `flight-sheet:${registration}`,
      ]);
    } catch (error) {
      if ((error as { code?: string }).code === "55P03") {
        throw new FlightSheetWriteError(BUSY);
      }
      throw error;
    }
    const tab = await client.query(
      "SELECT sheet_name, first_data_row FROM aircraft_sheets WHERE registration = $1 AND active",
      [registration]
    );
    if (tab.rowCount === 0) {
      throw new FlightSheetWriteError(`Koneelle ${registration} ei ole matkapäiväkirjaa`);
    }
    const result = await work({
      sheetName: tab.rows[0].sheet_name,
      firstDataRow: tab.rows[0].first_data_row,
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const inputTimes = (input: SheetFlightInput) =>
  flightTimes(input.flightDate, parseTimeOfDay(input.takeoff), parseTimeOfDay(input.landing));

/** Whether a row in the sheet is this input as it was written */
const isWrittenAs = (flight: ParsedFlight, input: SheetFlightInput) => {
  const { takeoffAt, landingAt } = inputTimes(input);
  return (
    flight.flightDate === input.flightDate &&
    nameKey(flight.picName) === nameKey(input.picName) &&
    flight.takeoffAt === takeoffAt &&
    flight.landingAt === landingAt
  );
};

const clock = (iso: string) => DateTime.fromISO(iso).setZone(SHEET_ZONE).toFormat("HH.mm");

/** A flight already in the tab that overlaps an input in time, if any */
function overlapping(parsed: ParsedSheet, inputs: SheetFlightInput[]) {
  for (const input of inputs) {
    const { takeoffAt, landingAt } = inputTimes(input);
    if (!takeoffAt || !landingAt) continue;
    const flight = parsed.flights.find(
      (f) =>
        f.takeoffAt &&
        f.landingAt &&
        Date.parse(f.takeoffAt) < Date.parse(landingAt) &&
        Date.parse(takeoffAt) < Date.parse(f.landingAt)
    );
    if (flight) return flight;
  }
  return null;
}

/**
 * Refuses a write that went over another flight. Sheets has no way to write
 * only if nothing changed, so a row inserted above the formula rows between
 * the read and the write would shift the last flight into the row being
 * written. Every flight that was in the tab before must still be there after,
 * unchanged (its input hash), apart from the rows the write itself changes.
 */
function checkNothingLost(before: ParsedSheet, after: ParsedSheet, changedIds: Set<string> = new Set()) {
  const left = new Map<string, number>();
  for (const flight of after.flights) {
    const hash = inputHash(flight);
    left.set(hash, (left.get(hash) ?? 0) + 1);
  }
  for (const flight of before.flights) {
    if (flight.id && changedIds.has(flight.id)) continue;
    const hash = inputHash(flight);
    const count = left.get(hash) ?? 0;
    if (count === 0) {
      throw new FlightSheetWriteError(
        `Taulukkoa muokattiin samaan aikaan, ja rivin ${flight.row} lento on voinut korvautua. Pyydä laskuttajaa tarkistamaan rivi ennen kuin tallennat uudelleen.`
      );
    }
    left.set(hash, count - 1);
  }
}

/**
 * Appends flights after the last flight row; returns the rows they went to.
 * Flights whose IDs are already in the tab, as written, aren't written again:
 * that is the same save sent twice, after a lost connection.
 */
export async function appendFlightsToSheet(
  registration: string,
  inputs: SheetFlightInput[],
  // Who may read an overlapping flight in the error: anyone for null (the
  // biller), otherwise only a pilot of that flight, by their name in the sheet
  readerName: string | null
): Promise<number[]> {
  return withAircraftLock(registration, async ({ sheetName, firstDataRow }) => {
    const sheet = getFlightSheet();
    const values = await sheet.readTab(sheetName);
    const parsed = parseFlightSheet(values, firstDataRow);
    if (parsed.errors.length > 0) {
      throw new FlightSheetWriteError(parsed.errors.join("; "));
    }
    if (parsed.columns.airborne === undefined) {
      throw new FlightSheetWriteError("Taulukosta puuttuu Ilmassa oloaika -sarake");
    }

    const already = inputs.map((input) => parsed.flights.find((flight) => flight.id === input.id));
    if (already.some(Boolean)) {
      const differs = already.findIndex((flight, i) => !flight || !isWrittenAs(flight, inputs[i]));
      if (differs === -1) return already.map((flight) => flight!.row);
      const row = already.find(Boolean)!.row;
      throw new FlightSheetWriteError(
        `Lento on jo taulukossa rivillä ${row}, mutta eri tiedoin. Tarkista Omat lennot ennen kuin tallennat uudelleen.`
      );
    }

    const overlap = overlapping(parsed, inputs);
    if (overlap) {
      const reader = readerName === null ? null : nameKey(readerName);
      const mayRead =
        reader === null || [overlap.picName, overlap.secondName].some((name) => name && nameKey(name) === reader);
      if (!mayRead) {
        throw new FlightSheetWriteError(
          `Koneella ${registration} on jo lento, joka on ajallisesti päällekkäin tämän kanssa. Tarkista päivä ja ajat. Jos ne ovat oikein, toinen lennon ohjaajista on ehkä jo kirjannut sen: kysy laskuttajalta.`
        );
      }
      throw new FlightSheetWriteError(
        `Koneella ${registration} on jo lento ${DateTime.fromISO(overlap.flightDate).toFormat("d.M.yyyy")} klo ${clock(
          overlap.takeoffAt!
        )}–${clock(overlap.landingAt!)} (${overlap.picName}, taulukon rivi ${overlap.row}), päällekkäin tämän kanssa. Jos se on sama lento, sitä ei tarvitse kirjata uudelleen.`
      );
    }

    const rows = await rowsForNewFlights(sheet, sheetName, values, parsed, inputs.length, firstDataRow);

    await sheet.writeCells(
      sheetName,
      inputs.flatMap((input, i) => flightCells(input, rows[i], parsed.columns)),
      { parse: true }
    );

    // Read back: each flight is where it was written, with its ID, and
    // nothing else was written over
    const after = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    inputs.forEach((input, i) => {
      const written = after.flights.find((flight) => flight.row === rows[i]);
      if (written?.id !== input.id) {
        throw new FlightSheetWriteError("Lennon tallennus taulukkoon epäonnistui");
      }
    });
    checkNothingLost(parsed, after);
    return rows.slice(0, inputs.length);
  });
}

/**
 * The rows `count` new flights go into (planFlightRows). When the formula
 * rows have run out, the formulas are continued first, as the biller would
 * drag them down, so a flight is never refused for that. A tab with no
 * formula row left gets the club's formulas in its first new row, and the
 * rest continue from it.
 */
async function rowsForNewFlights(
  sheet: FlightSheet,
  sheetName: string,
  values: SheetValues,
  parsed: ParsedSheet,
  count: number,
  firstDataRow: number
): Promise<number[]> {
  const airborne = parsed.columns.airborne!;
  let plan = planFlightRows(values, parsed, await sheet.readFormulas(sheetName, airborne), count, firstDataRow);
  if (plan.kind === "extend") {
    let { sourceRow, firstRow } = plan;
    if (sourceRow === null) {
      await writeFormulaRow(sheet, sheetName, parsed, firstRow);
      sourceRow = firstRow;
      firstRow += 1;
    }
    if (firstRow <= plan.lastRow) {
      await sheet.extendFormulas(sheetName, sourceRow, firstRow, plan.lastRow, typedColumnIndexes(parsed));
    }
    plan = planFlightRows(values, parsed, await sheet.readFormulas(sheetName, airborne), count, firstDataRow);
  }
  if (plan.kind === "blocked") {
    throw new FlightSheetWriteError(
      `Taulukon rivillä ${plan.row} on tietoja mutta ei luettavaa päivämäärää, joten uutta lentoa ei kirjoiteta sen päälle. Pyydä laskuttajaa täydentämään tai tyhjentämään rivi.`
    );
  }
  if (plan.kind !== "write") {
    throw new FlightSheetWriteError("Kaavarivien jatkaminen taulukossa ei onnistunut. Yritä hetken päästä uudelleen.");
  }
  return plan.rows;
}

/**
 * The club's formulas into one row of a tab that has none left. Sheets reads
 * a formula sent through its API in the spreadsheet's locale, so the
 * arguments are separated as that locale does (";" in Finland). The row is
 * read back before anything is copied from it: if Sheets still couldn't parse
 * it (#ERROR!), it is written again with the other separator, so a wrong
 * guess never spreads a hundred rows of broken formulas. The row also gets
 * the template's date and time formats, which the rows copied from it take.
 */
async function writeFormulaRow(sheet: FlightSheet, sheetName: string, parsed: ParsedSheet, row: number) {
  await sheet.formatRow(sheetName, row, flightRowFormats(parsed.columns));
  const preferred = await sheet.formulaSeparator();
  for (const separator of [preferred, preferred === ";" ? "," : ";"] as const) {
    const cells = flightRowFormulaCells(parsed.columns, row, separator);
    await sheet.writeCells(sheetName, cells, { parse: true });
    const written = (await sheet.readTab(sheetName))[row - 1] ?? [];
    const broken = cells.some((cell) => String(written[cell.column] ?? "").startsWith("#"));
    if (!broken) return;
  }
  // The flight is still saved: a missing airborne time is the biller's to fix
  log.warn("The sheet could not parse the formula row", { row });
}

/**
 * Clears a flight the website wrote, while it is still the last row and
 * nobody has checked it. A row further up stays: clearing it would leave a
 * gap in the running totals, so the biller fixes those in the sheet.
 */
export async function clearWebFlight(registration: string, id: string): Promise<void> {
  await withAircraftLock(registration, async ({ sheetName, firstDataRow }) => {
    const sheet = getFlightSheet();
    const parsed = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    const flight = parsed.flights.find((f) => f.id === id);
    if (!flight) {
      throw new FlightSheetWriteError("Lentoa ei enää löydy taulukosta");
    }
    if (parsed.flights.some((f) => f.row > flight.row)) {
      throw new FlightSheetWriteError(
        "Taulukossa on jo myöhempiä lentoja, joten tätä ei voi enää kumota. Pyydä laskuttajaa korjaamaan rivi."
      );
    }
    if (flight.source !== "web" || flight.status) {
      throw new FlightSheetWriteError("Lento on jo käsitelty, eikä sitä voi enää kumota");
    }
    await sheet.writeCells(sheetName, clearedFlightCells(flight.row, parsed.columns));

    const after = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    if (after.flights.some((f) => f.id === id)) {
      throw new FlightSheetWriteError("Kumoaminen taulukossa epäonnistui");
    }
    checkNothingLost(parsed, after, new Set([id]));
  });
}

export interface StatusChange {
  id: string;
  oldStatus: string | null;
  // The flight as it now is in the sheet
  inputHash: string;
}

/**
 * Sets Tila on flights the biller has compared with the paper book. Each
 * flight comes with the input hash and the Tila the biller saw: if the row
 * or its Tila has changed in the sheet since then (another biller, or a hand
 * edit), nothing is written and the changed rows are named. Flights in a
 * closed billing period are not touched. Returns every flight given, also
 * those that had the Tila already.
 */
export async function setFlightStatuses(
  registration: string,
  flights: { id: string; inputHash?: string | null; status?: string | null }[],
  status: ReviewStatus
): Promise<StatusChange[]> {
  return withAircraftLock(registration, async ({ sheetName, firstDataRow }) => {
    const sheet = getFlightSheet();
    const parsed = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    if (parsed.errors.length > 0) {
      throw new FlightSheetWriteError(parsed.errors.join("; "));
    }
    const statusColumn = parsed.columns.status;
    if (statusColumn === undefined) {
      throw new FlightSheetWriteError("Taulukosta puuttuu Tila-sarake");
    }

    const byId = new Map(parsed.flights.map((flight) => [flight.id, flight]));
    const missing: string[] = [];
    const changedRows: number[] = [];
    const restatedRows: number[] = [];
    const billedRows: number[] = [];
    const tila = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
    for (const { id, inputHash: seen, status: seenStatus } of flights) {
      const flight = byId.get(id);
      if (!flight) missing.push(id);
      else if (seen && inputHash(flight) !== seen) changedRows.push(flight.row);
      else if (seenStatus !== undefined && tila(flight.status) !== tila(seenStatus)) restatedRows.push(flight.row);
      else if (isBilledStatus(flight.status)) billedRows.push(flight.row);
    }
    if (missing.length > 0) {
      throw new FlightSheetWriteError(
        "Osaa lennoista ei enää löydy taulukosta. Päivitä sivu ja yritä uudelleen."
      );
    }
    if (changedRows.length > 0) {
      throw new FlightSheetWriteError(
        `Rivejä on muutettu taulukossa sen jälkeen, kun sivu avattiin: ${changedRows.join(", ")}. Päivitä sivu ja tarkista ne uudelleen.`
      );
    }
    if (restatedRows.length > 0) {
      throw new FlightSheetWriteError(
        `Rivien ${restatedRows.join(", ")} Tila on muuttunut sen jälkeen, kun sivu avattiin. Päivitä sivu ja tarkista ne uudelleen.`
      );
    }
    if (billedRows.length > 0) {
      throw new FlightSheetWriteError(
        `Rivit ${billedRows.join(", ")} kuuluvat jo laskutukseen, eikä niiden tilaa muuteta täällä.`
      );
    }

    const chosen = flights.map(({ id }) => byId.get(id)!);
    await sheet.writeCells(
      sheetName,
      chosen
        .filter((flight) => (flight.status ?? "") !== status)
        .map((flight) => ({ row: flight.row, column: statusColumn, value: status }))
    );
    return chosen.map((flight) => ({ id: flight.id!, oldStatus: flight.status, inputHash: inputHash(flight) }));
  });
}

export interface PaperPageWrite {
  // New flights, appended like a member's entry
  append: SheetFlightInput[];
  // Flights already in the sheet that the paper book corrects: their typed-in
  // cells are rewritten, keeping the ID and Lähde
  corrections: { id: string; inputHash: string | null; input: SheetFlightInput }[];
  // Flights already in the sheet that match the paper book as they are
  confirms: { id: string; inputHash: string | null }[];
  logPage: string | null;
}

/**
 * Writes one page of the paper book in a single batch: new flights into the
 * formula rows, corrections into their own rows, and Tila Tarkistettu plus the
 * page number on every flight of the page. Like setFlightStatuses it refuses
 * the whole page when a matched row changed since the preview, or is already
 * in billing.
 */
export async function writePaperPage(
  registration: string,
  page: PaperPageWrite
): Promise<{ appendedRows: number[]; matched: StatusChange[] }> {
  return withAircraftLock(registration, async ({ sheetName, firstDataRow }) => {
    const sheet = getFlightSheet();
    const values = await sheet.readTab(sheetName);
    const parsed = parseFlightSheet(values, firstDataRow);
    if (parsed.errors.length > 0) {
      throw new FlightSheetWriteError(parsed.errors.join("; "));
    }
    const { columns } = parsed;
    if (columns.status === undefined || columns.airborne === undefined) {
      throw new FlightSheetWriteError("Taulukosta puuttuu Tila- tai Ilmassa oloaika -sarake");
    }

    const byId = new Map(parsed.flights.map((flight) => [flight.id, flight]));
    const matched = [...page.corrections, ...page.confirms];
    const changedRows: number[] = [];
    const billedRows: number[] = [];
    for (const { id, inputHash: seen } of matched) {
      const flight = byId.get(id);
      if (!flight) {
        throw new FlightSheetWriteError(
          "Osa sivun lennoista on poistunut taulukosta. Tarkista sivu uudelleen."
        );
      }
      if (seen && inputHash(flight) !== seen) changedRows.push(flight.row);
      else if (isBilledStatus(flight.status)) billedRows.push(flight.row);
    }
    if (changedRows.length > 0) {
      throw new FlightSheetWriteError(
        `Rivejä on muutettu taulukossa tarkistuksen jälkeen: ${changedRows.join(", ")}. Tarkista sivu uudelleen.`
      );
    }
    if (billedRows.length > 0) {
      throw new FlightSheetWriteError(
        `Rivit ${billedRows.join(", ")} kuuluvat jo laskutukseen. Korjaa ne laskuttajan kanssa taulukossa.`
      );
    }

    const rows = await rowsForNewFlights(sheet, sheetName, values, parsed, page.append.length, firstDataRow);

    const checked = { status: "Tarkistettu" as const, logPage: page.logPage };
    // A correction rewrites what the paper says. The remark, fuel, oil and
    // hour meter only when the paper has them, so a pilot's reading stays
    // when the book leaves it out; the row keeps its ID and Lähde.
    const correctedColumns = (input: SheetFlightInput) =>
      new Set(
        [
          ...PAPER_COLUMNS,
          ...(input.remarks ? (["remarks"] as const) : []),
          ...(input.fuelLitres !== null ? (["fuel"] as const) : []),
          ...(input.oilQuarts !== null ? (["oil"] as const) : []),
          ...(input.hourMeter !== null ? (["hourMeter"] as const) : []),
        ].map((key) => columns[key])
      );
    const cells = [
      ...page.append.flatMap((input, i) => flightCells({ ...input, ...checked }, rows[i], columns)),
      ...page.corrections.flatMap(({ id, input }) => {
        const row = byId.get(id)!.row;
        const keep = correctedColumns(input);
        return [
          ...flightCells({ ...input, id }, row, columns).filter((cell) => keep.has(cell.column)),
          ...checkedCells(row, columns, page.logPage),
        ];
      }),
      ...page.confirms.flatMap(({ id }) => checkedCells(byId.get(id)!.row, columns, page.logPage)),
    ];
    await sheet.writeCells(sheetName, cells, { parse: true });

    const after = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    page.append.forEach((input, i) => {
      if (after.flights.find((flight) => flight.row === rows[i])?.id !== input.id) {
        throw new FlightSheetWriteError("Sivun tallennus taulukkoon epäonnistui");
      }
    });
    checkNothingLost(parsed, after, new Set(page.corrections.map(({ id }) => id)));

    return {
      appendedRows: rows.slice(0, page.append.length),
      // Each confirmed or corrected flight with the Tila it had
      matched: matched.map(({ id }) => ({
        id,
        oldStatus: byId.get(id)!.status,
        inputHash: inputHash(after.flights.find((flight) => flight.id === id) ?? byId.get(id)!),
      })),
    };
  });
}

export interface BillingCellUpdate {
  id: string;
  // The flight as billed; null skips the check (marking a payment)
  inputHash: string | null;
  // Tarkistettu only to put a tab back when a later tab's write failed
  status: "Laskutettu" | "Ei laskuteta" | "Maksettu" | "Tarkistettu";
  period?: string;
}

/**
 * Writes what billing sets in the sheet: Tila Laskutettu or Ei laskuteta and
 * the period's name when a period closes, Maksettu (or back to Laskutettu)
 * for a payment. The whole write is refused if a flight has gone, changed
 * since it was billed, or isn't in a state this step comes after.
 */
export async function writeBillingCells(
  registration: string,
  updates: BillingCellUpdate[],
  allowedFrom: string[]
): Promise<void> {
  if (updates.length === 0) return;
  await withAircraftLock(registration, async ({ sheetName, firstDataRow }) => {
    const sheet = getFlightSheet();
    const parsed = parseFlightSheet(await sheet.readTab(sheetName), firstDataRow);
    if (parsed.errors.length > 0) {
      throw new FlightSheetWriteError(parsed.errors.join("; "));
    }
    const { status: statusColumn, billingPeriod: periodColumn } = parsed.columns;
    if (statusColumn === undefined || periodColumn === undefined) {
      throw new FlightSheetWriteError("Taulukosta puuttuu Tila- tai Laskutusjakso-sarake");
    }

    const byId = new Map(parsed.flights.map((flight) => [flight.id, flight]));
    const allowed = allowedFrom.map((status) => status.toLowerCase());
    const problems: string[] = [];
    for (const update of updates) {
      const flight = byId.get(update.id);
      if (!flight) {
        problems.push("lento puuttuu taulukosta");
      } else if (update.inputHash && inputHash(flight) !== update.inputHash) {
        problems.push(`rivi ${flight.row} on muuttunut`);
      } else if (!allowed.includes((flight.status ?? "").trim().toLowerCase())) {
        problems.push(`rivin ${flight.row} tila on ${flight.status ?? "Kirjattu"}`);
      }
    }
    if (problems.length > 0) {
      throw new FlightSheetWriteError(
        `Taulukko ei vastaa laskutusta (${[...new Set(problems)].join(", ")}). Synkronoi ja tarkista jakso uudelleen.`
      );
    }

    await sheet.writeCells(
      sheetName,
      updates.flatMap((update) => {
        const row = byId.get(update.id)!.row;
        return [
          { row, column: statusColumn, value: update.status },
          ...(update.period !== undefined ? [{ row, column: periodColumn, value: update.period }] : []),
        ];
      })
    );
  });
}
