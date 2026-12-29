import { test } from "node:test";
import assert from "node:assert/strict";
import { expandRecurrence, getTimezoneOffsetMinutes } from "../src/index.js";

// Known 2026 transitions:
//  America/New_York: spring forward Sun 2026-03-08 02:00 EST -> 03:00 EDT
//                    fall back     Sun 2026-11-01 02:00 EDT -> 01:00 EST
//  Europe/Berlin:    spring forward Sun 2026-03-29 02:00 CET -> 03:00 CEST
//                    fall back     Sun 2026-10-25 03:00 CEST -> 02:00 CET
//  Asia/Riyadh:      no DST, UTC+03:00 all year.

test("New York spring-forward gap: shift-forward moves 02:30 to 03:30 EDT", () => {
  const [occ] = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-08",
    time: "02:30",
    count: 1,
    gapPolicy: "shift-forward",
  });
  assert.equal(occ.utcISOString, "2026-03-08T07:30:00.000Z");
  assert.equal(occ.local, "2026-03-08T03:30:00");
  assert.equal(occ.scheduledLocal, "2026-03-08T02:30:00");
  assert.equal(occ.offsetMinutes, -240);
  assert.equal(occ.resolution, "gap-shifted-forward");
});

test("New York spring-forward gap: shift-backward moves 02:30 to 01:30 EST", () => {
  const [occ] = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-08",
    time: "02:30",
    count: 1,
    gapPolicy: "shift-backward",
  });
  assert.equal(occ.utcISOString, "2026-03-08T06:30:00.000Z");
  assert.equal(occ.local, "2026-03-08T01:30:00");
  assert.equal(occ.offsetMinutes, -300);
  assert.equal(occ.resolution, "gap-shifted-backward");
});

test("New York spring-forward gap: skip drops the occurrence", () => {
  const occs = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-07",
    time: "02:30",
    count: 3,
    gapPolicy: "skip",
  });
  assert.deepEqual(
    occs.map((o) => o.localDate),
    ["2026-03-07", "2026-03-09"],
  );
  assert.deepEqual(
    occs.map((o) => o.utcISOString),
    ["2026-03-07T07:30:00.000Z", "2026-03-09T06:30:00.000Z"],
  );
});

test("daily 02:30 across the New York gap keeps wall time, UTC shifts by an hour", () => {
  const occs = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-06",
    time: "02:30",
    count: 4,
    gapPolicy: "shift-forward",
  });
  assert.deepEqual(
    occs.map((o) => o.utcISOString),
    [
      "2026-03-06T07:30:00.000Z", // EST
      "2026-03-07T07:30:00.000Z", // EST
      "2026-03-08T07:30:00.000Z", // gap day, shifted to 03:30 EDT
      "2026-03-09T06:30:00.000Z", // EDT
    ],
  );
  assert.deepEqual(
    occs.map((o) => o.offsetMinutes),
    [-300, -300, -240, -240],
  );
});

test("New York fall-back overlap: earlier picks EDT, later picks EST", () => {
  const base = {
    timeZone: "America/New_York",
    startDate: "2026-11-01",
    time: "01:30",
    count: 1,
  };
  const [earlier] = expandRecurrence({ ...base, overlapPolicy: "earlier" });
  assert.equal(earlier.utcISOString, "2026-11-01T05:30:00.000Z");
  assert.equal(earlier.offsetMinutes, -240);
  assert.equal(earlier.resolution, "overlap-earlier");

  const [later] = expandRecurrence({ ...base, overlapPolicy: "later" });
  assert.equal(later.utcISOString, "2026-11-01T06:30:00.000Z");
  assert.equal(later.offsetMinutes, -300);
  assert.equal(later.resolution, "overlap-later");

  // Both display the same wall time; only the instant/offset differ.
  assert.equal(earlier.local, "2026-11-01T01:30:00");
  assert.equal(later.local, "2026-11-01T01:30:00");
});

test("New York fall-back overlap: both returns two instants an hour apart", () => {
  const occs = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-11-01",
    time: "01:30",
    count: 1,
    overlapPolicy: "both",
  });
  assert.equal(occs.length, 2);
  assert.deepEqual(
    occs.map((o) => o.utcISOString),
    ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"],
  );
  assert.equal(occs[1].utc - occs[0].utc, 3_600_000);
});

test("Berlin spring-forward gap 2026-03-29 02:30 shifts to 03:30 CEST", () => {
  const [occ] = expandRecurrence({
    timeZone: "Europe/Berlin",
    startDate: "2026-03-29",
    time: "02:30",
    count: 1,
    gapPolicy: "shift-forward",
  });
  assert.equal(occ.utcISOString, "2026-03-29T01:30:00.000Z");
  assert.equal(occ.local, "2026-03-29T03:30:00");
  assert.equal(occ.offsetMinutes, 120);
});

test("Berlin fall-back overlap 2026-10-25 02:30: earlier CEST, later CET", () => {
  const occs = expandRecurrence({
    timeZone: "Europe/Berlin",
    startDate: "2026-10-25",
    time: "02:30",
    count: 1,
    overlapPolicy: "both",
  });
  assert.deepEqual(
    occs.map((o) => [o.utcISOString, o.offsetMinutes]),
    [
      ["2026-10-25T00:30:00.000Z", 120],
      ["2026-10-25T01:30:00.000Z", 60],
    ],
  );
});

test("Asia/Riyadh control: no DST, 09:00 is always 06:00Z", () => {
  const occs = expandRecurrence({
    timeZone: "Asia/Riyadh",
    startDate: "2026-03-06",
    time: "09:00",
    count: 5,
  });
  assert.deepEqual(
    occs.map((o) => o.utcISOString),
    [
      "2026-03-06T06:00:00.000Z",
      "2026-03-07T06:00:00.000Z",
      "2026-03-08T06:00:00.000Z",
      "2026-03-09T06:00:00.000Z",
      "2026-03-10T06:00:00.000Z",
    ],
  );
  assert.ok(occs.every((o) => o.offsetMinutes === 180 && o.resolution === "exact"));
});

test("getTimezoneOffsetMinutes matches known offsets", () => {
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 0, 15), "America/New_York"), -300);
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 6, 15), "America/New_York"), -240);
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 0, 15), "Europe/Berlin"), 60);
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 6, 15), "Europe/Berlin"), 120);
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 6, 15), "Asia/Riyadh"), 180);
  assert.equal(getTimezoneOffsetMinutes(Date.UTC(2026, 6, 15), "UTC"), 0);
});
