import "server-only";

import { getInvoiceSettings, Invoice } from "@/utilities/invoiceData";
import { invoicePdfName, renderInvoicePdf } from "@/utilities/invoicePdf";
import { ISSUER } from "@/utilities/invoices";
import { MAIL_PURPOSES } from "@/utilities/mailConfig";

/** The invoice as a file to download, or a 404. The routes check who may have it. */
export async function invoicePdfResponse(invoice: Invoice | null): Promise<Response> {
  if (!invoice) return new Response("Not found", { status: 404 });
  const settings = await getInvoiceSettings();
  const pdf = await renderInvoicePdf(invoice, {
    issuer: ISSUER,
    contactEmail: MAIL_PURPOSES.billing.replyTo,
    footer: settings.footer,
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoicePdfName(invoice)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
