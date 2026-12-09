import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  HEADER_LEN,
  KDF_ID,
  KDF_IDS,
  MIN_FRAME_LEN,
  buildFrame,
  buildHeader,
  encodeFrameText,
  nonceForIndex,
  parseFrameText,
} from '../web/assets/js/protocol/frame.js';
import { base45Encode } from '../web/assets/js/util/base45.js';
import { randomBytes } from '../web/assets/js/util/bytes.js';

const salt = randomBytes(16);
const mask = randomBytes(4);

const word = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);

/** A frame that fills `frameLength` bytes with nothing but a header and a ciphertext. */
function makeFrame(frameLength = 400) {
  const nonce = nonceForIndex(7, mask);
  const cipher = randomBytes(frameLength - HEADER_LEN);
  const header = buildHeader(salt, nonce);
  return { frame: buildFrame(header, cipher, frameLength), header, cipher, nonce };
}

test('nonce is a one-to-one scrambling of the frame index under the mask', () => {
  const zero = new Uint8Array(4);
  const fixed = Uint8Array.of(1, 2, 3, 4);
  // Pinned: computed with a separate implementation of the same five steps.
  assert.deepEqual([...nonceForIndex(0, zero)], [0, 0, 0, 0]);
  assert.equal(word(nonceForIndex(1, zero)), 0x86d2fa73);
  assert.equal(word(nonceForIndex(0xdeadbeef, zero)), 0x2a2acaf2);
  assert.equal(word(nonceForIndex(0x0a0b0c0d, fixed)), 0xe0aeafb7);

  // One-to-one over the whole range of frame indices, so no IV is ever used for two frames.
  const anyMask = randomBytes(4);
  const all = new Set(Array.from({ length: 65535 }, (_, i) => word(nonceForIndex(i, anyMask))));
  assert.equal(all.size, 65535);

  // Neighbouring frames are far apart. Under a bare XOR with the mask, the nonces of
  // frames 0 to 9 would all fall inside one block of sixteen.
  const chosen = Uint8Array.of(0xcd, 0x3a, 0x3c, 0x40);
  const ten = Array.from({ length: 10 }, (_, i) => word(nonceForIndex(i, chosen)));
  assert.ok(Math.max(...ten) - Math.min(...ten) > 0x10000000);

  for (const bad of [-1, 1.5, 0x100000000, NaN]) assert.throws(() => nonceForIndex(bad, fixed), RangeError);
  assert.throws(() => nonceForIndex(1, fixed.subarray(0, 3)), RangeError);
});

test('header layout: nothing in it depends on the content or the frame position', () => {
  const nonce = Uint8Array.of(10, 11, 12, 13);
  const header = buildHeader(salt, nonce);
  assert.equal(HEADER_LEN, 25);
  assert.equal(header.length, HEADER_LEN);
  assert.equal(KDF_ID, KDF_IDS.ARGON2ID_V2, 'new frames go out with the current KDF id');
  assert.deepEqual([...header.subarray(0, 5)], [0x51, 0x54, 0x58, 0x01, KDF_ID]); // "QTX" v1 argon2id over the canonical passphrase
  assert.equal(header[4], 0x02);
  assert.deepEqual(header.subarray(5, 21), salt);
  assert.deepEqual([...header.subarray(21, 25)], [10, 11, 12, 13]);
  assert.throws(() => buildHeader(salt.subarray(0, 8), nonce), RangeError);
  assert.throws(() => buildHeader(salt, nonce.subarray(0, 2)), RangeError);
});

test('text round-trips through build and parse', () => {
  const { frame, header, cipher, nonce } = makeFrame();
  const parsed = parseFrameText(encodeFrameText(frame));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.frame.salt, salt);
  assert.deepEqual(parsed.frame.nonce, nonce);
  assert.deepEqual(parsed.frame.header, header);
  assert.deepEqual(parsed.frame.cipher, cipher);
  assert.equal(parsed.frame.cipher.length, 400 - HEADER_LEN);
});

test('a frame is exactly as long as the QR capacity', () => {
  const header = buildHeader(salt, nonceForIndex(0, mask));
  assert.equal(buildFrame(header, randomBytes(207 - HEADER_LEN), 207).length, 207);
  // A ciphertext that falls short is not padded, and one that is too long is not cut.
  assert.throws(() => buildFrame(header, randomBytes(206 - HEADER_LEN), 207), RangeError);
  assert.throws(() => buildFrame(header, randomBytes(208 - HEADER_LEN), 207), RangeError);
  assert.throws(() => buildFrame(header.subarray(0, 24), randomBytes(207 - HEADER_LEN), 207), RangeError);
});

test('foreign QR codes are ignored quietly', () => {
  for (const text of [
    'https://example.com/path?x=1',
    'HELLO WORLD',
    '1234567890',
    '',
    'A',
    base45Encode(randomBytes(10)),
    base45Encode(new TextEncoder().encode('QTX')),
    base45Encode(Uint8Array.of(0x51, 0x54, 0x58, 0x01, 0x01)), // a header with no room for a tag
    base45Encode(randomBytes(MIN_FRAME_LEN - 1)),
  ]) {
    assert.deepEqual(parseFrameText(text), { ok: false, reason: 'foreign' }, JSON.stringify(text));
  }
});

test('a newer protocol version or unknown KDF is reported, not parsed', () => {
  const { frame } = makeFrame();
  const bump = (offset) => {
    const copy = frame.slice();
    copy[offset] += 1;
    return encodeFrameText(copy);
  };
  assert.deepEqual(parseFrameText(bump(3)), { ok: false, reason: 'unsupported-version' });
  assert.deepEqual(parseFrameText(bump(4)), { ok: false, reason: 'unsupported-kdf' });
  // The salt, the nonce and the ciphertext are opaque fields: changing them still parses.
  for (const offset of [5, 12, 21, 24, 25, HEADER_LEN + 10, frame.length - 1]) {
    assert.equal(parseFrameText(bump(offset)).ok, true, `offset ${offset}`);
  }
});

test('a frame cut anywhere still parses, and is left to the AEAD to refuse', () => {
  const { frame } = makeFrame();
  const cutTo = (length) => encodeFrameText(frame.subarray(0, length));
  for (const length of [399, 380, 300, 91, MIN_FRAME_LEN]) {
    const parsed = parseFrameText(cutTo(length));
    assert.equal(parsed.ok, true, `length ${length}`);
    assert.equal(parsed.frame.cipher.length, length - HEADER_LEN);
  }
  assert.deepEqual(parseFrameText(cutTo(MIN_FRAME_LEN - 1)), { ok: false, reason: 'foreign' });
  assert.deepEqual(parseFrameText(cutTo(30)), { ok: false, reason: 'foreign' });
});
