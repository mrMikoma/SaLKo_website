import { randomBytes } from "crypto";

/**
 * Builds an email as raw MIME text for the Gmail API (utilities/mail.ts):
 * a plain-text body and an optional HTML one, in UTF-8, with the images the
 * HTML shows (cid:) and files attached. Header values lose
 * their line breaks, so a name or subject can't add headers of its own.
 */

export interface Mailbox {
  address: string;
  name?: string | null;
}

export interface MimeFile {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface MimeMessage {
  from: Mailbox;
  to: Mailbox;
  replyTo?: Mailbox;
  subject: string;
  text: string;
  html?: string | null;
  // Images in the HTML, as <img src="cid:…">
  images?: (MimeFile & { cid: string })[];
  attachments?: MimeFile[];
  date?: Date;
}

const CRLF = "\r\n";

const oneLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

// Printable ASCII that needs no encoding in a header
const isPlainAscii = (value: string) => /^[\x20-\x7e]*$/.test(value);

/** Splits text into pieces of at most `maxBytes` UTF-8 bytes, whole characters only */
function utf8Chunks(text: string, maxBytes: number): string[] {
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > maxBytes && current) {
      chunks.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * A header value as RFC 2047 encoded words when it isn't plain ASCII. Each
 * word stays under 76 characters: 45 bytes become 60 base64 characters.
 */
export function encodeHeaderText(value: string): string {
  const text = oneLine(value);
  if (isPlainAscii(text)) return text;
  return utf8Chunks(text, 45)
    .map((chunk) => `=?UTF-8?B?${Buffer.from(chunk).toString("base64")}?=`)
    .join(`${CRLF} `);
}

/** `Name <address>`, with the name quoted or encoded as needed */
export function formatMailbox({ address, name }: Mailbox): string {
  const cleanAddress = oneLine(address).replace(/[<>",\s]/g, "");
  const cleanName = name ? oneLine(name) : "";
  if (!cleanName) return cleanAddress;
  const displayName = isPlainAscii(cleanName)
    ? `"${cleanName.replace(/(["\\])/g, "\\$1")}"`
    : encodeHeaderText(cleanName);
  return `${displayName} <${cleanAddress}>`;
}

/** Base64 in lines of 76 characters */
function base64Body(content: string | Buffer): string {
  const bytes = typeof content === "string" ? Buffer.from(content.replace(/\r?\n/g, CRLF)) : content;
  const encoded = bytes.toString("base64");
  return encoded.match(/.{1,76}/g)?.join(CRLF) ?? "";
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (value: number) => String(value).padStart(2, "0");

/** RFC 5322 date in UTC: "Fri, 23 Oct 2026 08:05:00 +0000" */
export function formatMailDate(date: Date): string {
  return (
    `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ` +
    `${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:` +
    `${pad(date.getUTCSeconds())} +0000`
  );
}

export function buildMime(
  message: MimeMessage,
  boundary = `salko-${randomBytes(12).toString("hex")}`
): string {
  const headers = [
    `From: ${formatMailbox(message.from)}`,
    `To: ${formatMailbox(message.to)}`,
    ...(message.replyTo ? [`Reply-To: ${formatMailbox(message.replyTo)}`] : []),
    `Subject: ${encodeHeaderText(message.subject)}`,
    `Date: ${formatMailDate(message.date ?? new Date())}`,
    "MIME-Version: 1.0",
  ];
  const part = (type: string, body: string) =>
    [
      `Content-Type: ${type}; charset=UTF-8`,
      "Content-Transfer-Encoding: base64",
      "",
      base64Body(body),
    ].join(CRLF);

  const file = ({ filename, contentType, content }: MimeFile, disposition: string[]) => {
    // Our own names: letters, digits, dots and hyphens need no encoding
    const name = filename.replace(/[^\w.-]/g, "_");
    return [
      `Content-Type: ${oneLine(contentType)}; name="${name}"`,
      "Content-Transfer-Encoding: base64",
      ...disposition.map((line) => line.replace("%", `filename="${name}"`)),
      "",
      base64Body(content),
    ].join(CRLF);
  };
  // Parts nested in one another need boundaries of their own
  const multipart = (kind: string, parts: string[], suffix = "") => {
    const mark = `${boundary}${suffix}`;
    return [
      `Content-Type: multipart/${kind}; boundary="${mark}"`,
      "",
      ...parts.flatMap((body) => [`--${mark}`, body]),
      `--${mark}--`,
    ].join(CRLF);
  };

  let body = part("text/plain", message.text);
  if (message.html) {
    const html = part("text/html", message.html);
    const images = message.images ?? [];
    body = multipart("alternative", [
      body,
      images.length === 0
        ? html
        : multipart(
            "related",
            [
              html,
              ...images.map((image) =>
                file(image, [`Content-ID: <${image.cid.replace(/[^\w.@-]/g, "")}>`, "Content-Disposition: inline; %"])
              ),
            ],
            "-r"
          ),
    ]);
  }
  if (message.attachments?.length) {
    body = multipart(
      "mixed",
      [body, ...message.attachments.map((item) => file(item, ["Content-Disposition: attachment; %"]))],
      "-m"
    );
  }
  return [...headers, body].join(CRLF) + CRLF;
}
