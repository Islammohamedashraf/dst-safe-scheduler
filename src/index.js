/**
 * dst-safe-scheduler
 *
 * Recurring schedule expansion across DST transitions and timezones,
 * using only the built-in Intl API. Zero dependencies.
 *
 * The core problem: a wall-clock time such as "02:30 in America/New_York"
 * may not exist (spring-forward gap), may exist twice (fall-back overlap),
 * or may exist exactly once. This library makes the caller choose, explicitly,
 * what happens in the first two cases instead of silently guessing.
 *
 * @license MIT
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_OCCURRENCES = 10_000;
const MAX_SEARCH_STEPS = 200_000;

const GAP_POLICIES = new Set(["skip", "shift-forward", "shift-backward"]);
const OVERLAP_POLICIES = new Set(["earlier", "later", "both"]);
const FREQUENCIES = new Set(["daily", "weekly", "monthly"]);
const MONTH_END_POLICIES = new Set(["skip", "clamp"]);

/* ------------------------------------------------------------------ */
/* Timezone primitives (Intl only)                                     */
/* ------------------------------------------------------------------ */

const formatterCache = new Map();

function getFormatter(timeZone) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    // Throws RangeError for an unknown IANA name — exactly what we want.
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function assertTimeZone(timeZone) {
  if (typeof timeZone !== "string" || timeZone.length === 0) {
    throw new TypeError("timeZone must be a non-empty IANA timezone name, e.g. 'America/New_York'");
  }
  try {
    getFormatter(timeZone);
  } catch {
    throw new RangeError(`Unknown IANA timezone: ${timeZone}`);
  }
}

/** Wall-clock parts of a UTC instant, as seen in `timeZone`. */
function wallPartsAt(utcMs, timeZone) {
  const parts = {};
  for (const part of getFormatter(timeZone).formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  // Some environments report hour 24 at midnight despite h23; normalise.
  if (parts.hour === 24) parts.hour = 0;
  return parts; // { year, month, day, hour, minute, second }
}

/** Wall-clock parts reinterpreted as a UTC timestamp (a pure number line). */
function partsToWallMs({ year, month, day, hour = 0, minute = 0, second = 0 }) {
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/**
 * Offset of `timeZone` at a UTC instant, in milliseconds
 * (wall time minus UTC, e.g. -5h for EST, +3h for Asia/Riyadh).
 */
export function getTimezoneOffsetMs(utcMs, timeZone) {
  assertTimeZone(timeZone);
  const instant = utcMs instanceof Date ? utcMs.getTime() : Number(utcMs);
  if (!Number.isFinite(instant)) throw new TypeError("utcMs must be a finite timestamp or Date");
  // Intl reports whole seconds; truncate the instant to match.
  const truncated = Math.floor(instant / 1000) * 1000;
  return partsToWallMs(wallPartsAt(truncated, timeZone)) - truncated;
}

export function getTimezoneOffsetMinutes(utcMs, timeZone) {
  return getTimezoneOffsetMs(utcMs, timeZone) / 60_000;
}

/**
 * Every UTC instant whose wall time in `timeZone` equals `wallMs`
 * (a wall time expressed on the "wall milliseconds" number line).
 * Returns 0 instants for a gap, 1 for a normal time, 2 for an overlap.
 */
function utcCandidatesForWall(wallMs, timeZone) {
  // Collect every offset the zone uses near the target wall time. Sampling
  // ±36h comfortably brackets any real transition (offsets are within ±14h,
  // DST shifts are at most a few hours). Each distinct offset yields one
  // candidate; a candidate is real only if formatting it back in the zone
  // reproduces the requested wall time exactly.
  const offsets = new Set();
  for (let delta = -36 * HOUR_MS; delta <= 36 * HOUR_MS; delta += 3 * HOUR_MS) {
    offsets.add(getTimezoneOffsetMs(wallMs + delta, timeZone));
  }
  const candidates = [];
  for (const offset of offsets) {
    const utcMs = wallMs - offset;
    if (partsToWallMs(wallPartsAt(utcMs, timeZone)) === wallMs) {
      candidates.push(utcMs);
    }
  }
  return [...new Set(candidates)].sort((a, b) => a - b);
}

/**
 * Resolve one scheduled wall time to concrete UTC instant(s),
 * applying the caller's gap/overlap policies.
 * Returns an array of { utcMs, resolution }.
 */
function resolveWallTime(wallMs, timeZone, gapPolicy, overlapPolicy) {
  const candidates = utcCandidatesForWall(wallMs, timeZone);

  if (candidates.length === 1) {
    return [{ utcMs: candidates[0], resolution: "exact" }];
  }

  if (candidates.length >= 2) {
    // Overlap: the wall time happens more than once.
    if (overlapPolicy === "earlier") {
      return [{ utcMs: candidates[0], resolution: "overlap-earlier" }];
    }
    if (overlapPolicy === "later") {
      return [{ utcMs: candidates[candidates.length - 1], resolution: "overlap-later" }];
    }
    return candidates.map((utcMs, i) => ({
      utcMs,
      resolution: i === 0 ? "overlap-earlier" : "overlap-later",
    }));
  }

  // Gap: the wall time never happens. The gap length is the offset jump.
  if (gapPolicy === "skip") return [];
  const offsetBefore = getTimezoneOffsetMs(wallMs - 36 * HOUR_MS, timeZone);
  const offsetAfter = getTimezoneOffsetMs(wallMs + 36 * HOUR_MS, timeZone);
  const gapMs = offsetAfter - offsetBefore;
  if (gapMs <= 0) {
    // Should not happen for real zones; fail loudly rather than guess.
    throw new Error(`Wall time ${formatWallMs(wallMs)} does not exist in ${timeZone} and no forward offset jump was found`);
  }
  const shiftedWallMs = gapPolicy === "shift-forward" ? wallMs + gapMs : wallMs - gapMs;
  const shifted = utcCandidatesForWall(shiftedWallMs, timeZone);
  if (shifted.length === 0) {
    throw new Error(`Could not shift nonexistent wall time ${formatWallMs(wallMs)} in ${timeZone}`);
  }
  return [{
    utcMs: shifted[0],
    resolution: gapPolicy === "shift-forward" ? "gap-shifted-forward" : "gap-shifted-backward",
  }];
}

/* ------------------------------------------------------------------ */
/* Parsing / formatting helpers                                        */
/* ------------------------------------------------------------------ */

const pad = (n, width = 2) => String(n).padStart(width, "0");

function formatWallMs(wallMs) {
  const d = new Date(wallMs);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function parseDate(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError(`${name} must be a date string 'YYYY-MM-DD', got: ${value}`);
  }
  const [year, month, day] = value.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`${name} is not a real calendar date: ${value}`);
  }
  return { year, month, day, ms };
}

