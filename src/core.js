// Core path collision resolution logic.
//
// The design deliberately separates policy (which suffix to try next)
// from the filesystem check. The caller supplies an `exists` predicate,
// which keeps this module pure and trivially testable without touching
// the real filesystem.

const DEFAULT_MAX_ATTEMPTS = 10000;

/**
 * Splits a path into its directory, basename (without extension), and extension.
 *
 * We split on the last dot in the basename only. A leading dot (hidden file)
 * is treated as part of the name, so `.env` has no extension rather than
 * being treated as an empty stem with extension `env`. This matches the
 * common shell convention and avoids surprising renames like `.env.1`
 * being parsed as a stem of empty string.
 *
 * @param {string} filePath
 * @returns {{dir: string, stem: string, ext: string}}
 */
export function splitPath(filePath) {
  if (typeof filePath !== 'string') {
    throw new TypeError('filePath must be a string');
  }
  if (filePath.length === 0) {
    throw new Error('filePath must not be empty');
  }

  const lastSlash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const dir = lastSlash === -1 ? '' : filePath.slice(0, lastSlash + 1);
  const base = lastSlash === -1 ? filePath : filePath.slice(lastSlash + 1);

  const lastDot = base.lastIndexOf('.');
  // A dot at index 0 is a hidden file, not an extension separator.
  const hasExtension = lastDot > 0;
  const stem = hasExtension ? base.slice(0, lastDot) : base;
  const ext = hasExtension ? base.slice(lastDot) : '';

  return { dir, stem, ext };
}

/**
 * Builds the numbered candidate: `name.1.ext`, `name.2.ext`, ...
 *
 * @param {string} filePath
 * @param {number} n
 * @returns {string}
 */
export function numberedCandidate(filePath, n) {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError('n must be a positive integer');
  }
  const { dir, stem, ext } = splitPath(filePath);
  return `${dir}${stem}.${n}${ext}`;
}

/**
 * Builds a timestamped candidate: `name-YYYYMMDDHHMMSS.ext`.
 *
 * If that timestamp is already taken we append a numeric suffix, which is
 * why the timestamp format is fixed-width: it keeps lexicographic ordering
 * aligned with chronological ordering, which is useful when listing files.
 *
 * @param {string} filePath
 * @param {Date} when
 * @param {number} [n] optional numeric disambiguator
 * @returns {string}
 */
export function timestampCandidate(filePath, when, n) {
  if (!(when instanceof Date) || Number.isNaN(when.getTime())) {
    throw new TypeError('when must be a valid Date');
  }
  const { dir, stem, ext } = splitPath(filePath);
  const pad = (v) => String(v).padStart(2, '0');
  const stamp =
    String(when.getFullYear()).padStart(4, '0') +
    pad(when.getMonth() + 1) +
    pad(when.getDate()) +
    pad(when.getHours()) +
    pad(when.getMinutes()) +
    pad(when.getSeconds());
  const suffix = n === undefined ? stamp : `${stamp}-${n}`;
  return `${dir}${stem}-${suffix}${ext}`;
}

/**
 * Resolves a target path so that it does not collide with an existing file.
 *
 * Strategy (chosen and documented, not configurable):
 *   1. If the original path does not exist, return it unchanged.
 *   2. Otherwise try `name.1.ext`, `name.2.ext`, ... up to maxAttempts.
 *   3. If all numbered attempts are taken, fall back to a timestamp suffix.
 *      The timestamp is taken from the injected clock, so tests are
 *      deterministic.
 *
 * We do NOT consult the clock unless the numbered space is exhausted,
 * because a timestamped name is less predictable than a small integer
 * and we prefer predictability when it is available.
 *
 * @param {string} filePath desired path
 * @param {(p: string) => boolean} exists predicate; true if p is taken
 * @param {object} [options]
 * @param {number} [options.maxAttempts=10000]
 * @param {() => Date} [options.now] clock injection
 * @returns {string} a path for which `exists` returns false
 */
export function resolveCollision(filePath, exists, options = {}) {
  if (typeof exists !== 'function') {
    throw new TypeError('exists must be a function');
  }
  const maxAttempts = options.maxAttempts === undefined ? DEFAULT_MAX_ATTEMPTS : options.maxAttempts;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError('maxAttempts must be a positive integer');
  }
  const now = options.now === undefined ? () => new Date() : options.now;
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function');
  }

  if (!exists(filePath)) {
    return filePath;
  }

  for (let n = 1; n <= maxAttempts; n++) {
    const candidate = numberedCandidate(filePath, n);
    if (!exists(candidate)) {
      return candidate;
    }
  }

  // Numbered space exhausted; fall back to timestamps. If even a timestamp
  // collides (possible when many files are written in the same second) we
  // append an incrementing disambiguator.
  const base = timestampCandidate(filePath, now());
  if (!exists(base)) {
    return base;
  }
  for (let n = 1; ; n++) {
    const candidate = timestampCandidate(filePath, now(), n);
    if (!exists(candidate)) {
      return candidate;
    }
    if (n > maxAttempts) {
      throw new Error('unable to resolve a non-colliding path');
    }
  }
}
