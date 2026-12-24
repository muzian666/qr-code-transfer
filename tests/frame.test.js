import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ENCRYPTED_KDF_IDS,
  HEADER_LEN,
  KDF_ID,
  KDF_IDS,
  MIN_FRAME_LEN,
  PROTOCOL_VERSION,
  SUPPORTED_KDF_IDS,
  SUPPORTED_VERSIONS,
  buildFrame,
  buildHeader,
  encodeFrameText,
  nonceForIndex,
  parseFrameText,
  plainNonceForIndex,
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

test('header layout of an encrypted frame: nothing in it depends on the content or the frame position', () => {
  const nonce = Uint8Array.of(10, 11, 12, 13);
  const header = buildHeader(salt, nonce);
  assert.equal(HEADER_LEN, 25);
  assert.equal(header.length, HEADER_LEN);
  assert.equal(KDF_ID, KDF_IDS.ARGON2ID_V2, 'new encrypted frames go out with the current KDF id');
  assert.equal(PROTOCOL_VERSION, 0x02, 'new frames go out with protocol version 2');
  assert.deepEqual([...header.subarray(0, 5)], [0x51, 0x54, 0x58, 0x02, KDF_ID]); // "QTX" v2 argon2id over the canonical passphrase
  assert.equal(header[4], 0x02);
  assert.deepEqual(header.subarray(5, 21), salt);
  assert.deepEqual([...header.subarray(21, 25)], [10, 11, 12, 13]);
  assert.throws(() => buildHeader(salt.subarray(0, 8), nonce), RangeError);
  assert.throws(() => buildHeader(salt, nonce.subarray(0, 2)), RangeError);
  // Version 1 can still be built, the way an older sender did, and nothing else can.
  assert.deepEqual([...SUPPORTED_VERSIONS], [0x02, 0x01]);
  assert.equal(buildHeader(salt, nonce, KDF_ID, 0x01)[3], 0x01);
  for (const bad of [0x00, 0x03, 0x7f, 0xff, -1, 1.5, NaN]) {
    assert.throws(() => buildHeader(salt, nonce, KDF_ID, bad), RangeError, String(bad));
  }
});

test('an unencrypted frame says so, and its nonce is the frame index in the clear', () => {
  assert.equal(KDF_IDS.NONE, 0x00);
  const header = buildHeader(salt, plainNonceForIndex(5), KDF_IDS.NONE);
  assert.deepEqual([...header], [0x51, 0x54, 0x58, 0x02, 0x00, ...salt, 0, 0, 0, 5]);
  // The first version's id can still be named, for forged frames in the tests.
  assert.equal(buildHeader(salt, plainNonceForIndex(0), KDF_IDS.ARGON2ID_V1)[4], 0x01);
  // Any other id is a mistake. (None at all is not: the header then goes out encrypted, as headers do by default.)
  for (const bad of [0x03, 0x7f, 0xff, -1, 1.5, NaN]) {
    assert.throws(() => buildHeader(salt, plainNonceForIndex(0), bad), RangeError, String(bad));
  }
  assert.equal(buildHeader(salt, plainNonceForIndex(0), undefined)[4], KDF_IDS.ARGON2ID_V2);
  assert.deepEqual([...plainNonceForIndex(0)], [0, 0, 0, 0]);
  assert.deepEqual([...plainNonceForIndex(65535)], [0, 0, 0xff, 0xff]);
  assert.deepEqual([...plainNonceForIndex(0xdeadbeef)], [0xde, 0xad, 0xbe, 0xef]);
  for (const bad of [-1, 1.5, 0x100000000, NaN]) assert.throws(() => plainNonceForIndex(bad), RangeError);
});

test('text round-trips through build and parse', () => {
  const { frame, header, cipher, nonce } = makeFrame();
  const parsed = parseFrameText(encodeFrameText(frame));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.frame.version, PROTOCOL_VERSION);
  assert.equal(parsed.frame.kdfId, KDF_IDS.ARGON2ID_V2);
  assert.deepEqual(parsed.frame.salt, salt);
  assert.deepEqual(parsed.frame.nonce, nonce);
  assert.deepEqual(parsed.frame.header, header);
  assert.deepEqual(parsed.frame.body, cipher);
  assert.equal(parsed.frame.body.length, 400 - HEADER_LEN);

  // The same frame with no key: byte 4 says so, and the body comes back as it went in.
  const plain = new TextEncoder().encode('nothing is encrypted here');
  const body = new Uint8Array(400 - HEADER_LEN);
  body.set(plain);
  const clear = buildFrame(buildHeader(salt, plainNonceForIndex(1), KDF_IDS.NONE), body, 400);
  const read = parseFrameText(encodeFrameText(clear));
  assert.equal(read.frame.kdfId, KDF_IDS.NONE);
  assert.deepEqual(read.frame.body, body);
  assert.equal(new TextDecoder().decode(read.frame.body.subarray(0, plain.length)), 'nothing is encrypted here');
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
  // Both protocol versions are read, and the frame says which it is; version 0 and 3 are not.
  const versioned = (version) => {
    const copy = frame.slice();
    copy[3] = version;
    return parseFrameText(encodeFrameText(copy));
  };
  assert.equal(versioned(0x01).frame.version, 0x01, 'a frame of the first versions still parses');
  assert.equal(versioned(0x02).frame.version, 0x02);
  for (const version of [0x00, 0x03, 0x7f, 0xff]) assert.deepEqual(versioned(version), { ok: false, reason: 'unsupported-version' }, `version ${version}`);
  // Every kind this build reads, and nothing else. An unencrypted frame bumped by one is an
  // encrypted one, which is still a frame; bumped again it is not.
  const kinds = (kdfId) => {
    const copy = frame.slice();
    copy[4] = kdfId;
    return parseFrameText(encodeFrameText(copy));
  };
  for (const kdfId of [0x00, 0x01, 0x02]) assert.equal(kinds(kdfId).ok, true, `id ${kdfId}`);
  for (const kdfId of [0x03, 0x04, 0x7f, 0xff]) assert.deepEqual(kinds(kdfId), { ok: false, reason: 'unsupported-kdf' }, `id ${kdfId}`);
  assert.deepEqual([...SUPPORTED_KDF_IDS].sort(), [0, 1, 2]);
  assert.deepEqual([...ENCRYPTED_KDF_IDS].sort(), [1, 2]);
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
    assert.equal(parsed.frame.body.length, length - HEADER_LEN);
  }
  assert.deepEqual(parseFrameText(cutTo(MIN_FRAME_LEN - 1)), { ok: false, reason: 'foreign' });
  assert.deepEqual(parseFrameText(cutTo(30)), { ok: false, reason: 'foreign' });
});