function parseTime(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    throw new TypeError(`time must be 'HH:MM' or 'HH:MM:SS', got: ${value}`);
  }
  const [hour, minute, second = 0] = value.split(":").map(Number);
  if (hour > 23 || minute > 59 || second > 59) {
    throw new RangeError(`time is out of range: ${value}`);
  }
  return { hour, minute, second, ms: ((hour * 60 + minute) * 60 + second) * 1000 };
}

/* ------------------------------------------------------------------ */
/* Schedule validation + wall-time generation                          */
/* ------------------------------------------------------------------ */

function normaliseOptions(options, { requireBound }) {
  if (options === null || typeof options !== "object") {
    throw new TypeError("options must be an object");
  }
  const {
    timeZone,
    startDate,
    time = "00:00",
    frequency = "daily",
    interval = 1,
    count,
    until,
    daysOfWeek,
    monthEndPolicy = "skip",
    gapPolicy = "shift-forward",
    overlapPolicy = "earlier",
  } = options;

  assertTimeZone(timeZone);
  if (!FREQUENCIES.has(frequency)) {
    throw new RangeError(`frequency must be 'daily', 'weekly' or 'monthly', got: ${frequency}`);
  }
  if (!Number.isInteger(interval) || interval < 1) {
    throw new RangeError(`interval must be a positive integer, got: ${interval}`);
  }
  if (!GAP_POLICIES.has(gapPolicy)) {
    throw new RangeError(`gapPolicy must be 'skip', 'shift-forward' or 'shift-backward', got: ${gapPolicy}`);
  }
  if (!OVERLAP_POLICIES.has(overlapPolicy)) {
    throw new RangeError(`overlapPolicy must be 'earlier', 'later' or 'both', got: ${overlapPolicy}`);
  }
  if (!MONTH_END_POLICIES.has(monthEndPolicy)) {
    throw new RangeError(`monthEndPolicy must be 'skip' or 'clamp', got: ${monthEndPolicy}`);
  }
  if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > MAX_OCCURRENCES)) {
    throw new RangeError(`count must be an integer between 1 and ${MAX_OCCURRENCES}, got: ${count}`);
  }
  if (requireBound && count === undefined && until === undefined) {
    throw new TypeError("Provide either count or until so the expansion is bounded");
  }
  let weekdays;
  if (daysOfWeek !== undefined) {
    if (frequency !== "weekly") throw new TypeError("daysOfWeek is only valid with frequency: 'weekly'");
    if (!Array.isArray(daysOfWeek) || daysOfWeek.length === 0 ||
        daysOfWeek.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw new RangeError("daysOfWeek must be a non-empty array of integers 0 (Sunday) to 6 (Saturday)");
    }
    weekdays = [...new Set(daysOfWeek)].sort((a, b) => a - b);
  }

  return {
    timeZone,
    start: parseDate(startDate, "startDate"),
    timeOfDay: parseTime(time),
    frequency,
    interval,
    count,
    untilMs: until === undefined ? undefined : parseDate(until, "until").ms,
    daysOfWeek: weekdays,
    monthEndPolicy,
    gapPolicy,
    overlapPolicy,
  };
}

