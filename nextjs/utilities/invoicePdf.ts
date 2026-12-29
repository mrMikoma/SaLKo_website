import { readFile } from "fs/promises";
import path from "path";
import PDFDocument from "pdfkit";
import { bankBarcodeBars } from "@/utilities/bankBarcode";
import { euros } from "@/utilities/billing";
import { formatFullDate } from "@/utilities/flightFormat";
import { formatIban, formatQuantity, formatReference, Issuer, virtualBarcode } from "@/utilities/invoices";
import type { Invoice } from "@/utilities/invoiceData";

/**
 * An invoice as an A4 PDF: attached to the email that sends it, and
 * downloaded from the invoice's page. It says what InvoiceDocument.tsx shows,
 * so change them together.
 */

export type InvoiceForPdf = Pick<
  Invoice,
  | "number"
  | "reference"
  | "status"
  | "recipientName"
  | "recipientEmail"
  | "recipientAddress"
  | "title"
  | "message"
  | "issueDate"
  | "dueDate"
  | "totalCents"
  | "cancelReason"
> & { lines: Pick<Invoice["lines"][number], "lineDate" | "description" | "quantity" | "unit" | "unitCents" | "amountCents">[] };

export interface InvoicePdfContext {
  issuer: Issuer;
  contactEmail: string;
  footer: string;
}

export const invoicePdfName = (invoice: Pick<Invoice, "number">) =>
  invoice.number ? `lasku-${invoice.number}.pdf` : "lasku-luonnos.pdf";

const MM = 72 / 25.4;
const MARGIN = 18 * MM;
const PAGE = { width: 210 * MM, height: 297 * MM };
const RIGHT = PAGE.width - MARGIN;
const WIDTH = RIGHT - MARGIN;
// Room at the bottom for the page number
const BOTTOM = PAGE.height - MARGIN - 6 * MM;

const INK = "#111827";
const MUTED = "#4b5563";
const RULE = "#d1d5db";
const BLUE = "#003580"; // sblue

// Not in public/: next.config.js puts these in the server's build
export const readInvoiceAsset = (name: string) => readFile(path.join(process.cwd(), "assets/invoice", name));
let assets: Promise<[Buffer, Buffer, Buffer]> | null = null;
const loadAssets = () => {
  assets ??= Promise.all([
    readInvoiceAsset("Finlandica_400Regular.ttf"),
    readInvoiceAsset("Finlandica_700Bold.ttf"),
    readInvoiceAsset("logo.png"),
  ]);
  // A failed read may be tried again
  assets.catch(() => (assets = null));
  return assets;
};

