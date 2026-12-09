/**
 * Key derivation: Argon2id (RFC 9106) over the shared passphrase.
 *
 * The KDF is what stands between a captured QR code and an offline guessing
 * attack, so it is memory-hard and deliberately expensive: 64 MiB, 3 passes.
 * It runs once per transfer on each side, never per frame. The parameters are
 * fixed by the KDF id in the frame header so both ends agree.
 *
 * The implementation is @noble/hashes (vendored, pure JavaScript, no WASM), so
 * no binary blob needs to be trusted and the page's CSP stays `script-src 'self'`.
 * Its Argon2 module is checked against the RFC 9106 test vector in the test suite.
 */

import { argon2idAsync } from '../../../vendor/noble/argon2.js';
import { wipe } from '../util/bytes.js';

export const KDF_LABEL = 'Argon2id';
export const ARGON2_PARAMS = Object.freeze({ m: 65536, t: 3, p: 1, dkLen: 32, version: 0x13 });
export const KEY_LEN = ARGON2_PARAMS.dkLen;

/** Minimum Argon2 salt length required by RFC 9106. */
export const MIN_SALT_LEN = 8;

/**
 * Derives 32 key bytes from a passphrase and a transfer salt.
 * The caller owns the result and must wipe it after importing it.
 */
export async function deriveKeyBytes(password, salt) {
  if (salt.length < MIN_SALT_LEN) throw new RangeError('salt too short');
  return argon2idAsync(password, salt, ARGON2_PARAMS);
}

/**
 * Imports raw key bytes as a non-extractable AES-256-GCM key. The key material
 * cannot be read back out of the CryptoKey, and the raw bytes are zeroed
 * whatever happens.
 */
export async function importAesKey(rawKey, usage) {
  if (rawKey.length !== KEY_LEN) throw new RangeError('bad key length');
  try {
    return await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, [usage]);
  } finally {
    wipe(rawKey);
  }
}
