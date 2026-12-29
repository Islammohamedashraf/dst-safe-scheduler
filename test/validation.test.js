import { test } from "node:test";
import assert from "node:assert/strict";
import { expandRecurrence, nextOccurrence } from "../src/index.js";

const base = { timeZone: "UTC", startDate: "2026-01-01", time: "09:00", count: 1 };

test("unknown timezone throws RangeError", () => {
  assert.throws(() => expandRecurrence({ ...base, timeZone: "Mars/Olympus" }), RangeError);
});

test("missing count and until throws (unbounded expansion)", () => {
  const { count, ...unbounded } = base;
  assert.throws(() => expandRecurrence(unbounded), TypeError);
});

test("invalid policies and frequency throw", () => {
  assert.throws(() => expandRecurrence({ ...base, gapPolicy: "guess" }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, overlapPolicy: "first" }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, frequency: "hourly" }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, monthEndPolicy: "roll" }), RangeError);
});

test("invalid dates and times throw", () => {
  assert.throws(() => expandRecurrence({ ...base, startDate: "2026-02-30" }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, startDate: "01/01/2026" }), TypeError);
  assert.throws(() => expandRecurrence({ ...base, time: "24:00" }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, time: "9am" }), TypeError);
});

test("invalid interval, count and daysOfWeek throw", () => {
  assert.throws(() => expandRecurrence({ ...base, interval: 0 }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, count: 0 }), RangeError);
  assert.throws(() => expandRecurrence({ ...base, daysOfWeek: [1] }), TypeError); // not weekly
  assert.throws(
    () => expandRecurrence({ ...base, frequency: "weekly", daysOfWeek: [7] }),
    RangeError,
  );
});

test("nextOccurrence rejects an invalid afterUtc", () => {
  assert.throws(() => nextOccurrence(base, "not a date"), TypeError);
});
