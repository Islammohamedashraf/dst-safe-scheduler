# dst-safe-scheduler

Expand daily, weekly, and monthly recurring schedules across DST transitions
and timezones — using only the built-in `Intl` API. **Zero dependencies**,
plain ESM, Node 18+ (and any modern browser).

## Why

"Every day at 02:30 in New York" sounds simple until 8 March 2026, when
02:30 **does not exist** (clocks jump 02:00 → 03:00). And on 1 November 2026,
01:30 **exists twice**. Most date libraries silently pick something for you.
This one makes you choose, explicitly:

- **Gap policy** (nonexistent wall time): `skip`, `shift-forward` (02:30 → 03:30),
  or `shift-backward` (02:30 → 01:30).
- **Overlap policy** (ambiguous wall time): `earlier`, `later`, or `both`.

Every occurrence tells you how it was resolved, so nothing is hidden.

## Install

```sh
npm install dst-safe-scheduler
```

Or just copy `src/index.js` — it has no dependencies.

## Usage

```js
import { expandRecurrence, nextOccurrence } from "dst-safe-scheduler";

const occurrences = expandRecurrence({
  timeZone: "America/New_York",
  startDate: "2026-03-06",
  time: "02:30",
  frequency: "daily",       // 'daily' | 'weekly' | 'monthly'
  count: 4,                 // or: until: "2026-03-31"
  gapPolicy: "shift-forward",
  overlapPolicy: "earlier",
});

for (const o of occurrences) {
  console.log(o.scheduledLocal, "->", o.utcISOString, o.local, o.resolution);
}
// 2026-03-06T02:30:00 -> 2026-03-06T07:30:00.000Z 2026-03-06T02:30:00 exact
// 2026-03-07T02:30:00 -> 2026-03-07T07:30:00.000Z 2026-03-07T02:30:00 exact
// 2026-03-08T02:30:00 -> 2026-03-08T07:30:00.000Z 2026-03-08T03:30:00 gap-shifted-forward
// 2026-03-09T02:30:00 -> 2026-03-09T06:30:00.000Z 2026-03-09T02:30:00 exact

const next = nextOccurrence(
  { timeZone: "Europe/Berlin", startDate: "2026-01-01", time: "09:00" },
  new Date(), // strictly after this instant; null if the schedule has ended
);
```

Run the full demo (gap, overlap, weekly, monthly, next-occurrence):

```sh
npm run demo
```

## Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `timeZone` | string | — (required) | IANA name, e.g. `"America/New_York"`, `"Asia/Riyadh"` |
| `startDate` | string | — (required) | First local date, `"YYYY-MM-DD"` |
| `time` | string | `"00:00"` | Local wall time, `"HH:MM"` or `"HH:MM:SS"` |
| `frequency` | string | `"daily"` | `"daily"`, `"weekly"`, or `"monthly"` |
| `interval` | number | `1` | Every N days / weeks / months |
| `count` | number | — | Scheduled occurrences to generate (see note below) |
| `until` | string | — | Last local date inclusive, `"YYYY-MM-DD"` |
| `daysOfWeek` | number[] | — | Weekly only: `0`=Sunday … `6`=Saturday. Weeks start Sunday; the week containing `startDate` is week 0 for `interval` |
| `monthEndPolicy` | string | `"skip"` | Monthly only: `"skip"` or `"clamp"` (Jan 31 → Feb 28) when the day doesn't exist |
| `gapPolicy` | string | `"shift-forward"` | `"skip"`, `"shift-forward"`, or `"shift-backward"` for nonexistent times |
| `overlapPolicy` | string | `"earlier"` | `"earlier"`, `"later"`, or `"both"` for ambiguous times |

At least one of `count` / `until` is required for `expandRecurrence`, so an
expansion is always bounded. Note that `count` counts *scheduled* occurrences
before policies are applied: `gapPolicy: "skip"` can return fewer instants,
and `overlapPolicy: "both"` can return more.

## Occurrence shape

Each occurrence is a frozen object:

```js
{
  utc: Date,                              // the instant
  utcISOString: "2026-03-08T07:30:00.000Z",
  local: "2026-03-08T03:30:00",           // actual local wall time of the instant
  localDate: "2026-03-08",
  localTime: "03:30:00",
  scheduledLocal: "2026-03-08T02:30:00",  // wall time before any gap shifting
  timeZone: "America/New_York",
  offsetMinutes: -240,                    // zone offset at this instant
  resolution: "gap-shifted-forward",      // 'exact' | 'gap-shifted-forward' |
                                          // 'gap-shifted-backward' |
                                          // 'overlap-earlier' | 'overlap-later'
}
```

Also exported: `getTimezoneOffsetMinutes(utcMs, timeZone)` and
`getTimezoneOffsetMs(utcMs, timeZone)` for direct offset lookups.

## How it works

Offsets come from `Intl.DateTimeFormat#formatToParts` — the runtime's own
IANA database, no bundled tz data to go stale. To resolve a wall time, the
library collects every offset the zone uses near that wall time, turns each
into a candidate UTC instant, and keeps only candidates that format back to
exactly the requested wall time. Zero surviving candidates means a gap; two
means an overlap. The chosen policy then decides what to return.

## Tests

```sh
npm test   # node --test
```

Tests cover known 2026 transitions: America/New_York spring-forward gap
(2026-03-08 02:30) and fall-back overlap (2026-11-01 01:30), Europe/Berlin
(2026-03-29 / 2026-10-25), an Asia/Riyadh no-DST control, weekly expansion
across a transition, monthly month-end handling, and input validation.
CI runs on Node 18, 20, and 22.

## ملخص بالعربية

مكتبة جافاسكريبت صغيرة بلا أي اعتماديات، لتوسيع الجداول المتكررة (يومية /
أسبوعية / شهرية) عبر تغييرات التوقيت الصيفي والمناطق الزمنية باستخدام
واجهة `Intl` المدمجة فقط. المشكلة التي تحلها: وقت مثل «02:30 في نيويورك»
قد لا يوجد أصلًا يوم تقديم الساعة (فجوة)، أو يوجد مرتين يوم تأخيرها
(تداخل). بدل أن تخمّن المكتبة نيابة عنك، تختار أنت السياسة صراحة:
للفجوة `skip` (تخطي) أو `shift-forward` (تقديم) أو `shift-backward`
(تأخير)، وللتداخل `earlier` (الأول) أو `later` (الثاني) أو `both`
(كلاهما). كل نتيجة تُرجع اللحظة بتوقيت UTC والوقت المحلي الفعلي وإزاحة
المنطقة وكيفية حلّها، مع دالة `nextOccurrence` للموعد التالي. الاختبارات
تغطي انتقالات حقيقية في نيويورك وبرلين، ومنطقة الرياض (بلا توقيت صيفي)
كحالة تحقق.

## License

MIT © Islam Shaaban