/**
 * Yields scheduled wall times (wall-ms numbers), in order, honouring
 * count (scheduled occurrences, before gap/overlap policies are applied)
 * and until (inclusive local date). Unbounded if neither is given —
 * callers must stop iterating.
 */
function* scheduledWallTimes(opts) {
  const { start, timeOfDay, frequency, interval, count, untilMs } = opts;
  let produced = 0;
  let steps = 0;

  const exhausted = () => count !== undefined && produced >= count;

  if (frequency === "monthly") {
    for (let k = 0; ; k += interval) {
      if (++steps > MAX_SEARCH_STEPS || exhausted()) return;
      const monthIndex = (start.month - 1) + k;
      const year = start.year + Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      let day = start.day;
      if (day > lastDay) {
        if (opts.monthEndPolicy === "skip") continue;
        day = lastDay; // clamp, e.g. Jan 31 -> Feb 28
      }
      const dateMs = Date.UTC(year, month - 1, day);
      if (untilMs !== undefined && dateMs > untilMs) return;
      produced += 1;
      yield dateMs + timeOfDay.ms;
    }
  }

  if (frequency === "weekly" && opts.daysOfWeek) {
    // Weeks start on Sunday; the week containing startDate is week 0.
    const startWeekday = new Date(start.ms).getUTCDay();
    const firstSundayMs = start.ms - startWeekday * DAY_MS;
    for (let dateMs = start.ms; ; dateMs += DAY_MS) {
      if (++steps > MAX_SEARCH_STEPS || exhausted()) return;
      if (untilMs !== undefined && dateMs > untilMs) return;
      const weekday = new Date(dateMs).getUTCDay();
      if (!opts.daysOfWeek.includes(weekday)) continue;
      const weekIndex = Math.round((dateMs - weekday * DAY_MS - firstSundayMs) / (7 * DAY_MS));
      if (weekIndex % interval !== 0) continue;
      produced += 1;
      yield dateMs + timeOfDay.ms;
    }
  }

  // daily, or weekly on the same weekday as startDate
  const stepDays = frequency === "weekly" ? 7 * interval : interval;
  for (let dateMs = start.ms; ; dateMs += stepDays * DAY_MS) {
    if (++steps > MAX_SEARCH_STEPS || exhausted()) return;
    if (untilMs !== undefined && dateMs > untilMs) return;
    produced += 1;
    yield dateMs + timeOfDay.ms;
  }
}

