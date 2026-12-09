/**
 * Per-frame authenticated encryption with AES-256-GCM (WebCrypto).
 *
 * IV = 8-byte prefix derived from the transfer salt || 4-byte frame nonce.
 * The key is unique per transfer (it depends on the random salt), and the
 * sender gives every frame its own nonce, so an IV never repeats under a key.
 */

import { concatBytes } from '../util/bytes.js';

export const IV_LEN = 12;
export const IV_PREFIX_LEN = 8;
const IV_LABEL = new TextEncoder().encode('QRT frame iv v1');
const NONCE_MASK_LABEL = new TextEncoder().encode('QRT frame nonce mask v1');
const NO_BYTES = new Uint8Array(0);

export async function deriveIvPrefix(salt) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', concatBytes(IV_LABEL, salt)));
  return digest.subarray(0, IV_PREFIX_LEN);
}

/**
 * The word that hides the frame index in the nonce each frame goes out with
 * (see nonceForIndex in frame.js). It comes from the transfer key, so only
 * the two ends can trace a nonce back to a frame.
 *
 * It is the GCM tag of an empty message, under an IV that no frame can ever
 * use: frame IVs all begin with the transfer's IV prefix and this one begins
 * with the inverted prefix.
 */
export async function deriveNonceMask(key, ivPrefix) {
  if (ivPrefix.length !== IV_PREFIX_LEN) throw new RangeError('bad IV prefix length');
  const reserved = ivPrefix.map((byte) => byte ^ 0xff);
  const tag = await seal(key, buildIv(reserved, new Uint8Array(IV_LEN - IV_PREFIX_LEN)), NONCE_MASK_LABEL, NO_BYTES);
  return tag.slice(0, IV_LEN - IV_PREFIX_LEN);
}

export function buildIv(ivPrefix, nonce) {
  if (ivPrefix.length !== IV_PREFIX_LEN || nonce.length !== IV_LEN - IV_PREFIX_LEN) throw new RangeError('bad IV parts');
  return concatBytes(ivPrefix, nonce);
}

export async function seal(key, iv, additionalData, plaintext) {
  const buffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData, tagLength: 128 }, key, plaintext);
  return new Uint8Array(buffer);
}

/** Returns the plaintext, or null when authentication fails. */
export async function open(key, iv, additionalData, ciphertext) {
  try {
    const buffer = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData, tagLength: 128 }, key, ciphertext);
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

export async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}
