"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retryEmail, sendTestEmail } from "@/utilities/mailActions";
import { callAction } from "@/utilities/callAction";
import { fieldClassName, labelClassName } from "@/components/invoices/LineFields";

type Result = { status: "success"; result: { text: string } } | { status: "error"; error: string };

// Runs a mail action, says how it went, and refreshes the page
function useMailAction() {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const run = (action: () => Promise<Result>) => {
    setMessage(null);
    startTransition(async () => {
      const result = await callAction(action);
      setMessage(
        result.status === "success"
          ? { ok: true, text: result.result.text }
          : { ok: false, text: result.error }
      );
      router.refresh();
    });
  };
  const messageText = message && (
    <p
      className={message.ok ? "text-green-800 text-sm" : "text-red-700 text-sm"}
      role={message.ok ? "status" : "alert"}
    >
      {message.text}
    </p>
  );
  return { run, isPending, messageText };
}

/** Sends a test message from the billing address to any address */
export const TestEmailForm = ({ defaultAddress }: { defaultAddress: string }) => {
  const { run, isPending, messageText } = useMailAction();
  const [address, setAddress] = useState(defaultAddress);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => sendTestEmail(address));
      }}
      className="space-y-2"
    >
      <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
        <div className="flex-1 max-w-md">
          <label htmlFor="test-email-address" className={labelClassName}>
            Testiviestin osoite
          </label>
          <input
            id="test-email-address"
            type="email"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className={fieldClassName}
          />
        </div>
        <button
          type="submit"
          disabled={isPending}
          className="min-h-11 px-4 rounded-lg bg-sblue text-white font-medium hover:bg-sblued disabled:opacity-60"
        >
          {isPending ? "Lähetetään…" : "Lähetä testiviesti"}
        </button>
      </div>
      {messageText}
    </form>
  );
};

export const RetryEmailButton = ({ id, subject }: { id: number; subject: string }) => {
  const { run, isPending, messageText } = useMailAction();
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => run(() => retryEmail(id))}
        disabled={isPending}
        className="min-h-11 px-3 rounded-lg border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 disabled:opacity-50"
        aria-label={`Yritä uudelleen: ${subject}`}
      >
        {isPending ? "Lähetetään…" : "Yritä uudelleen"}
      </button>
      {messageText}
    </div>
  );
};
