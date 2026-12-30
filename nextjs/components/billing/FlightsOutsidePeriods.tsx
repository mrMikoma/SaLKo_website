import { getFlightsOutsidePeriods } from "@/utilities/billingData";
import { formatFullDate } from "@/utilities/flightFormat";

/** Unbilled flights that no billing period covers, so they aren't forgotten */
const FlightsOutsidePeriods = async () => {
  const { count, flights } = await getFlightsOutsidePeriods();
  if (count === 0) return null;
  return (
    <section className="rounded-lg border border-orange-300 bg-orange-50 p-6 text-gray-900">
      <h2 className="text-xl font-semibold text-orange-900">Lentoja jaksojen ulkopuolella ({count})</h2>
      <p className="mt-1 text-sm">
        Näitä lentoja ei ole laskutettu, eikä niiden päivä kuulu mihinkään jaksoon. Tarkista päivä
        taulukosta tai luo puuttuva jakso. Jos lento on laskutettu aiemmin muualla, kirjoita sen Tilaksi
        Laskutettu.
      </p>
      <ul className="mt-2 list-inside list-disc text-sm tabular-nums">
        {flights.map((flight) => (
          <li key={`${flight.registration}-${flight.sheetRow}`}>
            {formatFullDate(flight.flightDate)} · {flight.registration}, rivi {flight.sheetRow}
          </li>
        ))}
        {count > flights.length && <li>ja {count - flights.length} aiempaa</li>}
      </ul>
    </section>
  );
};

export default FlightsOutsidePeriods;
