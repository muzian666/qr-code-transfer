/**
 * The check code: the number a person compares between the two screens. It is
 * rebuilt here from the written rule with nothing but OpenSSL's SHA-256, and
 * pinned, so that another implementation can be held to it.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { CHECK_CODE_CHARS, checkCodeHex } from '../web/assets/js/protocol/checkcode.js';
import { KIND } from '../web/assets/js/protocol/message.js';
import { utf8Encode } from '../web/assets/js/util/bytes.js';

const content = Buffer.from('interop test vector', 'utf8');
const sha = (bytes) => new Uint8Array(createHash('sha256').update(bytes).digest());
const contentHash = sha(content);

/** The rule as docs/SECURITY.md writes it: SHA-256 over a label, type, length, name length, name and the content hash. */
function written(kind, name, size = content.length) {
  const head = Buffer.alloc(11);
  head[0] = kind;
  head.writeBigUInt64BE(BigInt(size), 1);
  head.writeUInt16BE(name.length, 9);
  return createHash('sha256')
    .update(Buffer.concat([Buffer.from('QRT check code v2'), head, name, Buffer.from(contentHash)]))
    .digest('hex');
}

test('the check code is a SHA-256 over the type, the length, the name and the content hash, in a fixed layout', async () => {
  const text = await checkCodeHex({ kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: content.length, contentHash });
  assert.equal(text, written(KIND.TEXT, Buffer.alloc(0)));
  // Pinned: the vector of the security documentation.
  assert.equal(text, 'f702bd830a60c09dcc29fc6b6631e9d13724114e575af49433269ea55dfe9a23');

  const file = await checkCodeHex({ kind: KIND.FILE, nameBytes: utf8Encode('manual.bin'), size: content.length, contentHash });
  assert.equal(file, written(KIND.FILE, Buffer.from('manual.bin')));
  assert.equal(file, 'bcd1a691f8a238f59ff79adfd6a27e7d89f181cf83f1bca2b64538cd754bd64c');

  // A text has no name, whatever a frame put there: the page shows none for it.
  assert.equal(await checkCodeHex({ kind: KIND.TEXT, nameBytes: utf8Encode('anything at all'), size: content.length, contentHash }), text);
  // A name is taken as it travels, bytes and all.
  assert.equal(await checkCodeHex({ kind: KIND.FILE, nameBytes: utf8Encode('手动.bin'), size: content.length, contentHash }), written(KIND.FILE, Buffer.from('手动.bin')));
});

test('every field counts, and lengths above 32 bits are encoded exactly', async () => {
  const base = { kind: KIND.FILE, nameBytes: utf8Encode('ledger.csv'), size: 3000, contentHash };
  const code = await checkCodeHex(base);
  for (const changed of [
    { kind: KIND.TEXT, nameBytes: new Uint8Array(0) },
    { nameBytes: utf8Encode('invoice.csv') },
    { size: 3001 },
    { contentHash: sha(Buffer.from('something else')) },
  ]) {
    assert.notEqual(await checkCodeHex({ ...base, ...changed }), code);
  }
  const big = 2 ** 40 + 7;
  assert.equal(await checkCodeHex({ kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: big, contentHash }), written(KIND.TEXT, Buffer.alloc(0), big));
  // Zero is a length too.
  assert.equal(await checkCodeHex({ kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: 0, contentHash }), written(KIND.TEXT, Buffer.alloc(0), 0));
});

test('bad input is refused rather than hashed into something that looks like a code', async () => {
  const good = { kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: 1, contentHash };
  for (const bad of [
    { kind: 0 },
    { kind: 3 },
    { size: -1 },
    { size: 1.5 },
    { size: Number.NaN },
    { contentHash: new Uint8Array(31) },
    { contentHash: new Uint8Array(33) },
  ]) {
    await assert.rejects(checkCodeHex({ ...good, ...bad }), RangeError, JSON.stringify(bad, (key, value) => (key === 'contentHash' ? `Uint8Array(${value.length})` : value)));
  }
});

test('eight characters at each end are asked for, and they are the two ends of the whole digest', async () => {
  assert.equal(CHECK_CODE_CHARS, 8);
  const code = await checkCodeHex({ kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: content.length, contentHash });
  assert.equal(code.length, 64);
  assert.equal(code.slice(0, CHECK_CODE_CHARS), 'f702bd83');
  assert.equal(code.slice(-CHECK_CODE_CHARS), '5dfe9a23');
  assert.equal(code.slice(-CHECK_CODE_CHARS) === code.slice(0, CHECK_CODE_CHARS), false);
});
