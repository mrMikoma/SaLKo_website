/** Conditions on sheet_flights f that several queries share */

// Tarkistettu, but edited in the sheet since (checked_hash: flightSync.ts)
export const CHANGED_AFTER_CHECK = `
  (lower(trim(f.status)) = 'tarkistettu' AND f.checked_hash <> f.input_hash)`;

// Not yet compared with the paper book: Kirjattu, Korjattava or a Tila the
// sync doesn't know, or changed after the comparison. A flight in a closed
// period counts as billed whatever its Tila says: someone may have edited it
// in the sheet since (the sync reports that).
export const UNCHECKED = `
  ((f.status IS NULL
    OR lower(trim(f.status)) NOT IN ('tarkistettu', 'laskutettu', 'ei laskuteta', 'maksettu')
    OR ${CHANGED_AFTER_CHECK})
   AND NOT EXISTS (SELECT 1 FROM billing_lines b WHERE b.flight_id = f.id))`;