export async function renderInvoicePdf(invoice: InvoiceForPdf, context: InvoicePdfContext): Promise<Buffer> {
  const { issuer } = context;
  const [regular, bold, logo] = await loadAssets();
  const issued = invoice.status !== "draft";
  const date = (value: string | null) => (value ? formatFullDate(value) : "–");
  const reference = invoice.reference ? formatReference(invoice.reference) : "–";

  const doc = new PDFDocument({
    size: "A4",
    margin: 0, // placed by hand; page breaks too
    bufferPages: true,
    font: null, // no built-in Helvetica: it has no Š or Ž
    lang: "fi-FI",
    info: {
      Title: invoice.number ? `Lasku ${invoice.number}` : "Laskuluonnos",
      Author: issuer.name,
      Subject: invoice.title,
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("regular", regular);
  doc.registerFont("bold", bold);

  let y = MARGIN;
  const font = (size: number, weight: "regular" | "bold" = "regular", color = INK) =>
    doc.font(weight).fontSize(size).fillColor(color);
  // Writes a paragraph in the current font and moves below it
  const write = (text: string, x: number, width: number, gap = 0) => {
    doc.text(text, x, y, { width, lineGap: 1.5 });
    y = doc.y + gap;
  };
  const rule = (color = RULE) => {
    doc.moveTo(MARGIN, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(color).stroke();
  };
  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };
  // Starts a new page unless this much still fits
  const need = (height: number) => {
    if (y + height <= BOTTOM) return false;
    newPage();
    return true;
  };
  // A paragraph that may be longer than what is left of the page
  const flow = (text: string) => {
    for (const row of text.split(/\r?\n/)) {
      need(doc.heightOfString(row || " ", { width: WIDTH, lineGap: 1.5 }));
      write(row || " ", MARGIN, WIDTH);
    }
  };
  // Label and value pairs; returns the height used
  const pairs = (rows: [string, string][], x: number, top: number, labelWidth: number, valueWidth: number, right = false) => {
    rows.forEach(([label, value], i) => {
      const rowY = top + i * 14;
      font(9.5, "regular", MUTED).text(label, x, rowY, { width: labelWidth, lineBreak: false });
      font(9.5, "bold").text(value, x + labelWidth, rowY, {
        width: valueWidth,
        align: right ? "right" : "left",
        lineBreak: false,
      });
    });
    return rows.length * 14;
  };

  if (!issued || invoice.status === "cancelled") {
    font(11, "bold", "#b91c1c");
    write(
      issued
        ? `Lasku on mitätöity, eikä sitä tarvitse maksaa.${invoice.cancelReason ? ` ${invoice.cancelReason}` : ""}`
        : "Luonnos: laskua ei ole vielä lähetetty.",
      MARGIN,
      WIDTH,
      10
    );
  }

  // The club on the left, what identifies the invoice on the right
  const top = y;
  doc.image(logo, MARGIN, top, { height: 58 });
  const nameX = MARGIN + 68;
  font(13, "bold");
  write(issuer.name, nameX, 200, 2);
  font(9.5, "regular", MUTED);
  write(
    `${issuer.address}\n${issuer.postalCode} ${issuer.city}\nY-tunnus ${issuer.businessId}\n${context.contactEmail}`,
    nameX,
    210
  );
  const metaWidth = 180;
  font(20, "bold", BLUE).text("LASKU", RIGHT - metaWidth, top - 3, { width: metaWidth, align: "right" });
  const metaHeight = pairs(
    [
      ["Laskun numero", invoice.number ? String(invoice.number) : "–"],
      ["Päiväys", date(invoice.issueDate)],
      ["Eräpäivä", date(invoice.dueDate)],
      ["Viitenumero", reference],
    ],
    RIGHT - metaWidth,
    top + 26,
    80,
    metaWidth - 80,
    true
  );
  y = Math.max(y, top + 26 + metaHeight) + 12;
  rule();
  y += 18;

  font(11, "bold");
  write(invoice.recipientName, MARGIN, WIDTH * 0.6);
  font(10);
  if (invoice.recipientAddress) write(invoice.recipientAddress, MARGIN, WIDTH * 0.6);
  if (invoice.recipientEmail) write(invoice.recipientEmail, MARGIN, WIDTH * 0.6);
  y += 20;

  font(14, "bold");
  write(invoice.title, MARGIN, WIDTH, 3);
  if (invoice.message) {
    font(10, "regular", MUTED);
    flow(invoice.message);
  }
  y += 12;

  // The lines; the header repeats on every page
  const dated = invoice.lines.some((line) => line.lineDate);
  const dateWidth = dated ? 62 : 0;
  const [quantityWidth, unitWidth, amountWidth] = [58, 66, 74];
  const descriptionWidth = WIDTH - dateWidth - quantityWidth - unitWidth - amountWidth;
  const row = (cells: string[], rowY: number) => {
    let x = MARGIN;
    [dateWidth, descriptionWidth, quantityWidth, unitWidth, amountWidth].forEach((width, i) => {
      const align = i > 1 ? "right" : "left";
      const pad = i === 1 ? 8 : 0;
      if (width && cells[i]) doc.text(cells[i], x, rowY, { width: width - pad, align, lineGap: 1 });
      x += width;
    });
  };
  const tableHeader = () => {
    font(9, "regular", MUTED);
    row(["Päivä", "Selite", "Määrä", "À-hinta", "Summa"], y);
    y += 15;
    rule();
    y += 5;
  };
  need(50);
  tableHeader();
  for (const line of invoice.lines) {
    font(9.5);
    const height = doc.heightOfString(line.description, { width: descriptionWidth - 8, lineGap: 1 });
    if (need(height + 8)) tableHeader();
    font(9.5);
    row(
      [
        line.lineDate ? formatFullDate(line.lineDate) : "",
        line.description,
        formatQuantity(line.quantity, line.unit),
        line.unitCents === null ? "" : euros(line.unitCents),
        euros(line.amountCents),
      ],
      y
    );
    y += height + 4;
    rule("#e5e7eb");
    y += 5;
  }
  need(24);
  y += 3;
  font(12, "bold").text("Yhteensä", MARGIN, y, { width: WIDTH / 2 });
  doc.text(euros(invoice.totalCents), MARGIN + WIDTH / 2, y, { width: WIDTH / 2, align: "right" });
  y += 32;

  if (issued && invoice.status !== "cancelled" && invoice.reference) {
    const barcode = virtualBarcode({
      iban: issuer.iban,
      cents: invoice.totalCents,
      reference: invoice.reference,
      dueDate: invoice.dueDate,
    });
    const bars = barcode ? bankBarcodeBars(barcode) : null;
    const boxHeight = 118 + (barcode ? 34 : 0) + (bars ? 21 * MM : 0);
    need(boxHeight);
    const boxTop = y;
    doc.roundedRect(MARGIN, boxTop, WIDTH, boxHeight, 6).lineWidth(0.8).strokeColor(RULE).stroke();
    const x = MARGIN + 14;
    font(12, "bold").text("Maksutiedot", x, boxTop + 12);
    y = boxTop + 32;
    pairs(
      [
        ["Saaja", issuer.name],
        ["Tilinumero", formatIban(issuer.iban)],
        ["BIC", issuer.bic],
      ],
      x,
      y,
      74,
      180
    );
    pairs(
      [
        ["Viitenumero", reference],
        ["Eräpäivä", date(invoice.dueDate)],
        ["Summa", euros(invoice.totalCents)],
      ],
      MARGIN + WIDTH / 2 + 14,
      y,
      74,
      WIDTH / 2 - 100
    );
    y += 3 * 14 + 10;
    font(9, "regular", MUTED).text("Käytä maksaessa viitenumeroa.", x, y);
    y += 20;
    if (barcode) {
      font(9, "regular", MUTED).text("Virtuaaliviivakoodi (liitä pankin sovellukseen)", x, y);
      font(9.5).text(barcode, x, y + 13, { width: WIDTH - 28, lineBreak: false });
      y += 28;
    }
    if (bars) {
      // 105 × 12 mm, centred, nothing right above or below it (BankBarcode.tsx)
      const unit = (105 * MM) / bars.modules;
      const left = (PAGE.width - 105 * MM) / 2;
      y += 6 * MM;
      for (const bar of bars.bars) {
        doc.rect(left + bar.x * unit, y, bar.width * unit, 12 * MM);
      }
      doc.fill("#000000");
    }
    y = boxTop + boxHeight + 16;
  }

  if (context.footer) {
    font(9, "regular", MUTED);
    flow(context.footer);
  }

  const { count } = doc.bufferedPageRange();
  if (count > 1) {
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      font(8.5, "regular", MUTED).text(
        `${invoice.number ? `Lasku ${invoice.number} · ` : ""}Sivu ${i + 1}/${count}`,
        MARGIN,
        PAGE.height - MARGIN,
        { width: WIDTH, align: "right", lineBreak: false }
      );
    }
  }
  doc.end();
  return done;
}
