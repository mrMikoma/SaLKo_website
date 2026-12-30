import { euros } from "@/utilities/billing";
import { formatFullDate } from "@/utilities/flightFormat";
import {
  formatIban,
  formatQuantity,
  formatReference,
  Issuer,
  virtualBarcode,
} from "@/utilities/invoices";

/**
 * The email that sends an invoice, as plain text and HTML, with the invoice
 * itself attached as a PDF (utilities/invoicePdf.ts). The HTML is laid out
 * with tables and inline styles, which Outlook needs too. Every value from
 * the database is escaped in the HTML: names and flight descriptions come
 * from the sheet and from people.
 */

export interface InvoiceForEmail {
  number: number;
  reference: string;
  title: string;
  message: string;
  recipientName: string;
  issueDate: string;
  dueDate: string;
  totalCents: number;
  lines: {
    lineDate: string | null;
    description: string;
    quantity: number;
    unit: string;
    amountCents: number;
  }[];
}

export interface InvoiceEmailContext {
  issuer: Issuer;
  contactEmail: string; // where questions go: the billing address
  footer: string; // the treasurer's note at the end, e.g. about late payment
  url: string | null; // the invoice on the website, for members
}

// The club's logo travels in the message (utilities/mail.ts), so it shows
// without loading remote images
export const LOGO_CID = "salko-logo";

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Line breaks the treasurer typed, kept in HTML
const htmlText = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");

