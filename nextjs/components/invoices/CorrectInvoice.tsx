"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { euros } from "@/utilities/billing";
import { callAction } from "@/utilities/callAction";
import { correctInvoice, CorrectionPreview, previewInvoiceCorrection } from "@/utilities/invoiceActions";
import { fieldClassName, labelClassName, primaryButton, secondaryButton } from "./LineFields";

/** Replaces a sent flight bill with one recalculated from the sheet */
export default function CorrectInvoice({ id }: { id: number }) {
  const router = useRouter();
  const [preview, setPreview] = useState<CorrectionPreview | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const show = () =>
    startTransition(async () => {
      setError(null);
      setPreview(null);
      const result = await callAction(() => previewInvoiceCorrection(id));
      if (result.status === "error") setError(result.error);
      else setPreview(result.result);
    });

  const confirm = (shown: CorrectionPreview) =>
    startTransition(async () => {
      setError(null);
      const result = await callAction(() => correctInvoice(id, reason, shown.newTotalCents));
      if (result.status === "error") {
        setError(result.error);
        return;
      }
      if (result.result.draftId) router.push(`/admin/laskut/${result.result.draftId}`);
      else router.refresh();
    });

  return (
    <div className="space-y-3">
      <button type="button" onClick={show} disabled={isPending} className={secondaryButton}>
        Korjaa lasku
      </button>
      {error && (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            confirm(preview);
          }}
          className="space-y-3 rounded-lg border border-gray-300 p-3"
        >
          <ul className="space-y-2 text-sm">
            {preview.changes.map((change) => (
              <li key={change.flightId}>
                <span className="block">{change.description}</span>
                <span className="font-medium">
                  {euros(change.beforeCents)} → {euros(change.afterCents)}
                </span>
              </li>
            ))}
          </ul>
          <p className="font-semibold">
            Laskun summa {euros(preview.oldTotalCents)} → {euros(preview.newTotalCents)}
          </p>
          {preview.warnings.map((warning) => (
            <p key={warning} className="text-sm text-amber-800">
              {warning}
            </p>
          ))}
          <p className="text-sm text-gray-600">
            Tämä lasku mitätöidään
            {preview.newTotalCents > 0
              ? " ja tilalle tehdään uusi luonnos, jonka lähetät itse."
              : ". Maksettavaa ei jää, joten uutta laskua ei tehdä."}
          </p>
          <div>
            <label htmlFor="correct-reason" className={labelClassName}>
              Korjauksen syy (näkyy mitätöidyssä laskussa)
            </label>
            <input
              id="correct-reason"
              required
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={fieldClassName}
            />
          </div>
          <button type="submit" disabled={isPending} className={primaryButton}>
            {isPending ? "Korjataan…" : "Vahvista korjaus"}
          </button>
        </form>
      )}
    </div>
  );
}
