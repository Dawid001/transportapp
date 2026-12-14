import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { test } from "node:test";
import { clientIp } from "../src/http.js";
import { createRateLimiter } from "../src/rateLimit.js";
import { cleanSubscription, cleanWatchLegs } from "../src/validate.js";

test("limiet: na de burst wachten, daarna loopt hij weer vol", () => {
  let t = 0;
  const limiter = createRateLimiter({ perMinute: 60, burst: 3, now: () => t });
  assert.deepEqual([1, 2, 3].map(() => limiter.take("a")), [0, 0, 0]);
  assert.equal(limiter.take("a"), 1);
  assert.equal(limiter.take("b"), 0, "een ander heeft er geen last van");
  t += 1000;
  assert.equal(limiter.take("a"), 0);
});

const req = (remoteAddress: string, forwarded?: string) =>
  ({ socket: { remoteAddress }, headers: forwarded ? { "x-forwarded-for": forwarded } : {} }) as unknown as IncomingMessage;

test("bezoeker-IP: X-Forwarded-For alleen van de eigen proxy geloven", () => {
  assert.equal(clientIp(req("127.0.0.1", "203.0.113.9"), 0), "127.0.0.1");
  assert.equal(clientIp(req("127.0.0.1", "203.0.113.9"), 1), "203.0.113.9");
  assert.equal(clientIp(req("127.0.0.1", "1.2.3.4, 203.0.113.9"), 1), "203.0.113.9", "zelf verzonnen adres ervoor telt niet");
  assert.equal(clientIp(req("198.51.100.7", "203.0.113.9"), 0), "198.51.100.7");
  assert.equal(clientIp(req("198.51.100.7", "1.2.3.4, 203.0.113.9, 10.0.0.1"), 2), "203.0.113.9");
  assert.equal(clientIp(req("::ffff:198.51.100.7"), 0), "198.51.100.7");
  assert.equal(clientIp(req("2001:db8:1:2:3:4:5:6"), 0), "2001:db8:1:2");
});

const keys = { p256dh: "x", auth: "y" };
test("meldingen: alleen naar echte pushdiensten", () => {
  assert.ok(cleanSubscription({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }));
  assert.ok(cleanSubscription({ endpoint: "https://web.push.apple.com/abc", keys }));
  for (const endpoint of ["https://example.com/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.nl/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "geen url"]) {
    assert.equal(cleanSubscription({ endpoint, keys }), null, endpoint);
  }
  assert.equal(cleanSubscription(null), null);
});

test("gevolgde reis: onzin en voorbije reizen weigeren, onbekende velden weglaten", () => {
  const leg = { type: "transit", tripId: "1", mode: "bus", fromName: "A", toName: "B", fromSequence: 1, toSequence: 5, departure: 1000, arrival: 2000, extra: "x" };
  assert.deepEqual(Object.keys(cleanWatchLegs([leg], 1500)![0]).includes("extra"), false);
  assert.equal(cleanWatchLegs([leg], 3000), null);
  assert.equal(cleanWatchLegs([], 0), null);
  assert.equal(cleanWatchLegs([{ ...leg, tripId: undefined }], 1500), null);
  assert.equal(cleanWatchLegs("onzin", 0), null);
});
