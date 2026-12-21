import assert from 'node:assert/strict';
import { test } from 'node:test';

import { qrcode } from '../web/vendor/qrcode.mjs';
import {
  CapacityError,
  DATA_CODEWORDS,
  ECC_LEVELS,
  MAX_FRAMES,
  MIN_CHUNK_BYTES,
  SIZE_PRESETS,
  alphanumericChars,
  frameCapacity,
  planTransfer,
  presetById,
} from '../web/assets/js/qr/capacity.js';
import { HEADER_LEN, TAG_LEN } from '../web/assets/js/protocol/frame.js';
import { encodeName, manifestPlaintextLength } from '../web/assets/js/protocol/message.js';
import { base45EncodedLength, base45Encode } from '../web/assets/js/util/base45.js';
import { randomBytes, utf8Decode } from '../web/assets/js/util/bytes.js';

/** Builds a QR code and returns its module count (version * 4 + 17). Throws on overflow. */
function modulesFor(version, ecc, text) {
  const qr = qrcode(version, ecc);
  qr.addData(text, 'Alphanumeric');
  qr.make();
  return qr.getModuleCount();
}

test('the capacity table matches the vendored encoder for all 160 combinations', () => {
  assert.equal(DATA_CODEWORDS.length, 41);
  for (let version = 1; version <= 40; version += 1) {
    for (const ecc of ECC_LEVELS) {
      const chars = alphanumericChars(version, ecc);
      assert.doesNotThrow(() => modulesFor(version, ecc, 'A'.repeat(chars)), `v${version}-${ecc}: ${chars} must fit`);
      assert.throws(() => modulesFor(version, ecc, 'A'.repeat(chars + 1)), `v${version}-${ecc}: ${chars + 1} must not fit`);
    }
  }
});

test('known capacities', () => {
  assert.equal(alphanumericChars(1, 'L'), 25);
  assert.equal(alphanumericChars(40, 'L'), 4296);
  assert.equal(alphanumericChars(40, 'M'), 3391);
  assert.equal(frameCapacity(40, 'M').frameBytes, 2260);
  assert.equal(frameCapacity(20, 'M').frameBytes, 646);
});

test('a full frame encodes to exactly the preset version', () => {
  for (const preset of SIZE_PRESETS) {
    for (const ecc of ECC_LEVELS) {
      const cap = frameCapacity(preset.version, ecc);
      const text = base45Encode(randomBytes(cap.frameBytes));
      assert.ok(text.length <= cap.chars, `v${preset.version}-${ecc} must fit`);
      assert.ok(base45EncodedLength(cap.frameBytes + 1) > cap.chars, `v${preset.version}-${ecc}: no more bytes fit`);
      assert.equal(modulesFor(0, ecc, text), cap.modules, `v${preset.version}-${ecc}`);
    }
  }
});

test('capacity accounts for the protocol overhead', () => {
  const cap = frameCapacity(20, 'M');
  assert.equal(cap.plaintextBytes, cap.frameBytes - HEADER_LEN - TAG_LEN);
  assert.ok(cap.plaintextBytes > manifestPlaintextLength(0, 0) + MIN_CHUNK_BYTES);
  assert.ok(cap.chunkBytes <= cap.plaintextBytes);
  assert.throws(() => frameCapacity(0, 'M'), RangeError);
  assert.throws(() => frameCapacity(41, 'M'), RangeError);

  // Without a key there is no tag to carry, so the same code holds that much more.
  const clear = frameCapacity(20, 'M', { encrypted: false });
  assert.equal(clear.encrypted, false);
  assert.equal(cap.encrypted, true, 'frames are encrypted unless it says otherwise');
  assert.equal(clear.frameBytes, cap.frameBytes);
  assert.equal(clear.plaintextBytes, cap.plaintextBytes + TAG_LEN);
  for (const preset of SIZE_PRESETS) {
    for (const ecc of ECC_LEVELS) {
      assert.equal(frameCapacity(preset.version, ecc, { encrypted: false }).plaintextBytes, frameCapacity(preset.version, ecc).plaintextBytes + TAG_LEN);
    }
  }
});

test('presets are distinct and in rising order, with a valid default', () => {
  const versions = SIZE_PRESETS.map((p) => p.version);
  assert.deepEqual(versions, [...versions].sort((a, b) => a - b));
  assert.equal(new Set(versions).size, versions.length);
  assert.equal(new Set(SIZE_PRESETS.map((p) => p.id)).size, SIZE_PRESETS.length);
  assert.ok(presetById('m'));
  assert.ok(presetById('no-such-id'));
});

test('short content is a single frame', () => {
  const cap = frameCapacity(20, 'M');
  const plan = planTransfer(1, cap, 0);
  assert.equal(plan.count, 1);
  assert.equal(plan.chunkSize, 1);
  const full = planTransfer(cap.plaintextBytes - manifestPlaintextLength(0, 0), cap, 0);
  assert.equal(full.count, 1);
});

test('chunks reassemble to the original content', () => {
  const cap = frameCapacity(15, 'M');
  for (const size of [1, 7, 300, 351, 352, 700, 5000, 12345]) {
    const plan = planTransfer(size, cap, 10);
    const assembled = [];
    for (let i = 0; i < plan.count; i += 1) {
      assembled.push(Math.max(0, Math.min(plan.chunkSize, size - i * plan.chunkSize)));
    }
    assert.equal(assembled.reduce((a, b) => a + b, 0), size, `size ${size}`);
    assert.ok(assembled.every((n) => n > 0 && n <= plan.chunkSize && n <= cap.chunkBytes), `size ${size}`);
    assert.equal(plan.count, 1 + Math.ceil(Math.max(0, size - plan.chunkSize) / plan.chunkSize));
  }
});

test('content that needs too many frames is refused', () => {
  const cap = frameCapacity(10, 'M');
  const maxChunk = cap.plaintextBytes - manifestPlaintextLength(0, 0);
  assert.throws(() => planTransfer(maxChunk * MAX_FRAMES + 1, cap, 0), (e) => e instanceof CapacityError && e.code === 'TOO_LARGE');
  assert.doesNotThrow(() => planTransfer(maxChunk * (MAX_FRAMES - 1), cap, 0));
});

test('a long name that leaves no room for data is refused', () => {
  const cap = frameCapacity(10, 'M');
  assert.throws(() => planTransfer(1000, cap, 255), (e) => e instanceof CapacityError && e.code === 'FRAME_TOO_SMALL');
  assert.throws(() => planTransfer(0, cap, 0), RangeError);
  assert.throws(() => planTransfer(-1, cap, 0), RangeError);
});

test('a CJK-heavy name is cut on a character boundary and still leaves room for data', () => {
  const cap = frameCapacity(10, 'M');
  const maxName = cap.plaintextBytes - manifestPlaintextLength(0, 0) - MIN_CHUNK_BYTES;
  const name = '交易名称报告';
  const bytes = encodeName(name, maxName);
  assert.ok(bytes.length <= maxName);
  assert.ok(name.startsWith(utf8Decode(bytes)), 'the kept name is a prefix of the original');
  const plan = planTransfer(5000, cap, bytes.length);
  assert.ok(plan.chunkSize >= MIN_CHUNK_BYTES);
});
