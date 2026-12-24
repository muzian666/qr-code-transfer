/**
 * The staging area ("暂留区"): what has been received and can still be
 * forwarded. It is the relay point of a hop, for example from an online
 * computer to a phone and on to the controlled machine.
 *
 * Everything is held in memory as bytes. Nothing is serialised, cached or
 * written anywhere, and removing an item zeroes its buffer.
 */

import { bytesToHex, randomBytes, wipe } from '../util/bytes.js';

export const STAGING_LIMITS = Object.freeze({ maxItems: 20, maxBytes: 256 * 1024 * 1024 });

export class StagingFullError extends Error {
  constructor() {
    super('staging area is full');
    this.name = 'StagingFullError';
  }
}

function randomId() {
  return bytesToHex(randomBytes(8));
}

export class StagingStore {
  constructor({ limits = STAGING_LIMITS, now = Date.now } = {}) {
    this._limits = limits;
    this._now = now;
    this._items = new Map();
    this._pins = new Map();
    /** Bytes of items removed while a sender was still reading them. */
    this._detached = new Map();
    this._listeners = new Set();
  }

  /**
   * Takes ownership of `bytes`. The caller must not keep or wipe them.
   * `encrypted` says whether a passphrase protected what arrived: false means
   * the frames were in the clear, and anyone could have made them.
   * `fingerprint` is what the check code is read from on the sending screen;
   * `legacyCheck` says the sender was on protocol version 1 and showed the
   * plain content hash.
   * Returns the stored entry.
   */
  add({ kind, name, bytes, sha256, fingerprint = sha256, legacyCheck = false, verified = false, encrypted = true }) {
    if (this._items.size >= this._limits.maxItems || this.totalBytes() + bytes.length > this._limits.maxBytes) {
      throw new StagingFullError();
    }
    const entry = Object.freeze({
      id: randomId(),
      kind,
      name,
      bytes,
      size: bytes.length,
      sha256,
      fingerprint,
      legacyCheck,
      verified,
      encrypted,
      addedAt: this._now(),
    });
    this._items.set(entry.id, entry);
    this._notify();
    return entry;
  }

  get(id) {
    return this._items.get(id) ?? null;
  }

  /** Newest first. */
  list() {
    return [...this._items.values()].reverse();
  }

  count() {
    return this._items.size;
  }

  totalBytes() {
    let total = 0;
    for (const entry of this._items.values()) total += entry.size;
    return total;
  }

  /**
   * Records that the user compared the checksum with the sending side.
   * Returns the item as it is stored now, or null when there is none.
   */
  markVerified(id) {
    const entry = this._items.get(id);
    if (!entry) return null;
    if (entry.verified) return entry;
    const updated = Object.freeze({ ...entry, verified: true });
    this._items.set(id, updated);
    this._notify();
    return updated;
  }

  /**
   * Pins an item's bytes while a sender session is reading them, so that
   * removing the item meanwhile does not zero the buffer under it.
   */
  pin(id) {
    this._pins.set(id, (this._pins.get(id) ?? 0) + 1);
  }

  unpin(id) {
    if (!this._pins.has(id)) return;
    const left = this._pins.get(id) - 1;
    if (left > 0) {
      this._pins.set(id, left);
      return;
    }
    this._pins.delete(id);
    // An item removed while it was pinned is zeroed once nobody reads it.
    const detached = this._detached.get(id);
    if (detached) {
      wipe(detached);
      this._detached.delete(id);
    }
  }

  remove(id) {
    const entry = this._items.get(id);
    if (!entry) return;
    this._items.delete(id);
    this._release(entry);
    this._notify();
  }

  clear() {
    for (const entry of this._items.values()) this._release(entry);
    this._items.clear();
    this._notify();
  }

  /** Zeroes an item's bytes, unless a sender session is still reading them. */
  _release(entry) {
    if (this._pins.has(entry.id)) this._detached.set(entry.id, entry.bytes);
    else wipe(entry.bytes);
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _notify() {
    for (const listener of this._listeners) listener(this);
  }
}
