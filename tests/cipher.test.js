/**
 * The per-frame cipher: AES-256-GCM through WebCrypto, and the two values the
 * protocol derives for its IVs. The vectors pin the exact bytes that go on the
 * wire, so that another implementation can be checked against this one.
 */

import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import { test } from 'node:test';

import { IV_LEN, IV_PREFIX_LEN, buildIv, deriveIvPrefix, deriveNonceMask, open, seal } from '../web/assets/js/protocol/cipher.js';
import { importAesKey } from '../web/assets/js/protocol/kdf.js';
import { bytesToHex, hexToBytes, randomBytes } from '../web/assets/js/util/bytes.js';

// Conformance vectors: the test passphrase of kdf.test.js, in its canonical form, under the transfer salt 000102…0f.
const KEY_HEX = '14a6498a6a0a0067a67aa586a81a5f5292dd9e4df45159eaef2d3c286d12ee43';
const SALT = hexToBytes('000102030405060708090a0b0c0d0e0f');
const OTHER_KEY_HEX = `84${KEY_HEX.slice(2)}`;

const encrypt = () => importAesKey(hexToBytes(KEY_HEX), 'encrypt');
const decrypt = () => importAesKey(hexToBytes(KEY_HEX), 'decrypt');

test('IV prefix is 8 bytes that depend on the salt only', async () => {
  const prefix = await deriveIvPrefix(SALT);
  assert.equal(IV_PREFIX_LEN, 8);
  assert.equal(bytesToHex(prefix), '284af1915dc7278f');
  assert.deepEqual(prefix, await deriveIvPrefix(SALT));
  assert.notDeepEqual(prefix, await deriveIvPrefix(hexToBytes('ff'.repeat(16))));
  assert.equal(buildIv(prefix, Uint8Array.of(0, 0, 0, 1)).length, IV_LEN);
  assert.throws(() => buildIv(prefix, new Uint8Array(3)), RangeError);
  assert.throws(() => buildIv(prefix.subarray(0, 4), randomBytes(4)), RangeError);
});

test('nonce mask is the GCM tag of an empty message under a reserved IV', async () => {
  const prefix = hexToBytes('284af1915dc7278f');
  const mask = await deriveNonceMask(await encrypt(), prefix);
  assert.equal(mask.length, IV_LEN - IV_PREFIX_LEN);
  assert.equal(bytesToHex(mask), 'f90c85ed');
  assert.deepEqual(mask, await deriveNonceMask(await encrypt(), prefix), 'the same for the same key and salt');

  // The same value, computed by OpenSSL rather than by WebCrypto: the tag of an empty
  // message under the inverted prefix, with the label as associated data.
  const reservedIv = Buffer.from([...prefix.map((byte) => byte ^ 0xff), 0, 0, 0, 0]);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(hexToBytes(KEY_HEX)), reservedIv);
  cipher.setAAD(Buffer.from('QRT frame nonce mask v1'));
  cipher.final();
  assert.equal(cipher.getAuthTag().subarray(0, 4).toString('hex'), bytesToHex(mask));

  // Another transfer, or another passphrase, masks the index differently.
  assert.notDeepEqual(mask, await deriveNonceMask(await encrypt(), hexToBytes('284af1915dc72780')));
  assert.notDeepEqual(mask, await deriveNonceMask(await importAesKey(hexToBytes(OTHER_KEY_HEX), 'encrypt'), prefix));
  await assert.rejects(deriveNonceMask(await encrypt(), prefix.subarray(0, 7)), RangeError);
});

test('seal and open round-trip; any change, to anything, is refused', async () => {
  const enc = await encrypt();
  const dec = await decrypt();
  const iv = randomBytes(IV_LEN);
  const header = randomBytes(25);
  const plain = randomBytes(300);
  const cipher = await seal(enc, iv, header, plain);
  assert.equal(cipher.length, plain.length + 16, 'the ciphertext and the tag, nothing else');
  assert.deepEqual(await open(dec, iv, header, cipher), plain);

  const refused = async (badIv, badHeader, badCipher) => assert.equal(await open(dec, badIv, badHeader, badCipher), null);
  await refused(randomBytes(IV_LEN), header, cipher);
  await refused(iv, header, cipher.subarray(0, cipher.length - 1));
  await refused(iv, header, cipher.subarray(1));
  await refused(iv, header.subarray(0, 24), cipher);
  await refused(iv, new Uint8Array(0), cipher);
  const flipped = cipher.slice();
  flipped[flipped.length - 1] ^= 0x80;
  await refused(iv, header, flipped);
  assert.equal(await open(await importAesKey(hexToBytes(OTHER_KEY_HEX), 'decrypt'), iv, header, cipher), null, 'another passphrase');
  // The same bytes under another IV have nothing in common with this ciphertext.
  const elsewhere = await seal(enc, randomBytes(IV_LEN), header, plain);
  assert.equal(elsewhere.length, cipher.length);
  assert.notDeepEqual(elsewhere, cipher);

  // Each side holds a key that can do one thing only.
  await assert.rejects(seal(dec, iv, header, plain), 'a key that can only decrypt cannot encrypt');
  assert.equal(await open(enc, iv, header, cipher), null, 'and one that can only encrypt cannot decrypt');
});
