"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { euros } from "@/utilities/billing";
import type { Charge } from "@/utilities/billingData";
import type { InvoiceRecipient } from "@/utilities/invoiceData";
import { formatQuantity, InvoicePreset } from "@/utilities/invoices";
import { addPeriodCharges, LineForm, removePeriodCharge } from "@/utilities/invoiceActions";
import { callAction } from "@/utilities/callAction";
import LineFields, { fieldClassName, labelClassName } from "@/components/invoices/LineFields";

/** Charges other than flights in an open period, billed on the same invoice */
export default function PeriodCharges({
  periodId,
  charges,
  recipients,
  presets,
}: {
  periodId: number;
  charges: Charge[];
  recipients: InvoiceRecipient[];
  presets: InvoicePreset[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [otherName, setOtherName] = useState("");
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const search = filter.trim().toLowerCase();
  const shown = recipients.filter(
    (r) => !search || r.name.toLowerCase().includes(search) || r.email.toLowerCase().includes(search)
  );

  const add = (line: LineForm) =>
    new Promise<boolean>((resolve) => {
      setMessage(null);
      startTransition(async () => {
        const result = await callAction(() => addPeriodCharges({ periodId, userIds: [...selected], otherName, line }));
        if (result.status === "error") {
          setMessage({ ok: false, text: result.error });
          return resolve(false);
        }
        setMessage({ ok: true, text: `Veloitus lisätty ${result.result.added} maksajalle` });
        setSelected(new Set());
        setOtherName("");
        router.refresh();
        resolve(true);
      });
    });

  const remove = (id: number) =>
    startTransition(async () => {
      setMessage(null);
      const result = await callAction(() => removePeriodCharge(id));
      if (result.status === "error") setMessage({ ok: false, text: result.error });
      else router.refresh();
    });

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  return (
    <section className="bg-white rounded-lg shadow p-6 space-y-4">
      <h2 className="text-xl font-semibold">Muut veloitukset ({charges.length})</h2>
      <p className="text-sm text-gray-600">
        Hallivuokrat, konevuokrat, maksut ja muut. Ne tulevat samalle laskulle maksajan lentojen kanssa.
      </p>
      {charges.length > 0 && (
        <ul className="divide-y divide-gray-100 text-sm">
          {charges.map((charge) => (
            <li key={charge.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                <span className="font-medium">{charge.payerName}</span> · {charge.description} ·{" "}
                {formatQuantity(charge.quantity, charge.unit)}
              </span>
              <span className="flex items-center gap-4 tabular-nums">
                {euros(charge.amountCents)}
                <button
                  type="button"
                  onClick={() => remove(charge.id)}
                  disabled={isPending}
                  className="text-red-700 hover:underline"
                  aria-label={`Poista veloitus: ${charge.payerName}, ${charge.description}`}
                >
                  Poista
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-sblue">Lisää veloitus</summary>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="charge-filter" className={labelClassName}>
              Maksajat ({selected.size} valittu)
            </label>
            <input
              id="charge-filter"
              type="search"
              placeholder="Hae jäsentä"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className={fieldClassName}
            />
            <ul className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-gray-200 px-3">
              {shown.map((r) => (
                <li key={r.id}>
                  <label className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={selected.has(r.id)} onChange={(e) => toggle(r.id, e.target.checked)} />
                    {r.name} <span className="text-gray-600">{r.email}</span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <label htmlFor="charge-other" className={labelClassName}>
              Muu maksaja, ei jäsen (nimi)
            </label>
            <input
              id="charge-other"
              maxLength={120}
              value={otherName}
              onChange={(e) => setOtherName(e.target.value)}
              className={fieldClassName}
            />
          </div>
          <LineFields presets={presets} idPrefix="charge" onAdd={add} disabled={isPending} />
        </div>
      </details>
      {message && (
        <p className={message.ok ? "text-green-800" : "text-red-700"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </section>
  );
}
