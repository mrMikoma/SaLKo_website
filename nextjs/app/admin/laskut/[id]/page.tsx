export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { hasPermission } from "@/utilities/roles";
import { isBillingEnabled } from "@/utilities/features";
import { getInvoice, getInvoiceSettings, InvoiceDelivery } from "@/utilities/invoiceData";
import { invoicePresets } from "@/utilities/invoices";
import { getPriceList } from "@/utilities/priceList";
import { defaultTestAddress, MAIL_PURPOSES, mailMode } from "@/utilities/mailConfig";
import { formatDateTime } from "@/utilities/flightFormat";
import InvoiceDocument, { InvoiceStatusBadge } from "@/components/invoices/InvoiceDocument";
import {
  DraftEditor,
  DraftLines,
  DraftSend,
  OpenInvoiceActions,
  PaidInvoiceActions,
} from "@/components/invoices/InvoiceActions";
import CorrectInvoice from "@/components/invoices/CorrectInvoice";
import PrintButton from "@/components/billing/PrintButton";

export const metadata = {
  title: "Lasku | Ylläpito",
};

const DELIVERY: Record<InvoiceDelivery["status"], { label: string; tone: string }> = {
  queued: { label: "Jonossa", tone: "text-gray-700" },
  sending: { label: "Lähtemässä", tone: "text-gray-700" },
  sent: { label: "Lähetetty", tone: "text-green-800" },
  failed: { label: "Epäonnistui", tone: "text-red-700" },
  held: { label: "Ei lähetetty (sähköposti ei käytössä)", tone: "text-amber-800" },
};

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function InvoicePage({ params }: PageProps) {
  if (!isBillingEnabled()) {
    notFound();
  }
  const session = await auth();
  if (!session?.user?.id || !hasPermission(session.user.roles, "MANAGE_BILLING")) {
    redirect("/");
  }
  const id = Number((await params).id);
  const invoice = Number.isInteger(id) ? await getInvoice(id) : null;
  if (!invoice) notFound();
  const [settings, prices] = await Promise.all([getInvoiceSettings(), getPriceList()]);
  const card = "bg-white rounded-lg shadow p-6 space-y-4";

  return (
    <div className="space-y-6 text-gray-900">
      <div className="print:hidden">
        <Link href={`/admin/laskut?nakyma=${invoice.status === "draft" ? "luonnokset" : "kaikki"}`} className="text-sm text-sblue hover:underline">
          ← Laskut
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold">
            {invoice.number ? `Lasku ${invoice.number}` : `Luonnos: ${invoice.recipientName}`}
          </h1>
          <InvoiceStatusBadge status={invoice.status} overdue={invoice.overdue} />
        </div>
        <p className="text-gray-600 mt-1">
          Luotu {formatDateTime(invoice.createdAt)}
          {invoice.createdByName && `, ${invoice.createdByName}`}
          {invoice.sentAt && ` · lähetetty ${formatDateTime(invoice.sentAt)}${invoice.sentByName ? `, ${invoice.sentByName}` : ""}`}
          {invoice.paidAt && ` · maksettu ${formatDateTime(invoice.paidAt)}${invoice.paidByName ? `, ${invoice.paidByName}` : ""}`}
          {invoice.periodId && (
            <>
              {" · "}
              <Link href={`/admin/laskutus/${invoice.periodId}`} className="text-sblue hover:underline">
                jakso {invoice.periodName}
              </Link>
            </>
          )}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] items-start">
        <InvoiceDocument invoice={invoice} contactEmail={MAIL_PURPOSES.billing.replyTo} footer={settings.footer} />

        <div className="space-y-6 print:hidden">
          {invoice.status === "draft" && (
            <>
              <section className={card}>
                <h2 className="text-xl font-semibold">Lähetys</h2>
                <DraftSend invoice={invoice} mailOn={mailMode() !== "off"} testAddress={defaultTestAddress()} />
              </section>
              <section className={card}>
                <h2 className="text-xl font-semibold">Vastaanottaja ja tekstit</h2>
                <DraftEditor invoice={invoice} />
              </section>
              <section className={card}>
                <h2 className="text-xl font-semibold">Lisää rivejä</h2>
                {invoice.periodId && (
                  <p className="text-sm text-gray-600">Jakson lentorivit pysyvät sellaisina kuin ne laskutettiin.</p>
                )}
                {prices.unavailable && (
                  <p role="status" className="rounded-lg border border-orange-300 bg-orange-50 p-3 text-orange-900">
                    Hinnaston valmiit rivit eivät juuri nyt lataudu. Rivit voi kirjoittaa käsin.
                  </p>
                )}
                <DraftLines invoice={invoice} presets={invoicePresets(prices.items)} />
              </section>
            </>
          )}
          {invoice.status === "open" && (
            <section className={card}>
              <h2 className="text-xl font-semibold">Avoin lasku</h2>
              <OpenInvoiceActions invoice={invoice} testAddress={defaultTestAddress()} />
              {invoice.periodId && <CorrectInvoice id={invoice.id} />}
            </section>
          )}
          {invoice.status === "paid" && (
            <section className={card}>
              <h2 className="text-xl font-semibold">Maksettu</h2>
              <PaidInvoiceActions invoice={invoice} />
            </section>
          )}
          <section className={`${card} flex flex-wrap gap-3 space-y-0`}>
            <a
              href={`/admin/laskut/${invoice.id}/pdf`}
              className="min-h-11 inline-flex items-center px-5 rounded-lg bg-white border border-gray-300 text-gray-800 font-medium hover:bg-gray-50"
            >
              Lataa PDF
            </a>
            {invoice.status !== "draft" && <PrintButton label="Tulosta" />}
          </section>
          {invoice.deliveries.length > 0 && (
            <section className={card}>
              <h2 className="text-xl font-semibold">Sähköpostit</h2>
              <ul className="space-y-3 text-sm">
                {invoice.deliveries.map((delivery) => (
                  <li key={delivery.id}>
                    <p>
                      <span className={`font-medium ${DELIVERY[delivery.status].tone}`}>
                        {DELIVERY[delivery.status].label}
                      </span>{" "}
                      · {formatDateTime(delivery.sentAt ?? delivery.createdAt)}
                    </p>
                    <p className="text-gray-700 break-words">
                      {delivery.toAddress}
                      {delivery.deliveredTo && delivery.deliveredTo !== delivery.toAddress && (
                        <> (ohjattu: {delivery.deliveredTo})</>
                      )}
                    </p>
                    {delivery.lastError && (
                      <p className="text-red-700" role="alert">
                        {delivery.lastError}{" "}
                        <Link href="/admin/laskutus/viestit" className="underline">
                          Sähköpostit
                        </Link>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
