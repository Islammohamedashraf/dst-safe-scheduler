import { expandRecurrence, nextOccurrence } from "../src/index.js";

const show = (title, occurrences) => {
  console.log(`\n${title}`);
  for (const o of occurrences) {
    console.log(
      `  scheduled ${o.scheduledLocal} ${o.timeZone} -> ${o.utcISOString} ` +
        `(local ${o.local}, UTC${o.offsetMinutes >= 0 ? "+" : ""}${o.offsetMinutes / 60}h, ${o.resolution})`,
    );
  }
};

// 1. Daily 02:30 in New York across the 2026 spring-forward gap.
//    02:30 does not exist on 2026-03-08; shift-forward lands on 03:30 EDT.
show(
  "Daily 02:30 America/New_York, gapPolicy: 'shift-forward'",
  expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-06",
    time: "02:30",
    count: 4,
    gapPolicy: "shift-forward",
  }),
);

// 2. The same schedule with 'skip' — the gap day simply has no occurrence.
show(
  "Daily 02:30 America/New_York, gapPolicy: 'skip'",
  expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-03-06",
    time: "02:30",
    count: 4,
    gapPolicy: "skip",
  }),
);

// 3. Daily 01:30 across the fall-back overlap: 01:30 happens twice on
//    2026-11-01, and 'both' returns both instants.
show(
  "Daily 01:30 America/New_York, overlapPolicy: 'both'",
  expandRecurrence({
    timeZone: "America/New_York",
    startDate: "2026-10-31",
    time: "01:30",
    count: 3,
    overlapPolicy: "both",
  }),
);

// 4. Weekly Monday/Wednesday 09:00 in Berlin across its spring transition.
show(
  "Weekly Mon+Wed 09:00 Europe/Berlin",
  expandRecurrence({
    timeZone: "Europe/Berlin",
    startDate: "2026-03-23",
    time: "09:00",
    frequency: "weekly",
    daysOfWeek: [1, 3],
    count: 4,
  }),
);

// 5. Monthly on the 31st in Riyadh (no DST), clamping short months.
show(
  "Monthly day 31, 09:00 Asia/Riyadh, monthEndPolicy: 'clamp'",
  expandRecurrence({
    timeZone: "Asia/Riyadh",
    startDate: "2026-01-31",
    time: "09:00",
    frequency: "monthly",
    monthEndPolicy: "clamp",
    count: 4,
  }),
);

// 6. Next occurrence helper.
const next = nextOccurrence(
  { timeZone: "America/New_York", startDate: "2026-03-01", time: "02:30" },
  "2026-03-07T12:00:00.000Z",
);
console.log("\nNext 02:30 New York occurrence after 2026-03-07T12:00:00Z:");
console.log(`  ${next.utcISOString} (local ${next.local}, ${next.resolution})`);
