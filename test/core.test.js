import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  splitPath,
  numberedCandidate,
  timestampCandidate,
  resolveCollision,
} from '../src/index.js';

/** Build an `exists` predicate from a fixed set of taken paths. */
function existsFrom(paths) {
  const set = new Set(paths);
  return (p) => set.has(p);
}

/** A clock that always returns the same instant. */
function fixedClock(iso) {
  const d = new Date(iso);
  return () => new Date(d.getTime());
}

test('splitPath separates dir, stem, and extension', () => {
  assert.deepEqual(splitPath('a/b/c.txt'), { dir: 'a/b/', stem: 'c', ext: '.txt' });
  assert.deepEqual(splitPath('c.txt'), { dir: '', stem: 'c', ext: '.txt' });
  assert.deepEqual(splitPath('archive.tar.gz'), { dir: '', stem: 'archive.tar', ext: '.gz' });
});

test('splitPath treats a leading dot as part of the name', () => {
  assert.deepEqual(splitPath('.env'), { dir: '', stem: '.env', ext: '' });
  assert.deepEqual(splitPath('dir/.gitignore'), { dir: 'dir/', stem: '.gitignore', ext: '' });
});

test('splitPath handles a path with no extension', () => {
  assert.deepEqual(splitPath('README'), { dir: '', stem: 'README', ext: '' });
});

test('splitPath rejects empty and non-string input', () => {
  assert.throws(() => splitPath(''), /must not be empty/);
  assert.throws(() => splitPath(42), /must be a string/);
});

test('numberedCandidate inserts the number before the extension', () => {
  assert.equal(numberedCandidate('photo.jpg', 1), 'photo.1.jpg');
  assert.equal(numberedCandidate('dir/photo.jpg', 2), 'dir/photo.2.jpg');
  assert.equal(numberedCandidate('README', 3), 'README.3');
});

test('numberedCandidate rejects non-positive or non-integer n', () => {
  assert.throws(() => numberedCandidate('a.txt', 0), RangeError);
  assert.throws(() => numberedCandidate('a.txt', 1.5), RangeError);
});

test('timestampCandidate formats a fixed-width UTC-local stamp', () => {
  // Date is constructed from local components to avoid timezone drift.
  const when = new Date(2024, 0, 2, 3, 4, 5);
  assert.equal(timestampCandidate('log.txt', when), 'log-20240102030405.txt');
  assert.equal(timestampCandidate('log.txt', when, 7), 'log-20240102030405-7.txt');
});

test('timestampCandidate rejects invalid dates', () => {
  assert.throws(() => timestampCandidate('a.txt', new Date('nope')), TypeError);
  assert.throws(() => timestampCandidate('a.txt', '2024-01-01'), TypeError);
});

test('resolveCollision returns the original path when free', () => {
  const exists = existsFrom([]);
  assert.equal(resolveCollision('free.txt', exists), 'free.txt');
});

test('resolveCollision appends the smallest free integer', () => {
  const exists = existsFrom(['a.txt', 'a.1.txt', 'a.2.txt']);
  assert.equal(resolveCollision('a.txt', exists), 'a.3.txt');
});

test('resolveCollision preserves directory and extension', () => {
  const exists = existsFrom(['out/report.csv']);
  assert.equal(resolveCollision('out/report.csv', exists), 'out/report.1.csv');
});

test('resolveCollision falls back to a timestamp when numbered space is exhausted', () => {
  const taken = ['a.txt', 'a.1.txt', 'a.2.txt'];
  const exists = existsFrom(taken);
  const clock = fixedClock('2024-01-02T03:04:05');
  const got = resolveCollision('a.txt', exists, {
    maxAttempts: 2,
    now: clock,
  });
  assert.equal(got, 'a-20240102030405.txt');
});

test('resolveCollision disambiguates a colliding timestamp deterministically', () => {
  const clock = fixedClock('2024-01-02T03:04:05');
  const taken = ['a.txt', 'a.1.txt', 'a-20240102030405.txt'];
  const exists = existsFrom(taken);
  const got = resolveCollision('a.txt', exists, { maxAttempts: 1, now: clock });
  assert.equal(got, 'a-20240102030405-1.txt');
});

test('resolveCollision validates its arguments', () => {
  assert.throws(() => resolveCollision('a.txt', null), TypeError);
  assert.throws(() => resolveCollision('a.txt', () => false, { maxAttempts: 0 }), RangeError);
  assert.throws(() => resolveCollision('a.txt', () => false, { now: 5 }), TypeError);
});
