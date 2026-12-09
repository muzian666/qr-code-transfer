/**
 * The staging area: what has been received, and can still be forwarded.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { StagingFullError, StagingStore, STAGING_LIMITS } from '../web/assets/js/core/staging.js';
import { KIND } from '../web/assets/js/protocol/message.js';

const zeroed = (bytes) => bytes.every((byte) => byte === 0);

/** A received file of `length` bytes, filled with `fill`. */
function received(name, length = 16, fill = 1) {
  return { kind: KIND.FILE, name, bytes: new Uint8Array(length).fill(fill), sha256: 'ab'.repeat(32) };
}

test('items are held as given, newest first, and none of them can be changed by accident', () => {
  let now = 1_000;
  const store = new StagingStore({ now: () => now });
  const bytes = new Uint8Array([1, 2, 3]);

  now = 1_001;
  const first = store.add({ kind: KIND.FILE, name: 'a.txt', bytes, sha256: 'cd'.repeat(32) });
  assert.equal(Object.isFrozen(first), true);
  assert.match(first.id, /^[0-9a-f]{16}$/);
  assert.equal(first.kind, KIND.FILE);
  assert.equal(first.name, 'a.txt');
  assert.equal(first.sha256, 'cd'.repeat(32));
  assert.equal(first.size, 3);
  assert.equal(first.verified, false, 'a checksum is not confirmed until the user says so');
  assert.equal(first.addedAt, 1_001);
  assert.equal(first.bytes, bytes, 'the store takes over the very buffer it was given');

  now = 1_002;
  const second = store.add({ ...received('b.txt', 5, 7), kind: KIND.TEXT, name: '', verified: true });
  assert.equal(second.verified, true);
  assert.equal(second.addedAt, 1_002);
  assert.deepEqual(store.list().map((entry) => entry.id), [second.id, first.id], 'newest first');
  assert.equal(store.count(), 2);
  assert.equal(store.totalBytes(), 8);
  assert.equal(store.get(first.id), first);
  assert.equal(store.get('no such item'), null);

  // Every item gets its own id.
  const ids = new Set();
  for (let i = 0; i < STAGING_LIMITS.maxItems - 2; i += 1) ids.add(store.add(received(`f${i}`)).id);
  assert.equal(ids.size, STAGING_LIMITS.maxItems - 2);
});

test('a removed item has its buffer zeroed, and the others are left alone', () => {
  const store = new StagingStore();
  const first = store.add(received('a', 8, 1));
  const second = store.add(received('b', 8, 2));

  store.remove(first.id);
  assert.equal(store.get(first.id), null);
  assert.ok(zeroed(first.bytes), 'the buffer is zeroed');
  assert.equal(second.bytes.every((byte) => byte === 2), true, 'the other item is untouched');
  assert.equal(store.totalBytes(), 8);

  store.remove(first.id);
  store.remove('no such item');

  store.clear();
  assert.equal(store.count(), 0);
  assert.ok(zeroed(second.bytes));
  store.clear();
  assert.equal(store.count(), 0);
});

test('the limits stop the area from growing without end', () => {
  assert.deepEqual({ ...STAGING_LIMITS }, { maxItems: 20, maxBytes: 256 * 1024 * 1024 });
  const store = new StagingStore({ limits: { maxItems: 2, maxBytes: 20 } });
  store.add(received('a', 8, 1));
  assert.throws(() => store.add(received('too big', 13, 2)), StagingFullError, 'over the byte limit');
  assert.equal(store.count(), 1, 'a refused item is not kept');
  store.add(received('b', 12, 2));
  assert.equal(store.totalBytes(), 20, 'right at the limit is fine');
  assert.throws(() => store.add(received('c', 1, 3)), StagingFullError, 'over the item limit');
  assert.equal(store.count(), 2);

  const tiny = new StagingStore({ limits: { maxItems: 20, maxBytes: 10 } });
  assert.throws(() => tiny.add(received('x', 11)), StagingFullError, 'an item larger than the whole area');
  assert.equal(tiny.count(), 0);
});

test('an item removed while a sender still reads it is zeroed when the last reader lets go', () => {
  const store = new StagingStore();
  const entry = store.add(received('a', 8, 1));
  store.pin(entry.id);
  store.pin(entry.id);

  store.remove(entry.id);
  assert.equal(store.count(), 0, 'gone from the area');
  assert.equal(zeroed(entry.bytes), false, 'but the buffer lives on under the reader');
  store.unpin(entry.id);
  assert.equal(zeroed(entry.bytes), false, 'a second reader still holds it');
  store.unpin(entry.id);
  assert.ok(zeroed(entry.bytes), 'zeroed once nobody does');

  // Clearing the area respects a pin in the same way.
  const other = store.add(received('b', 8, 2));
  store.pin(other.id);
  store.clear();
  assert.equal(zeroed(other.bytes), false);
  store.unpin(other.id);
  assert.ok(zeroed(other.bytes));

  // Pins on items that do not exist are harmless.
  store.pin('no such item');
  store.unpin('no such item');
  store.unpin('never pinned');
  assert.equal(store.count(), 0);

  // A pinned item stays in the area, to be read.
  const third = store.add(received('c', 8, 3));
  store.pin(third.id);
  assert.equal(store.get(third.id), third);
  store.unpin(third.id);
  assert.equal(store.get(third.id), third, 'unpinning is not removing');
});

test('listeners hear every change until they stop listening', () => {
  const store = new StagingStore();
  const heard = [];
  const stop = store.subscribe((area) => heard.push([area.count(), area.totalBytes()]));

  const entry = store.add(received('a', 4, 1));
  const verified = store.markVerified(entry.id);
  assert.equal(verified.verified, true);
  assert.equal(verified.bytes, entry.bytes, 'the very buffer is kept');
  assert.notEqual(verified, entry, 'the item itself is replaced, being frozen');
  assert.equal(store.markVerified(entry.id), verified, 'confirming twice changes nothing');
  assert.equal(store.markVerified('no such item'), null);
  store.remove(entry.id);
  assert.deepEqual(heard, [
    [1, 4],
    [1, 4],
    [0, 0],
  ]);

  stop();
  stop();
  store.add(received('b', 4, 2));
  assert.equal(heard.length, 3, 'no longer listening');
});
