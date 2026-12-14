import { DatabaseSync } from "node:sqlite";
import type { Mode } from "../src/gtfs/lookup.js";
import { createPlanner } from "../src/planner.js";
import { serviceDayStart } from "../src/time.js";
import type { DayTrip, Pattern, Profile, Timetable } from "../src/timetable.js";

/**
 * Klein verzonnen netwerk om de planner mee te testen: je geeft haltes (in meters t.o.v. een nulpunt) en
 * lijnen met hun vertrektijden, en krijgt een echte planner terug.
 */

export const DATE = "20260114"; // een gewone woensdag in de winter (UTC+1)
const ORIGIN = { lat: 52.1, lng: 4.5 };
const M_LAT = 111_320;
const M_LNG = 111_320 * Math.cos((52 * Math.PI) / 180);

/** "08:15" op de testdag → unix-seconden (na 24:00 mag ook: "25:10"). */
export function at(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return serviceDayStart(DATE) + h * 3600 + m * 60;
}
export const clock = (unix: number) => new Date(unix * 1000).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });

export type StopDef = { x: number; y: number; accessible?: boolean };
export type LineDef = {
  mode?: Mode;
  /** Haltes in volgorde, met minuten na vertrek. */
  stops: [string, number][];
  departures: string[];
};

export function network(stops: Record<string, StopDef>, lines: Record<string, LineDef>, opts: { canceled?: string[] } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE stops (stop_id TEXT, stop_name TEXT, stop_lat REAL, stop_lon REAL, platform_code TEXT, location_type INTEGER, wheelchair_boarding INTEGER)");
  const insert = db.prepare("INSERT INTO stops VALUES (?, ?, ?, ?, NULL, 0, ?)");
  const coords = (s: StopDef) => ({ lat: ORIGIN.lat + s.y / M_LAT, lng: ORIGIN.lng + s.x / M_LNG });
  for (const [id, s] of Object.entries(stops)) insert.run(id, id, coords(s).lat, coords(s).lng, s.accessible === false ? 0 : 1);

  const patterns = new Map<number, Pattern>();
  const profiles = new Map<number, Profile>();
  const patternsByStop = new Map<string, { patternId: number; index: number }[]>();
  const trips = new Map<number, DayTrip[]>();
  const info = new Map<string, { line: string; mode: Mode }>();
  Object.entries(lines).forEach(([line, def], i) => {
    const id = i + 1;
    const mode = def.mode ?? "bus";
    patterns.set(id, { id, stopIds: def.stops.map((s) => s[0]), sequences: def.stops.map((_, n) => n + 1), mode });
    const offsets = Int32Array.from(def.stops, (s) => s[1] * 60);
    profiles.set(id, { arr: offsets, dep: offsets });
    def.stops.forEach(([stopId], index) => patternsByStop.set(stopId, [...(patternsByStop.get(stopId) ?? []), { patternId: id, index }]));
    trips.set(
      id,
      def.departures.map((d) => {
        const tripId = `${line}@${d}`;
        info.set(tripId, { line, mode });
        return { tripId, patternId: id, start: at(d) - serviceDayStart(DATE), profileId: id };
      }),
    );
  });
  const timetable = { patterns, profiles, patternsByStop, day: (date: string) => (date === DATE ? trips : new Map()) } as unknown as Timetable;

  const planner = createPlanner({
    db,
    timetable,
    lookup: (tripId) => {
      const t = info.get(tripId);
      return t ? ({ tripId, line: t.line, mode: t.mode } as never) : null;
    },
    realtime: (tripId) => (opts.canceled?.includes(tripId) ? { canceled: true, at: () => undefined } : undefined),
    lineLabel: (t) => t?.line,
    tripShape: () => null,
  });
  return {
    planner,
    stop: (id: string) => ({ name: id, ...coords(stops[id]), stopIds: [id] }),
    point: (x: number, y: number) => ({ name: "punt", ...coords({ x, y }) }),
  };
}
