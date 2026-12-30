import "server-only";

import { google } from "googleapis";
import connectionPool from "@/utilities/db";
import { logger } from "@/utilities/logger";
import { buildMime, Mailbox, MimeMessage } from "@/utilities/mime";
import { getInvoice, getInvoiceSettings } from "@/utilities/invoiceData";
import { invoicePdfName, readInvoiceAsset, renderInvoicePdf } from "@/utilities/invoicePdf";
import { LOGO_CID } from "@/utilities/invoiceEmail";
import { ISSUER } from "@/utilities/invoices";
import {
  describeMailError,
  MAIL_PURPOSES,
  mailAccount,
  mailMode,
  MailConfigError,
  MailPurpose,
  MessageContent,
  redirectAddress,
  redirected,
} from "@/utilities/mailConfig";

const log = logger.child({ module: "mail" });

/**
 * Sending email from the club's one Google Workspace mail account
 * (docs/MAIL_SETUP.md). A message is first stored in email_outbox, usually
 * in the same transaction as whatever it is about, and then delivered.
 * Delivery claims the row first, so a double click or two treasurers at once
 * can't send it twice. Callers check permissions; this module doesn't.
 */

type Queryable = { query: NonNullable<typeof connectionPool>["query"] };
type OAuth2Client = InstanceType<typeof google.auth.OAuth2>;

export interface OutgoingEmail {
  purpose: MailPurpose; // sets the sender's name and where replies go
  kind: string; // "test", "invoice", ...
  to: Mailbox;
  subject: string;
  text: string;
  html?: string | null;
  createdBy?: string | null;
  invoiceId?: number | null; // the invoice it sends
  bulletinId?: number | null; // the bulletin it sends
  // In the dev environment, where to send it instead of MAIL_REDIRECT_TO;
  // ignored when mail goes to its recipients
  redirectTo?: string | null;
}

