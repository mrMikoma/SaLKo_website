import { describe, expect, test } from "bun:test";
import { invoicePdfName, renderInvoicePdf } from "@/utilities/invoicePdf";
import { ISSUER, referenceNumber } from "@/utilities/invoices";

const line = { lineDate: "2026-10-03", description: "OH-CON HAR EFSA–EFSA", quantity: 20, unit: "min", unitCents: 310, amountCents: 6200 };
const invoice = {
  number: 20260013,
  reference: referenceNumber(20260013),
  status: "open" as const,
  recipientName: "Matti Meikäläinen",
  recipientEmail: "matti@example.fi",
  recipientAddress: "Testitie 1\n57310 Savonlinna",
  title: "Lentolasku 2026-10",
  message: "",
  issueDate: "2026-11-02",
  dueDate: "2026-11-16",
  totalCents: 6200,
  cancelReason: null,
  lines: [line],
};
const context = { issuer: ISSUER, contactEmail: "laskutus@example.fi", footer: "Viivästyskorko korkolain mukaan." };
const pages = (pdf: Buffer) => Number(pdf.toString("latin1").match(/\/Count (\d+)/)?.[1]);

describe("the invoice PDF", () => {
  test("is one page for a short invoice, and more for a long one", async () => {
    const short = await renderInvoicePdf(invoice, context);
    expect(short.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pages(short)).toBe(1);
    const long = await renderInvoicePdf({ ...invoice, lines: Array(60).fill(line) }, context);
    expect(pages(long)).toBe(3);
  });

  test("is made for a draft without a number, and for a cancelled invoice", async () => {
    const draft = { ...invoice, status: "draft" as const, number: null, reference: null, issueDate: null, dueDate: null };
    expect(pages(await renderInvoicePdf(draft, context))).toBe(1);
    expect(invoicePdfName(draft)).toBe("lasku-luonnos.pdf");
    expect(pages(await renderInvoicePdf({ ...invoice, status: "cancelled", cancelReason: "Virhe" }, context))).toBe(1);
    expect(invoicePdfName(invoice)).toBe("lasku-20260013.pdf");
  });
});