function toOccurrence(utcMs, scheduledWallMs, timeZone, resolution) {
  const local = formatWallMs(partsToWallMs(wallPartsAt(utcMs, timeZone)));
  return Object.freeze({
    /** The instant, as a Date. */
    utc: new Date(utcMs),
    /** The instant, as an ISO 8601 UTC string, e.g. '2026-03-08T07:30:00.000Z'. */
    utcISOString: new Date(utcMs).toISOString(),
    /** Actual local wall time of the instant: 'YYYY-MM-DDTHH:MM:SS'. */
    local,
    localDate: local.slice(0, 10),
    localTime: local.slice(11),
    /** The wall time that was scheduled, before any gap shifting. */
    scheduledLocal: formatWallMs(scheduledWallMs),
    timeZone,
    /** Zone offset at this instant, in minutes (e.g. -240 for EDT, 180 for Riyadh). */
    offsetMinutes: getTimezoneOffsetMs(utcMs, timeZone) / 60_000,
    /** 'exact' | 'gap-shifted-forward' | 'gap-shifted-backward' | 'overlap-earlier' | 'overlap-later' */
    resolution,
  });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Expand a recurring schedule into concrete occurrences.
 *
 * @param {object} options
 * @param {string} options.timeZone   IANA name, e.g. 'America/New_York'.
 * @param {string} options.startDate  First local date, 'YYYY-MM-DD'.
 * @param {string} [options.time]     Local wall time 'HH:MM'[:SS]. Default '00:00'.
 * @param {'daily'|'weekly'|'monthly'} [options.frequency]  Default 'daily'.
 * @param {number} [options.interval] Every N days/weeks/months. Default 1.
 * @param {number} [options.count]    Number of scheduled occurrences to generate
 *                                    (before gap skipping; overlap 'both' may
 *                                    return more instants than count).
 * @param {string} [options.until]    Last local date inclusive, 'YYYY-MM-DD'.
 *                                    At least one of count/until is required.
 * @param {number[]} [options.daysOfWeek] Weekly only: 0=Sunday … 6=Saturday.
 *                                    Weeks start Sunday; the week containing
 *                                    startDate is week 0 for interval purposes.
 * @param {'skip'|'clamp'} [options.monthEndPolicy] Monthly only: what to do when
 *                                    the day does not exist (Jan 31 → Feb).
 *                                    Default 'skip'.
 * @param {'skip'|'shift-forward'|'shift-backward'} [options.gapPolicy]
 *                                    Nonexistent wall time (spring forward).
 *                                    Default 'shift-forward' (02:30 → 03:30).
 * @param {'earlier'|'later'|'both'} [options.overlapPolicy]
 *                                    Ambiguous wall time (fall back).
 *                                    Default 'earlier'.
 * @returns {ReadonlyArray<object>} Occurrences in chronological order, each
 *   { utc, utcISOString, local, localDate, localTime, scheduledLocal,
 *     timeZone, offsetMinutes, resolution }.
 */
export function expandRecurrence(options) {
  const opts = normaliseOptions(options, { requireBound: true });
  const occurrences = [];
  for (const wallMs of scheduledWallTimes(opts)) {
    for (const { utcMs, resolution } of resolveWallTime(wallMs, opts.timeZone, opts.gapPolicy, opts.overlapPolicy)) {
      occurrences.push(toOccurrence(utcMs, wallMs, opts.timeZone, resolution));
    }
  }
  occurrences.sort((a, b) => a.utc - b.utc);
  return occurrences;
}

/**
 * The first occurrence strictly after `afterUtc`, or null if the schedule
 * has ended (count/until exhausted). count/until are honoured when given;
 * with neither, the schedule is treated as open-ended.
 *
 * @param {object} options  Same options as expandRecurrence.
 * @param {Date|string|number} afterUtc  Instant to search after (exclusive).
 */
export function nextOccurrence(options, afterUtc) {
  const opts = normaliseOptions(options, { requireBound: false });
  const afterMs = afterUtc instanceof Date ? afterUtc.getTime()
    : typeof afterUtc === "string" ? Date.parse(afterUtc)
    : Number(afterUtc);
  if (!Number.isFinite(afterMs)) {
    throw new TypeError("afterUtc must be a Date, an ISO string, or a timestamp");
  }
  for (const wallMs of scheduledWallTimes(opts)) {
    // Cheap skip: even the latest possible resolution of this wall time
    // (offset ≥ -14h, plus a shift) cannot be after `afterMs`.
    if (wallMs + 14 * HOUR_MS + DAY_MS <= afterMs) continue;
    const resolved = resolveWallTime(wallMs, opts.timeZone, opts.gapPolicy, opts.overlapPolicy)
      .sort((a, b) => a.utcMs - b.utcMs);
    for (const { utcMs, resolution } of resolved) {
      if (utcMs > afterMs) return toOccurrence(utcMs, wallMs, opts.timeZone, resolution);
    }
  }
  return null;
}
