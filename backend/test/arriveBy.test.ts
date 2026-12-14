import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { at, clock, network } from "./network.js";

// "Aankomen om" laat ritten weg die al vertrokken zijn, dus hier zetten we de klok vast.
mock.timers.enable({ apis: ["Date"], now: at("06:00") * 1000 });
const every10 = Array.from({ length: 18 }, (_, i) => `${String(7 + Math.floor(i / 6)).padStart(2, "0")}:${i % 6}0`);
const n = network({ A: { x: 0, y: 0 }, B: { x: 5000, y: 0 } }, { "1": { stops: [["A", 0], ["B", 15]], departures: every10 } });
const arrivals = (target: string) => n.planner.arriveBy(n.stop("A"), n.stop("B"), at(target), 3).map((j) => clock(j.arrival));

test("aankomen om: de laatste opties die op tijd zijn", () => {
  assert.deepEqual(arrivals("09:00"), ["08:35", "08:45", "08:55"]);
});

test("aankomen om: precies op tijd telt mee", () => {
  assert.equal(arrivals("08:55").at(-1), "08:55");
});

test("aankomen om: geen ritten die al weg zijn", () => {
  mock.timers.setTime(at("08:35") * 1000);
  assert.deepEqual(arrivals("09:00"), ["08:55"]);
  mock.timers.setTime(at("06:00") * 1000);
});
