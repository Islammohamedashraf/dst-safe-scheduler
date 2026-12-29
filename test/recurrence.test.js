import { test } from "node:test";
import assert from "node:assert/strict";
import { expandRecurrence, nextOccurrence } from "../src/index.js";

test("weekly across the New York spring transition: same wall time, UTC moves", () => {
  // Sundays 09:00. 2026-03-01 is EST, 2026-03-08 onward is EDT.
  const occs = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-01",
    time: "09:00",
    frequency: "weekly",
    count: 3,
  });
  assert.deepEqual(
    occs.map((o) => [o.local, o.utcISOString]),
    [
      ["2026-03-01T09:00:00", "2026-03-01T14:00:00.000Z"],
      ["2026-03-08T09:00:00", "2026-03-08T13:00:00.000Z"],
      ["2026-03-15T09:00:00", "2026-03-15T13:00:00.000Z"],
    ],
  );
});

test("weekly with daysOfWeek and interval 2", () => {
  // Start Wed 2026-03-04; Mon+Wed every second week (weeks start Sunday).
  const occs = expandRecurrence({
    timeZone: "Asia/Riyadh",
    startDate: "2026-03-04",
    time: "10:00",
    frequency: "weekly",
    interval: 2,
    daysOfWeek: [1, 3],
    count: 4,
  });
  assert.deepEqual(
    occs.map((o) => o.localDate),
    ["2026-03-04", "2026-03-16", "2026-03-18", "2026-03-30"],
  );
});

test("daily with interval and until (inclusive)", () => {
  const occs = expandRecurrence({
    timeZone: "UTC",
    startDate: "2026-01-01",
    time: "12:00",
    interval: 3,
    until: "2026-01-10",
  });
  assert.deepEqual(
    occs.map((o) => o.localDate),
    ["2026-01-01", "2026-01-04", "2026-01-07", "2026-01-10"],
  );
});

test("monthly keeps day-of-month across a DST change", () => {
  const occs = expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-02-15",
    time: "09:00",
    frequency: "monthly",
    count: 3,
  });
  assert.deepEqual(
    occs.map((o) => o.utcISOString),
    [
      "2026-02-15T14:00:00.000Z", // EST
      "2026-03-15T13:00:00.000Z", // EDT
      "2026-04-15T13:00:00.000Z", // EDT
    ],
  );
});

test("monthly Jan 31: monthEndPolicy skip (default) vs clamp", () => {
  const base = {
    timeZone: "UTC",
    startDate: "2026-01-31",
    time: "09:00",
    frequency: "monthly",
    count: 3,
  };
  assert.deepEqual(
    expandRecurrence(base).map((o) => o.localDate),
    ["2026-01-31", "2026-03-31", "2026-05-31"],
  );
  assert.deepEqual(
    expandRecurrence({ ...base, monthEndPolicy: "clamp" }).map((o) => o.localDate),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
});

test("seconds in time are preserved", () => {
  const [occ] = expandRecurrence({
    timeZone: "Asia/Riyadh",
    startDate: "2026-05-01",
    time: "09:00:30",
    count: 1,
  });
  assert.equal(occ.utcISOString, "2026-05-01T06:00:30.000Z");
  assert.equal(occ.localTime, "09:00:30");
});

test("nextOccurrence finds the next daily occurrence strictly after an instant", () => {
  const schedule = { timeZone: "Asia/Riyadh", startDate: "2026-03-01", time: "09:00" };
  const next = nextOccurrence(schedule, "2026-03-08T06:00:00.000Z");
  // Exactly at an occurrence -> the following day (strictly after).
  assert.equal(next.utcISOString, "2026-03-09T06:00:00.000Z");
  assert.equal(next.local, "2026-03-09T09:00:00");
});

test("nextOccurrence respects the gap policy on transition day", () => {
  const next = nextOccurrence(
    {
      timeZone: "America/New_York",
      startDate: "2026-03-01",
      time: "02:30",
      gapPolicy: "shift-forward",
    },
    "2026-03-07T12:00:00.000Z",
  );
  assert.equal(next.utcISOString, "2026-03-08T07:30:00.000Z");
  assert.equal(next.resolution, "gap-shifted-forward");
});

test("nextOccurrence with overlap 'both' returns the second pass when asked between them", () => {
  const next = nextOccurrence(
    {
      timeZone: "America/New_York",
      startDate: "2026-11-01",
      time: "01:30",
      overlapPolicy: "both",
    },
    "2026-11-01T06:00:00.000Z", // between 05:30Z (EDT) and 06:30Z (EST)
  );
  assert.equal(next.utcISOString, "2026-11-01T06:30:00.000Z");
  assert.equal(next.resolution, "overlap-later");
});

test("nextOccurrence returns null after count/until is exhausted", () => {
  const bounded = { timeZone: "UTC", startDate: "2026-01-01", time: "09:00", count: 2 };
  assert.equal(nextOccurrence(bounded, "2026-01-02T09:00:00.000Z"), null);
  assert.equal(
    nextOccurrence({ ...bounded, count: undefined, until: "2026-01-02" }, "2026-06-01T00:00:00.000Z"),
    null,
  );
});

test("occurrences are frozen and utc is a Date matching utcISOString", () => {
  const [occ] = expandRecurrence({
    timeZone: "UTC",
    startDate: "2026-01-01",
    time: "00:00",
    count: 1,
  });
  assert.ok(occ.utc instanceof Date);
  assert.equal(occ.utc.toISOString(), occ.utcISOString);
  assert.ok(Object.isFrozen(occ));
});
