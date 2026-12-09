import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ENCRYPTED_HEADER_LEN,
  HASH_LEN,
  KIND,
  MAX_CHUNK_BYTES,
  ProtocolError,
  dataPlaintextLength,
  decodePlaintext,
  encodeData,
  encodeManifest,
  encodeName,
  manifestPlaintextLength,
  sanitizeName,
} from '../web/assets/js/protocol/message.js';
import { randomBytes, utf8Decode, utf8Encode } from '../web/assets/js/util/bytes.js';

const HASH = randomBytes(HASH_LEN);
const NAME = '报表.xlsx';
/** A frame's plaintext: room for the fields, and for padding after them. */
const BLOCK = 600;

function manifest(overrides = {}) {
  return encodeManifest({
    count: 4,
    kind: KIND.FILE,
    nameBytes: utf8Encode(NAME),
    size: 5000,
    hash: HASH,
    lead: randomBytes(300),
    plaintextLength: BLOCK,
    ...overrides,
  });
}

function rejects(plain, code) {
  assert.throws(() => decodePlaintext(plain), (e) => e instanceof ProtocolError && e.code === code);
}

test('manifest round-trips', () => {
  const lead = randomBytes(300);
  const decoded = decodePlaintext(manifest({ lead }));
  assert.equal(decoded.index, 0);
  assert.equal(decoded.count, 4);
  assert.equal(decoded.type, 0);
  assert.equal(decoded.manifest.kind, KIND.FILE);
  assert.equal(utf8Decode(decoded.manifest.nameBytes), NAME);
  assert.equal(decoded.manifest.size, 5000);
  assert.equal(decoded.manifest.hashAlg, 1);
  assert.deepEqual(decoded.manifest.hash, HASH);
  assert.deepEqual(decoded.lead, lead);
  assert.equal(decoded.lead.length, 300, 'the padding after the lead is not part of it');
});

test('data frame round-trips', () => {
  const chunk = randomBytes(597);
  const decoded = decodePlaintext(encodeData({ index: 17, count: 40, chunk, plaintextLength: 605 }));
  assert.equal(decoded.index, 17);
  assert.equal(decoded.count, 40);
  assert.equal(decoded.type, 1);
  assert.deepEqual(decoded.chunk, chunk);
});

test('what the fields leave over is zero padding, fixed, so a frame never shows how full it is', () => {
  const block = 400;
  const fields = { count: 3, kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: 5, hash: HASH, lead: new Uint8Array(5) };
  const a = encodeManifest({ ...fields, plaintextLength: block });
  const b = encodeManifest({ ...fields, plaintextLength: block });
  const end = manifestPlaintextLength(0, 5);
  assert.equal(a.length, block);
  // The same frame encrypts to the same bytes every time, as it must under a nonce that is used again.
  assert.deepEqual(a, b, 'the same content gives the same plaintext');
  assert.deepEqual([...a.subarray(end)], new Array(block - end).fill(0), 'and nothing but zero padding after the fields');

  // A frame that is almost full and one that holds a single byte are the same length.
  const full = encodeData({ index: 1, count: 2, chunk: randomBytes(block - dataPlaintextLength(0)), plaintextLength: block });
  const sparse = encodeData({ index: 1, count: 2, chunk: new Uint8Array(1), plaintextLength: block });
  assert.equal(full.length, sparse.length);
  assert.equal(decodePlaintext(full).chunk.length, block - dataPlaintextLength(0));
  assert.equal(decodePlaintext(sparse).chunk.length, 1);

  // Padding that is not zero is not the one valid encoding of a frame.
  const padded = encodeData({ index: 1, count: 2, chunk: new Uint8Array(1), plaintextLength: block });
  padded[block - 1] = 1;
  rejects(padded, 'bad-padding');
  const paddedManifest = encodeManifest({ ...fields, plaintextLength: block });
  paddedManifest[block - 1] = 0xff;
  rejects(paddedManifest, 'bad-padding');
});

test('content that does not fit in its frame is refused', () => {
  const fields = { count: 1, kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: 300, hash: HASH };
  assert.throws(() => encodeManifest({ ...fields, lead: randomBytes(300), plaintextLength: manifestPlaintextLength(0, 300) - 1 }), RangeError);
  assert.throws(() => encodeData({ index: 1, count: 2, chunk: randomBytes(10), plaintextLength: dataPlaintextLength(10) - 1 }), RangeError);
  assert.equal(encodeData({ index: 1, count: 2, chunk: randomBytes(10), plaintextLength: dataPlaintextLength(10) }).length, 17, 'an exact fit is fine');
});

test('sizes above 32 bits are encoded exactly', () => {
  const size = 5 * 4294967296 + 123456789;
  assert.equal(decodePlaintext(manifest({ size })).manifest.size, size);
});

