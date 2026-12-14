import type { IncomingMessage, ServerResponse } from "node:http";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";

/** HTTP-hulpjes: JSON (gecomprimeerd) versturen, een body lezen, en bepalen wie er vraagt. */

/** Fout met een HTTP-status die de bezoeker mag zien. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
/** Kleiner dan dit levert comprimeren niets op. */
const MIN_COMPRESS_BYTES = 1024;
// Brotli 4: voor "alle voertuigen" ~7× kleiner in ~10 ms; hoger kost meer tijd dan het scheelt.
const BROTLI_QUALITY = 4;

export async function sendJson(res: ServerResponse, status: number, body: unknown, cacheSeconds = 0, headers: Record<string, string> = {}) {
  let data: Buffer = Buffer.from(JSON.stringify(body));
  const accept = String(res.req.headers["accept-encoding"] ?? "");
  let encoding: string | undefined;
  if (data.length >= MIN_COMPRESS_BYTES) {
    if (/\bbr\b/.test(accept)) {
      data = await brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
      encoding = "br";
    } else if (/\bgzip\b/.test(accept)) {
      data = await gzipAsync(data);
      encoding = "gzip";
    }
  }
  if (res.destroyed) return; // bezoeker is al weg
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length,
    ...(encoding ? { "Content-Encoding": encoding } : {}),
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    // Routes veranderen maar één keer per dag; live posities nooit cachen.
    "Cache-Control": cacheSeconds ? `public, max-age=${cacheSeconds}` : "no-store",
    ...headers,
  });
  res.end(data);
}

/** JSON-body van een POST lezen (standaard max 64 KB). */
export async function readJson(req: IncomingMessage, maxBytes = 64 * 1024): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, "Te veel gegevens");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Ongeldige JSON");
  }
}

/**
 * IP-adres van de bezoeker, voor de limieten. Achter een proxy (Next.js, later de hosting) staat dat in
 * X-Forwarded-For. Die header kan een bezoeker ook zelf meesturen; elke proxy plakt het echte adres er
 * achteraan. Daarom tellen we van achteren, zoveel plekken als er eigen proxy's zijn (PROXY_HOPS).
 * Standaard 0 = header negeren: Next.js geeft hem ongecontroleerd door. Dan delen alle bezoekers van deze
 * computer één limiet, prima zolang de app alleen thuis draait. Bij online zetten PROXY_HOPS instellen.
 */
export function clientIp(req: IncomingMessage, hops = Number(process.env.PROXY_HOPS) || 0): string {
  const direct = req.socket.remoteAddress ?? "onbekend";
  const chain = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = (hops && chain.at(-Math.min(hops, chain.length))) || direct;
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  // IPv6: een aansluiting heeft een heel /64-blok, dus daarop tellen.
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}
