import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey } from "../src/planner.js";
import { at, clock, network } from "./network.js";

const lines = (j: Journey) => j.legs.map((l) => (l.type === "walk" ? "lopen" : l.line));
const times = (j: Journey) => `${clock(j.departure)}→${clock(j.arrival)}`;

/** Elk stuk moet aansluiten op het vorige: zelfde plek, en niet vertrekken voor je er bent. */
function assertConnected(j: Journey) {
  for (let i = 1; i < j.legs.length; i++) {
    const [a, b] = [j.legs[i - 1], j.legs[i]];
    assert.ok(b.departure >= a.arrival, `${lines(j)}: deel ${i} vertrekt voor aankomst van het vorige`);
    assert.equal(b.from.name, a.to.name, `${lines(j)}: deel ${i} begint ergens anders`);
  }
}

test("directe rit: eerstvolgende vertrekken op volgorde", () => {
  const n = network({ A: { x: 0, y: 0 }, B: { x: 5000, y: 0 } }, { "1": { stops: [["A", 0], ["B", 10]], departures: ["07:50", "08:05", "08:20", "08:35"] } });
  const js = n.planner.plan(n.stop("A"), n.stop("B"), at("08:00"));
  assert.deepEqual(js.map(times), ["08:05→08:15", "08:20→08:30", "08:35→08:45"]);
  assert.equal(js[0].transfers, 0);
});

test("overstap met een stukje lopen ertussen", () => {
  const n = network(
    { A: { x: 0, y: 0 }, M1: { x: 5000, y: 0 }, M2: { x: 5200, y: 0 }, B: { x: 12000, y: 0 } },
    {
      "1": { stops: [["A", 0], ["M1", 10]], departures: ["08:00"] },
      // 200 m lopen duurt ~4 min plus 1 min marge: die van 08:13 haal je niet, die van 08:16 wel.
      "2": { stops: [["M2", 0], ["B", 10]], departures: ["08:13", "08:16"] },
    },
  );
  const [j] = n.planner.plan(n.stop("A"), n.stop("B"), at("07:55"));
  assert.deepEqual(lines(j), ["1", "lopen", "2"]);
  assert.equal(times(j), "08:00→08:26");
  assertConnected(j);
});

// Hier zat de fout: een halte die met een rit bereikt was en daarna door een ander loopje sneller, raakte
// de rit ervoor kwijt, en zulke reizen vielen weg.
test("meerdere haltes op loopafstand van elkaar: reizen blijven heel", () => {
  const departures = Array.from({ length: 12 }, (_, i) => `08:${String(i * 5).padStart(2, "0")}`);
  const n = network(
    { A: { x: 0, y: 0 }, P1: { x: 5000, y: 0 }, P2: { x: 5150, y: 0 }, P3: { x: 5300, y: 0 }, P4: { x: 5450, y: 0 }, B: { x: 12000, y: 0 } },
    {
      snel: { stops: [["A", 0], ["P1", 8]], departures },
      traag: { stops: [["A", 0], ["P2", 12], ["P3", 14]], departures },
      verder: { stops: [["P4", 0], ["B", 10]], departures: [...departures, "09:00", "09:05", "09:10", "09:15"] },
    },
  );
  const js = n.planner.plan(n.stop("A"), n.stop("B"), at("08:00"), 5);
  assert.ok(js.length >= 5, `maar ${js.length} opties`);
  for (const j of js) {
    assertConnected(j);
    assert.equal(j.legs[0].from.name, "A");
    assert.equal(j.legs.at(-1)!.to.name, "B");
    assert.equal(j.transfers, 1);
  }
});

test("uitgevallen rit wordt overgeslagen", () => {
  const n = network(
    { A: { x: 0, y: 0 }, B: { x: 5000, y: 0 } },
    { "1": { stops: [["A", 0], ["B", 10]], departures: ["08:05", "08:20"] } },
    { canceled: ["1@08:05"] },
  );
  assert.equal(times(n.planner.plan(n.stop("A"), n.stop("B"), at("08:00"))[0]), "08:20→08:30");
});

test("een optie die eerder vertrekt maar niet eerder aankomt, valt weg", () => {
  const n = network(
    { A: { x: 0, y: 0 }, M: { x: 5000, y: 0 }, B: { x: 10000, y: 0 } },
    {
      "1": { stops: [["A", 0], ["M", 10]], departures: ["08:00", "08:30"] },
      "2": { stops: [["M", 0], ["B", 10]], departures: ["08:45"] },
    },
  );
  assert.deepEqual(n.planner.plan(n.stop("A"), n.stop("B"), at("07:55")).map(times), ["08:30→08:55"]);
});

test("rolstoel: alleen in- en uitstappen bij toegankelijke haltes", () => {
  const n = network(
    { A: { x: 0, y: 0 }, M1: { x: 5000, y: 0, accessible: false }, M2: { x: 5000, y: 3000 }, B: { x: 10000, y: 0 } },
    {
      snel: { stops: [["A", 0], ["M1", 5]], departures: ["08:00"] },
      snel2: { stops: [["M1", 0], ["B", 5]], departures: ["08:10"] },
      om: { stops: [["A", 0], ["M2", 10]], departures: ["08:00"] },
      om2: { stops: [["M2", 0], ["B", 10]], departures: ["08:20"] },
    },
  );
  assert.deepEqual(lines(n.planner.plan(n.stop("A"), n.stop("B"), at("07:55"))[0]), ["snel", "snel2"]);
  assert.deepEqual(lines(n.planner.plan(n.stop("A"), n.stop("B"), at("07:55"), 5, { wheelchair: true })[0]), ["om", "om2"]);
});

test("korte afstand: alleen lopen staat erbij", () => {
  const n = network({ A: { x: 0, y: 0 }, B: { x: 800, y: 0 } }, {});
  const js = n.planner.plan(n.point(0, 0), n.point(800, 0), at("08:00"));
  assert.deepEqual(lines(js[0]), ["lopen"]);
});

test("rit na middernacht hoort bij de vorige dienstdag", () => {
  const n = network({ A: { x: 0, y: 0 }, B: { x: 5000, y: 0 } }, { nacht: { stops: [["A", 0], ["B", 10]], departures: ["25:10"] } });
  assert.equal(times(n.planner.plan(n.stop("A"), n.stop("B"), at("24:50"))[0]), "01:10→01:20");
});