test('malformed manifests are rejected', () => {
  rejects(new Uint8Array(4), 'truncated');
  rejects(Uint8Array.of(0, 0, 0, 1, 0), 'truncated'); // header only
  rejects(Uint8Array.of(0, 0, 0, 0, 0), 'bad-index'); // count 0

  // Offsets inside a manifest built by manifest(); the padding at the end does not move them.
  const base = manifest();
  const hashAlgAt = 7 + base[6] + 8;
  const leadLenAt = 7 + base[6] + 8 + 2 + HASH_LEN;

  const bad = (mutate) => {
    const plain = manifest();
    mutate(plain, new DataView(plain.buffer));
    return plain;
  };
  rejects(bad((p) => { p[2] = 0; p[3] = 0; }), 'bad-index'); // count 0
  rejects(bad((p, v) => v.setUint16(0, 4)), 'bad-index'); // index == count
  rejects(bad((p, v) => v.setUint16(0, 1)), 'misplaced-manifest'); // manifest at index 1
  rejects(bad((p) => { p[4] = 1; }), 'misplaced-data'); // data at index 0
  rejects(bad((p) => { p[4] = 2; }), 'bad-type');
  rejects(bad((p) => { p[5] = 3; }), 'bad-kind');
  rejects(bad((p) => { p[hashAlgAt] = 2; }), 'bad-hash'); // unknown hash algorithm
  rejects(bad((p) => { p[hashAlgAt + 1] = 31; }), 'bad-hash'); // wrong hash length
  rejects(bad((p, v) => v.setUint16(leadLenAt, 1000)), 'truncated'); // lead longer than the frame
  rejects(bad((p, v) => v.setUint16(leadLenAt, 200)), 'bad-padding'); // a shorter lead leaves content bytes where padding must be
  rejects(manifest({ size: 100 }), 'lead-too-long'); // a 300-byte lead cannot belong to a 100-byte content
  rejects(base.subarray(0, manifestPlaintextLength(base[6], 300) - 1), 'truncated'); // cut inside the lead
  // A name that overruns its fields shifts everything after it; whatever check fires, it is refused.
  assert.throws(() => decodePlaintext(bad((p) => { p[6] = 250; })), ProtocolError);
});

test('malformed data frames are rejected', () => {
  const plain = encodeData({ index: 2, count: 3, chunk: randomBytes(50), plaintextLength: 64 });
  const view = new DataView(plain.buffer);
  const withLength = (n) => {
    view.setUint16(5, n);
    return plain;
  };
  rejects(withLength(0), 'bad-chunk-length');
  rejects(withLength(MAX_CHUNK_BYTES + 1), 'bad-chunk-length');
  rejects(withLength(58), 'truncated'); // would end past the frame
  rejects(withLength(49), 'bad-padding'); // a shorter chunk leaves a content byte where padding must be
  rejects(encodeData({ index: 2, count: 3, chunk: randomBytes(50), plaintextLength: 64 }).subarray(0, 12), 'truncated');
  assert.throws(() => encodeData({ index: 1, count: 2, chunk: new Uint8Array(0), plaintextLength: 64 }), RangeError);
  assert.throws(() => encodeData({ index: 1, count: 2, chunk: new Uint8Array(MAX_CHUNK_BYTES + 1), plaintextLength: 5000 }), RangeError);
  assert.throws(() => encodeData({ index: 1, count: 2, chunk: new Uint8Array(5) }), RangeError, 'the frame size is required');
  rejects(encodeData({ index: 0, count: 2, chunk: new Uint8Array(5), plaintextLength: 64 }), 'misplaced-data');
  rejects(encodeData({ index: 5, count: 2, chunk: new Uint8Array(5), plaintextLength: 64 }), 'bad-index');
});

test('names from the wire are made safe for display and download', () => {
  const clean = (raw) => sanitizeName(utf8Encode(raw));
  assert.equal(clean('../../etc/passwd'), '_.._etc_passwd');
  assert.equal(clean('..\\..\\win\\system32\\config'), '_.._win_system32_config');
  assert.equal(clean('.hidden'), 'hidden');
  assert.equal(clean('  spaced  name  '), 'spaced  name');
  assert.equal(clean('invoice\u0000\u001f\u007f.pdf'), 'invoice.pdf');
  assert.equal(clean('report\u202Efdp.exe'), 'reportfdp.exe'); // right-to-left override stripped
  assert.equal(clean('report\u200E.pdf'), 'report.pdf');
  assert.equal(clean('a/b'), 'a_b');
  assert.equal(clean(''), '');
  assert.equal(clean('   '), '');
  assert.equal(clean('. . .'), '');
  assert.equal(clean('. . report.pdf'), 'report.pdf');
  assert.equal(Array.from(clean('长'.repeat(500))).length, 120);
  assert.equal(clean('交易名称.xlsx'), '交易名称.xlsx');
  assert.throws(() => sanitizeName(Uint8Array.of(0xff, 0xfe, 0xfd)), ProtocolError);
  assert.throws(() => sanitizeName(Uint8Array.of(0xe4, 0xbd)), ProtocolError); // cut inside a character
});

test('names the sender puts on the wire are bounded, valid UTF-8', () => {
  const bytes = encodeName('../' + '很长的文件名'.repeat(100) + '.pdf', 60);
  assert.ok(bytes.length > 0 && bytes.length <= 60);
  assert.ok(bytes.length + 3 > 60, 'cut on a character boundary: one more character would not fit');
  assert.ok(utf8Decode(bytes).startsWith('_很长'));
  assert.equal(utf8Decode(encodeName('anything', 5)), 'anyth');
  assert.equal(utf8Decode(encodeName('.bashrc', 60)), 'bashrc');
  assert.ok(encodeName('\ud800', 60).length > 0); // lone surrogate never produces invalid UTF-8
});
