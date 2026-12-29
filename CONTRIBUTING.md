# Contributing

Thanks for your interest in `dst-safe-scheduler`.

## Ground rules

- **Zero dependencies.** The library uses only the built-in `Intl` API, and it
  should stay that way. Pull requests adding a runtime dependency will not be
  merged.
- **Explicit over clever.** DST edge cases must be handled by a named policy
  the caller chooses, never by a silent guess.
- **Tests first for timezone bugs.** A bug report about a transition should
  include the IANA zone, the local date/time, the policy used, and the
  expected UTC instant — ideally as a failing test in `test/`.

## Development

```sh
npm test        # node --test, no install step needed
npm run demo    # examples/demo.mjs
```

There is nothing to install: clone and run. Node 18 or newer is required
(full-icu timezone data is included in official Node builds since Node 13).

## Pull requests

1. Add or update tests for any behaviour change, especially around real
   transition dates (spring-forward gaps and fall-back overlaps).
2. Keep the public API backwards compatible within a major version.
3. Update the README if options or defaults change.