export function renderInvoiceEmail(invoice: InvoiceForEmail, context: InvoiceEmailContext) {
  const { issuer } = context;
  const barcode = virtualBarcode({
    iban: issuer.iban,
    cents: invoice.totalCents,
    reference: invoice.reference,
    dueDate: invoice.dueDate,
  });
  const payment: [string, string][] = [
    ["Saaja", issuer.name],
    ["Tilinumero", `${formatIban(issuer.iban)} (BIC ${issuer.bic})`],
    ["Viitenumero", formatReference(invoice.reference)],
    ["Eräpäivä", formatFullDate(invoice.dueDate)],
    ["Summa", euros(invoice.totalCents)],
    ...(barcode ? [["Virtuaaliviivakoodi", barcode] as [string, string]] : []),
  ];
  const lineText = (line: InvoiceForEmail["lines"][number]) =>
    [
      line.lineDate ? formatFullDate(line.lineDate) : null,
      line.description,
      formatQuantity(line.quantity, line.unit),
      euros(line.amountCents),
    ]
      .filter(Boolean)
      .join("  ");
  const sender = [
    issuer.name,
    `${issuer.address}, ${issuer.postalCode} ${issuer.city}`,
    `Y-tunnus ${issuer.businessId}`,
  ];

  const subject = `Lasku ${invoice.number}: ${invoice.title}`;

  const text = [
    "Hei,",
    "",
    `liitteenä on lasku ${invoice.number} (PDF), päivätty ${formatFullDate(invoice.issueDate)}.`,
    "",
    invoice.title,
    ...(invoice.message ? [invoice.message] : []),
    "",
    ...invoice.lines.map(lineText),
    `Yhteensä ${euros(invoice.totalCents)}`,
    "",
    "Maksutiedot",
    ...payment.map(([label, value]) => `${label}: ${value}`),
    "",
    "Käytä maksaessa viitenumeroa. Virtuaaliviivakoodin voi liittää pankin sovellukseen, jolloin tiedot täyttyvät itse.",
    ...(context.url ? ["", `Lasku kerhon sivuilla: ${context.url}`] : []),
    "",
    `Kysyttävää laskusta? Vastaa tähän viestiin tai kirjoita osoitteeseen ${context.contactEmail}.`,
    "",
    ...sender,
    ...(context.footer ? ["", context.footer] : []),
  ].join("\n");

  const muted = "color:#4b5563";
  const cell = "padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;vertical-align:top";
  const first = "padding:8px 0;border-bottom:1px solid #e5e7eb;vertical-align:top";
  const right = `${cell};text-align:right;white-space:nowrap`;
  const heading = "font-size:16px;line-height:22px;margin:28px 0 6px;color:#162752";
  const dated = invoice.lines.some((line) => line.lineDate);
  const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
  const button = context.url
    ? `<table ${table} style="margin-top:24px"><tr><td style="background:#003580;border-radius:8px">` +
      `<a href="${escapeHtml(context.url)}" style="display:inline-block;padding:12px 20px;color:#ffffff;font-weight:bold;text-decoration:none">Avaa lasku kerhon sivuilla</a>` +
      "</td></tr></table>"
    : "";
  const html = `<table ${table} width="100%" style="background:#f3f4f6"><tr><td align="center" style="padding:24px 12px">
<table ${table} width="100%" style="max-width:600px;background:#ffffff;border:1px solid #e5e7eb;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:#111827;text-align:left">
<tr><td style="background:#162752;padding:16px 24px">
<table ${table} width="100%"><tr>
<td width="55" style="padding-right:14px"><img src="cid:${LOGO_CID}" width="55" height="56" alt="" style="display:block;border:0"></td>
<td style="color:#ffffff;font-size:18px;font-weight:bold">${escapeHtml(issuer.name)}</td>
<td align="right" style="color:#ffffff;font-size:14px;white-space:nowrap">Lasku<br><strong>${invoice.number}</strong></td>
</tr></table>
</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px">Hei,</p>
<p style="margin:0">liitteenä on lasku <strong>${invoice.number}</strong> (PDF), päivätty ${formatFullDate(invoice.issueDate)}.</p>
<table ${table} width="100%" style="margin-top:20px;background:#eef3fb"><tr>
<td style="padding:14px 16px"><span style="font-size:13px;${muted}">Maksettavaa</span><br><strong style="font-size:22px;line-height:30px;white-space:nowrap">${euros(invoice.totalCents)}</strong></td>
<td style="padding:14px 16px"><span style="font-size:13px;${muted}">Eräpäivä</span><br><strong style="font-size:22px;line-height:30px;white-space:nowrap">${formatFullDate(invoice.dueDate)}</strong></td>
</tr></table>
<h2 style="${heading}">Maksutiedot</h2>
<table ${table} style="font-size:14px">
${payment
  .filter(([label]) => label !== "Virtuaaliviivakoodi")
  .map(
    ([label, value]) =>
      `<tr><td style="padding:3px 20px 3px 0;${muted};white-space:nowrap;vertical-align:top">${label}</td>` +
      `<td style="padding:3px 0;font-weight:bold">${escapeHtml(value)}</td></tr>`
  )
  .join("\n")}
</table>
${
  barcode
    ? `<p style="margin:14px 0 4px;font-size:13px;line-height:19px;${muted}">Virtuaaliviivakoodi: liitä se pankin sovellukseen, niin tiedot täyttyvät itse.</p>
<p style="margin:0;padding:10px 12px;background:#f3f4f6;font-family:Consolas,Menlo,monospace;font-size:13px;line-height:19px;word-break:break-all">${barcode}</p>`
    : ""
}
<h2 style="${heading}">${escapeHtml(invoice.title)}</h2>
${invoice.message ? `<p style="margin:0 0 8px">${htmlText(invoice.message)}</p>` : ""}
<table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size:14px;line-height:20px">
<thead><tr style="${muted}">
${dated ? `<th style="${first};text-align:left;font-weight:normal">Päivä</th>` : ""}<th style="${dated ? cell : first};text-align:left;font-weight:normal">Selite</th>
<th style="${right};font-weight:normal">Määrä</th><th style="${right};font-weight:normal">Summa</th>
</tr></thead>
<tbody>
${invoice.lines
  .map(
    (line) =>
      "<tr>" +
      (dated
        ? `<td style="${first};white-space:nowrap">${line.lineDate ? formatFullDate(line.lineDate) : ""}</td>`
        : "") +
      `<td style="${dated ? cell : first}">${escapeHtml(line.description)}</td>` +
      `<td style="${right}">${escapeHtml(formatQuantity(line.quantity, line.unit))}</td>` +
      `<td style="${right}">${euros(line.amountCents)}</td></tr>`
  )
  .join("\n")}
</tbody>
<tfoot><tr><td colspan="${dated ? 3 : 2}" style="padding:10px 0;font-weight:bold">Yhteensä</td><td style="padding:10px 0;text-align:right;white-space:nowrap;font-weight:bold">${euros(invoice.totalCents)}</td></tr></tfoot>
</table>
${button}
<p style="margin:24px 0 0">Kysyttävää laskusta? Vastaa tähän viestiin tai kirjoita osoitteeseen ${escapeHtml(context.contactEmail)}.</p>
${context.footer ? `<p style="margin:16px 0 0;font-size:13px;line-height:19px;${muted}">${htmlText(context.footer)}</p>` : ""}
</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #e5e7eb;font-size:12px;line-height:18px;${muted}">${sender.map(escapeHtml).join(" · ")}</td></tr>
</table>
</td></tr></table>`;

  return { subject, text, html };
}