/** Stores a message to send, with the current MAIL_MODE; deliverEmails sends it */
export async function queueEmail(db: Queryable, email: OutgoingEmail): Promise<number> {
  const purpose = MAIL_PURPOSES[email.purpose];
  const mode = mailMode();
  const response = await db.query(
    `INSERT INTO email_outbox (from_name, reply_to, kind, to_address, to_name, subject, body_text, body_html, created_by, invoice_id, bulletin_id, queued_mode, redirect_to)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [
      purpose.name,
      purpose.replyTo,
      email.kind,
      email.to.address,
      email.to.name ?? null,
      email.subject,
      email.text,
      email.html ?? null,
      email.createdBy ?? null,
      email.invoiceId ?? null,
      email.bulletinId ?? null,
      mode,
      mode === "redirect" ? email.redirectTo || null : null,
    ]
  );
  return response.rows[0].id;
}

// The OAuth client for the account's token; it keeps its access token between sends
let cached: { key: string; client: OAuth2Client } | null = null;

function accountClient(): { address: string; client: OAuth2Client } {
  const account = mailAccount();
  if (!account.address || !account.refreshToken || !account.clientId || !account.clientSecret) {
    throw new MailConfigError("Kerhon sähköpostitiliä ei ole määritetty (docs/MAIL_SETUP.md).");
  }
  const key = `${account.clientId}:${account.refreshToken}`;
  if (cached?.key !== key) {
    const client = new google.auth.OAuth2(account.clientId, account.clientSecret);
    client.setCredentials({ refresh_token: account.refreshToken });
    cached = { key, client };
  }
  return { address: account.address, client: cached.client };
}

/** Sends raw MIME as the account; returns Gmail's message id */
async function sendWithGmail(client: OAuth2Client, mime: string): Promise<string | null> {
  const gmail = google.gmail({ version: "v1", auth: client });
  const response = await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw: Buffer.from(mime).toString("base64url") },
  });
  return response.data.id ?? null;
}

/**
 * An invoice's email carries the invoice as a PDF, and the logo its HTML
 * shows. Made when sending: a sent invoice doesn't change, so a retry gets the
 * same one.
 */
async function invoiceFiles(invoiceId: number): Promise<Pick<MimeMessage, "attachments" | "images">> {
  const [invoice, settings, logo] = await Promise.all([
    getInvoice(invoiceId),
    getInvoiceSettings(),
    readInvoiceAsset("logo-email.png"),
  ]);
  if (!invoice) throw new Error("Laskua ei löytynyt");
  const pdf = await renderInvoicePdf(invoice, {
    issuer: ISSUER,
    contactEmail: MAIL_PURPOSES.billing.replyTo,
    footer: settings.footer,
  });
  return {
    attachments: [{ filename: invoicePdfName(invoice), contentType: "application/pdf", content: pdf }],
    images: [{ cid: LOGO_CID, filename: "logo.png", contentType: "image/png", content: logo }],
  };
}

export type DeliveryStatus = "sent" | "held" | "failed" | "skipped";

export interface Delivery {
  id: number;
  status: DeliveryStatus;
  error?: string;
}

/**
 * Sends one stored message, unless it is already sent or being sent (a send
 * that has hung for ten minutes may be tried again), it was stored in
 * another MAIL_MODE, or it sends an invoice that has been cancelled since.
 * With MAIL_MODE off the message is only marked held.
 */
async function deliverOne(id: number): Promise<Delivery> {
  const mode = mailMode();
  const claimed = await connectionPool.query(
    `UPDATE email_outbox
     SET status = 'sending', attempts = attempts + 1, attempted_at = NOW(), last_error = NULL
     WHERE id = $1 AND queued_mode = $2
       AND (status IN ('queued', 'failed')
            OR (status = 'sending' AND attempted_at < NOW() - INTERVAL '10 minutes'))
       AND NOT EXISTS (
         SELECT 1 FROM invoices i WHERE i.id = email_outbox.invoice_id AND i.status = 'cancelled'
       )
     RETURNING kind, invoice_id, from_name, reply_to, to_address, to_name, subject, body_text, body_html, redirect_to`,
    [id, mode]
  );
  const row = claimed.rows[0];
  if (!row) return { id, status: "skipped" };

  if (mode === "off") {
    await connectionPool.query("UPDATE email_outbox SET status = 'held' WHERE id = $1", [id]);
    log.info("Email held: sending is off", { emailId: id });
    return { id, status: "held" };
  }

  try {
    const account = accountClient();
    let message: MessageContent = {
      to: { address: row.to_address, name: row.to_name },
      subject: row.subject,
      text: row.body_text,
      html: row.body_html,
    };
    if (mode === "redirect") {
      message = redirected(message, row.redirect_to ?? redirectAddress()!);
    }
    const files = row.kind === "invoice" && row.invoice_id ? await invoiceFiles(row.invoice_id) : {};
    const providerId = await sendWithGmail(
      account.client,
      buildMime({
        from: { address: account.address, name: row.from_name },
        replyTo: row.reply_to ? { address: row.reply_to } : undefined,
        ...message,
        ...files,
      })
    );
    await connectionPool.query(
      // queued_mode is empty when the recipient was removed while it was sent
      `UPDATE email_outbox SET status = 'sent', sent_at = NOW(), provider_id = $3,
         delivered_to = CASE WHEN queued_mode IS NOT NULL THEN $2 END
       WHERE id = $1`,
      [id, message.to.address, providerId]
    );
    log.info("Email sent", { emailId: id, mode });
    return { id, status: "sent" };
  } catch (error) {
    const text = describeMailError(error, mailAccount().address);
    // The logger keeps only the error's type, message and status: a Google
    // error object also carries the request
    log.error("Sending an email failed", { err: error, emailId: id });
    await connectionPool.query(
      "UPDATE email_outbox SET status = 'failed', last_error = $2 WHERE id = $1",
      [id, text]
    );
    return { id, status: "failed", error: text };
  }
}

/** Sends stored messages one at a time, in the order given */
export async function deliverEmails(ids: number[]): Promise<Delivery[]> {
  const results: Delivery[] = [];
  for (const id of ids) {
    results.push(await deliverOne(id));
  }
  return results;
}
