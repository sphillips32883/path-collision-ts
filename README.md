# path-collision-ts

Generates non-clobbering filenames by appending a numeric suffix, and falling back to a timestamp when the numeric space is exhausted.

```js
import fs from 'node:fs';
import { resolveCollision } from 'path-collision-ts';

// The caller supplies the filesystem check, so this module stays pure and testable.
const exists = (p) => fs.existsSync(p);

const target = resolveCollision('report.csv', exists);
// -> 'report.csv' if free, else 'report.1.csv', 'report.2.csv', ...
```

The other exports are `splitPath`, `numberedCandidate`, and `timestampCandidate`; they are the pieces `resolveCollision` is built from and are exported so you can build your own policy on top of them.

## Why this exists

Writing to a fixed path silently overwrites whatever was there. The usual fix is to append a number, but the number alone is not enough: you still need a rule for what happens when the numbered names are all taken, and you need that rule to be deterministic so it can be tested. This library picks one rule and states it plainly.

## The rule

1. If the target path does not exist, return it unchanged.
2. Otherwise try `name.1.ext`, `name.2.ext`, ... up to `maxAttempts` (default 10000).
3. If every numbered attempt is taken, fall back to `name-YYYYMMDDHHMMSS.ext`, and if that timestamp also collides, append `-1`, `-2`, ...

The clock is injected via `options.now`, so the timestamp path is deterministic in tests and you are never at the mercy of wall-clock time.

## Trade-offs

- The numbered space is tried first because small integers are predictable and pleasant to read; timestamps are only used when numbers run out. A timestamp-first policy would be more informative but less predictable, and this library chooses predictability.
- `maxAttempts` is a hard bound on the numbered scan. Exhausting it is not an error; it simply moves to the timestamp branch. The timestamp branch itself is bounded by the same number before giving up.

## Edge cases you will hit

- A leading dot is part of the name, not an extension separator: `.env` becomes `.env.1`, not `.1.env`.
- A file named `archive.tar.gz` is treated as stem `archive.tar` and extension `.gz`, so the suffix lands before `.gz`.
- `splitPath` accepts both `/` and `\` as directory separators, but it does not normalise them; the suffix is inserted in place.
- `resolveCollision` does not create files. It only returns a path for which your `exists` predicate returned false at the moment it was asked. Between that call and your write, another process can still take the name; if that matters, open the file with an exclusive flag.
