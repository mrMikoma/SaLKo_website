import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/utilities/logger";

const log = logger.child({ module: "umami-proxy" });

// The tracker posts to `${data-host-url}/api/send`, and UmamiProvider sets the
// host URL to /api/umami, hence this route's path

// Umami tells visitors apart and finds their country by IP address, so pass on
// the visitor's, not this server's. Cloudflare sets cf-connecting-ip.
const CLIENT_IP_HEADERS = ["cf-connecting-ip", "x-forwarded-for", "x-real-ip"];

// An analytics event is a small JSON object. Anything larger is refused before
// it is read in full, so anonymous requests can't fill the server's memory.
const MAX_BODY_BYTES = 16 * 1024;

async function readCapped(request: NextRequest): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Not counted: the login over the front page (/?paluu=…), as bots trying
// /admin land there and buried the real visits, and the /auth pages. The
// tracker leaves the query out of its address, but the browser's Referer has it.
function isLoginPage(body: string, page: string | null): boolean {
  try {
    if (page && new URL(page).searchParams.has("paluu")) return true;
    const url = JSON.parse(body)?.payload?.url;
    return typeof url === "string" && new URL(url, "http://localhost").pathname.startsWith("/auth/");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const umamiUrl = process.env.UMAMI_INTERNAL_URL || "http://salko-umami:3000";

  try {
    const body = await readCapped(request);
    if (body === null) {
      return new NextResponse(null, { status: 413 });
    }
    if (isLoginPage(body, request.headers.get("referer"))) return NextResponse.json({});

    const response = await fetch(`${umamiUrl}/api/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": request.headers.get("user-agent") || "Next.js Proxy",
        ...Object.fromEntries(
          CLIENT_IP_HEADERS.flatMap((name) => {
            const value = request.headers.get(name);
            return value ? [[name, value]] : [];
          })
        ),
      },
      body,
      signal: AbortSignal.timeout(5000),
    });

    // The details stay in the log, not in the answer to an anonymous caller
    if (!response.ok) {
      log.warn("Umami answered with an error to an event", { status: response.status });
      return new NextResponse(null, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data, {
      status: 200,
      headers: {
        "Cache-Control": "no-cache",
      },
    });
  } catch (error) {
    log.error("Forwarding an Umami event failed", { err: error });
    return new NextResponse(null, { status: 502 });
  }
}
