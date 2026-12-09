import assert from 'node:assert/strict';
import { test } from 'node:test';

import { argon2id } from '../web/vendor/noble/argon2.js';
import { ARGON2_PARAMS, MIN_SALT_LEN, deriveKeyBytes, importAesKey } from '../web/assets/js/protocol/kdf.js';
import { bytesToHex, hexToBytes, randomBytes, utf8Encode } from '../web/assets/js/util/bytes.js';

const repeat = (byte, n) => new Uint8Array(n).fill(byte);

test('the protocol profile agrees with an independent implementation', async () => {
  // The test passphrase under the transfer salt 000102…0f, with the protocol's own parameters.
  // The key below was computed with golang.org/x/crypto/argon2 as well as with the vendored code.
  const key = await deriveKeyBytes(utf8Encode('unit-test pass phrase'), hexToBytes('000102030405060708090a0b0c0d0e0f'));
  assert.equal(bytesToHex(key), '83e12a74ac11d4b92c3710f5001ec48999e5d6f8d5b8eb70a4c717f24d5a176c');
});

test('vendored Argon2id reproduces the RFC 9106 section 5.3 test vector', () => {
  const tag = argon2id(repeat(0x01, 32), repeat(0x02, 16), {
    m: 32,
    t: 3,
    p: 4,
    dkLen: 32,
    version: 0x13,
    key: repeat(0x03, 8), // Secret
    personalization: repeat(0x04, 12), // Associated data
  });
  const hex = [...tag].map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(
    hex,
    '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659',
  );
});

test('protocol parameters are the memory-hard profile', () => {
  assert.deepEqual({ ...ARGON2_PARAMS }, { m: 65536, t: 3, p: 1, dkLen: 32, version: 0x13 });
  assert.equal(ARGON2_PARAMS.m * 1024, 64 * 1024 * 1024);
});

test('deriveKeyBytes is deterministic, salted and passphrase-sensitive', async () => {
  const saltA = repeat(0x11, 16);
  const saltB = repeat(0x22, 16);
  const pw = utf8Encode('unit-test pass phrase');
  const a1 = await deriveKeyBytes(pw, saltA);
  const a2 = await deriveKeyBytes(pw, saltA);
  const b = await deriveKeyBytes(pw, saltB);
  const c = await deriveKeyBytes(utf8Encode('unit-test pass phrasf'), saltA);
  assert.equal(a1.length, 32);
  assert.deepEqual(a1, a2);
  assert.notDeepEqual(a1, b);
  assert.notDeepEqual(a1, c);
});

test('salt shorter than the RFC minimum is refused', async () => {
  await assert.rejects(deriveKeyBytes(utf8Encode('x'), new Uint8Array(MIN_SALT_LEN - 1)), RangeError);
});

test('importAesKey returns a non-extractable single-usage key and wipes the raw bytes', async () => {
  const raw = await deriveKeyBytes(utf8Encode('unit-test pass phrase'), repeat(0x33, 16));
  const key = await importAesKey(raw, 'encrypt');
  assert.equal(key.type, 'secret');
  assert.equal(key.extractable, false);
  assert.deepEqual(key.usages, ['encrypt']);
  assert.equal(key.algorithm.name, 'AES-GCM');
  assert.equal(key.algorithm.length, 256);
  assert.deepEqual([...raw], new Array(32).fill(0), 'raw key bytes must be zeroed');
  await assert.rejects(crypto.subtle.exportKey('raw', key));
});

test('a wrong-length key is refused', async () => {
  await assert.rejects(importAesKey(randomBytes(16), 'encrypt'), RangeError);
});
