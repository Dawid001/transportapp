import type { PushSubscription } from "web-push";
import type { WatchLeg } from "./journeyWatch.js";

/** Controle van gegevens die van buiten komen (browser) en die we bewaren of gebruiken om iets te versturen. */

export const str = (v: unknown, max = 200) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

// De pushdiensten van Chrome/Android, Firefox, Edge/Windows en Safari/iPhone. Zonder deze lijst zou iemand
// onze server naar elk willekeurig adres verzoeken kunnen laten sturen.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

export function cleanSubscription(v: unknown): PushSubscription | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof s?.endpoint === "string" && s.endpoint.length <= 1000 ? s.endpoint : undefined;
  const p256dh = str(s?.keys?.p256dh);
  const auth = str(s?.keys?.auth);
  if (!endpoint || !p256dh || !auth || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.port || !PUSH_HOSTS.some((h) => h.test(url.hostname))) return null;
  return { endpoint, keys: { p256dh, auth } };
}

const MAX_LEGS = 12;
const MAX_AHEAD_S = 60 * 24 * 3600;

/** Reisdelen om te volgen: alleen bekende velden, en alleen een reis die nog niet voorbij is. */
export function cleanWatchLegs(v: unknown, now = Date.now() / 1000): WatchLeg[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_LEGS) return null;
  const legs: WatchLeg[] = [];
  for (const l of v as Record<string, unknown>[]) {
    const departure = num(l?.departure);
    const arrival = num(l?.arrival);
    const toName = str(l?.toName);
    if (departure === undefined || arrival === undefined || !toName || arrival < departure || departure > now + MAX_AHEAD_S) return null;
    if (l.type === "walk") {
      legs.push({ type: "walk", departure, arrival, toName });
      continue;
    }
    const tripId = str(l.tripId, 80);
    const fromName = str(l.fromName);
    const fromSequence = num(l.fromSequence);
    const toSequence = num(l.toSequence);
    if (l.type !== "transit" || !tripId || !fromName || fromSequence === undefined || toSequence === undefined) return null;
    legs.push({
      type: "transit",
      tripId,
      mode: str(l.mode, 20) ?? "other",
      line: str(l.line, 20),
      headsign: str(l.headsign),
      fromName,
      toName,
      fromStopId: str(l.fromStopId, 60),
      toStopId: str(l.toStopId, 60),
      fromPlatform: str(l.fromPlatform, 10),
      fromSequence,
      toSequence,
      departure,
      arrival,
    });
  }
  // Onderweg kun je ook nog gaan volgen; alleen de laatste aankomst moet nog komen.
  if (legs[legs.length - 1].arrival < now) return null;
  return legs;
}
