/**
 * The plaintext carried inside each frame: in the clear for an unencrypted
 * frame, inside the AEAD for an encrypted one. The layout is the same either
 * way.
 *
 *   offset  size  field
 *   0       2     frame index (0 = manifest)
 *   2       2     frame count
 *   4       1     frame type: 0 = manifest, 1 = data
 *   5       ...   type-specific body
 *
 * Manifest body (frame 0). It also carries the first chunk of the content, so
 * a short message such as a wallet address is a single QR code, not two.
 *   1     content kind: 1 = text, 2 = file
 *   1     name length n
 *   n     name, UTF-8 (file name; empty for text)
 *   8     content size in bytes, big-endian
 *   1     hash algorithm: 1 = SHA-256
 *   1     hash length h
 *   h     hash of the full content
 *   2     lead length L
 *   L     first chunk of the content
 *
 * Data body (frame index >= 1):
 *   2     chunk length L
 *   L     next chunk of the content
 *
 * Chunk i covers content bytes [i * chunkSize, (i + 1) * chunkSize). The
 * receiver does not need to know chunkSize: it concatenates chunks in index
 * order and checks the length and the hash from the manifest.
 *
 * A frame's plaintext is always as long as the frame can carry, encrypted or
 * not. The sender pads what the fields leave over with zero bytes, so the
 * length of a frame never gives away the length of its chunk. Only the length
 * fields inside the plaintext say where a chunk ends; what follows is padding.
 *
 * The padding is zero, not random, because an encrypted frame is not
 * encrypted once: the sender drops frames from its cache and encrypts them
 * again when the transfer loops. A frame always goes out under the same
 * nonce, so it must encrypt to the same bytes every time. Two different
 * plaintexts under one nonce would break AES-GCM: the difference of the two
 * ciphertexts would show exactly where the content ends and the padding
 * begins, and the authentication would no longer hold. The receiver therefore
 * accepts zero padding only.
 */

import { truncateUtf8, utf8Decode, utf8Encode } from '../util/bytes.js';

/** @type {{ MANIFEST: 0, DATA: 1 }} */
export const FRAME_TYPE = Object.freeze({ MANIFEST: 0, DATA: 1 });
export const KIND = Object.freeze({ TEXT: 1, FILE: 2 });
export const HASH_ALG = Object.freeze({ SHA256: 1 });
export const SUPPORTED_HASH_ALGS = Object.freeze([HASH_ALG.SHA256]);

export const ENCRYPTED_HEADER_LEN = 5;
export const HASH_LEN = 32;
export const MAX_NAME_BYTES = 255;
/** Defensive receive-side bound; the largest legitimate chunk is about 2.8 KiB. */
export const MAX_CHUNK_BYTES = 4096;

export class ProtocolError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ProtocolError';
    this.code = code;
  }
}

/** Size of a manifest frame's plaintext for a given name length and lead length. */
export function manifestPlaintextLength(nameByteLength, leadLength) {
  return ENCRYPTED_HEADER_LEN + 1 + 1 + nameByteLength + 8 + 1 + 1 + HASH_LEN + 2 + leadLength;
}

export function dataPlaintextLength(chunkLength) {
  return ENCRYPTED_HEADER_LEN + 2 + chunkLength;
}

function isZero(bytes) {
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] !== 0) return false;
  return true;
}

/** `plaintextLength` is the capacity of the frame; the rest of it is zero padding. */
export function encodeManifest({ count, kind, nameBytes, size, hash, lead, plaintextLength }) {
  if (!Number.isSafeInteger(plaintextLength) || plaintextLength < manifestPlaintextLength(nameBytes.length, lead.length)) {
    throw new RangeError('manifest does not fit');
  }
  const plain = new Uint8Array(plaintextLength);
  const view = new DataView(plain.buffer);
  view.setUint16(0, 0);
  view.setUint16(2, count);
  plain[4] = FRAME_TYPE.MANIFEST;
  plain[5] = kind;
  plain[6] = nameBytes.length;
  plain.set(nameBytes, 7);
  let o = 7 + nameBytes.length;
  view.setUint32(o, Math.floor(size / 4294967296));
  view.setUint32(o + 4, size % 4294967296);
  o += 8;
  plain[o] = HASH_ALG.SHA256;
  plain[o + 1] = hash.length;
  plain.set(hash, o + 2);
  o += 2 + hash.length;
  view.setUint16(o, lead.length);
  plain.set(lead, o + 2);
  return plain;
}

export function encodeData({ index, count, chunk, plaintextLength }) {
  if (chunk.length === 0 || chunk.length > MAX_CHUNK_BYTES) throw new RangeError('bad chunk length');
  if (!Number.isSafeInteger(plaintextLength) || plaintextLength < dataPlaintextLength(chunk.length)) throw new RangeError('chunk does not fit');
  const plain = new Uint8Array(plaintextLength);
  const view = new DataView(plain.buffer);
  view.setUint16(0, index);
  view.setUint16(2, count);
  plain[4] = FRAME_TYPE.DATA;
  view.setUint16(5, chunk.length);
  plain.set(chunk, 7);
  return plain;
}

/**
 * A manifest as decrypted and validated.
 * @typedef {object} DecryptedManifest
 * @property {number} kind
 * @property {Uint8Array} nameBytes
 * @property {number} size
 * @property {number} hashAlg
 * @property {Uint8Array} hash
 */

/**
 * @typedef {object} ManifestFrame
 * @property {number} index
 * @property {number} count
 * @property {0} type
 * @property {DecryptedManifest} manifest
 * @property {Uint8Array} lead
 */

/**
 * @typedef {object} DataChunkFrame
 * @property {number} index
 * @property {number} count
 * @property {1} type
 * @property {Uint8Array} chunk
 */

/**
 * Decodes and fully validates a frame plaintext.
 * Throws ProtocolError on anything malformed.
 * @param {Uint8Array} plain
 * @returns {ManifestFrame | DataChunkFrame}
 */
export function decodePlaintext(plain) {
  if (plain.length < ENCRYPTED_HEADER_LEN) throw new ProtocolError('truncated');
  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const index = view.getUint16(0);
  const count = view.getUint16(2);
  const type = plain[4];
  if (count === 0 || index >= count) throw new ProtocolError('bad-index');
  if (type === FRAME_TYPE.MANIFEST) {
    if (index !== 0) throw new ProtocolError('misplaced-manifest');
    let o = ENCRYPTED_HEADER_LEN;
    const need = (n) => {
      if (o + n > plain.length) throw new ProtocolError('truncated');
    };
    need(2);
    const kind = plain[o];
    const nameLen = plain[o + 1];
    o += 2;
    if (kind !== KIND.TEXT && kind !== KIND.FILE) throw new ProtocolError('bad-kind');
    need(nameLen + 8 + 2);
    const nameBytes = plain.subarray(o, o + nameLen);
    o += nameLen;
    const size = view.getUint32(o) * 4294967296 + view.getUint32(o + 4);
    o += 8;
    const hashAlg = plain[o];
    const hashLen = plain[o + 1];
    o += 2;
    if (!SUPPORTED_HASH_ALGS.includes(hashAlg) || hashLen !== HASH_LEN) throw new ProtocolError('bad-hash');
    need(hashLen + 2);
    const hash = plain.subarray(o, o + hashLen);
    o += hashLen;
    const leadLen = view.getUint16(o);
    o += 2;
    need(leadLen);
    const lead = plain.subarray(o, o + leadLen);
    if (leadLen > size) throw new ProtocolError('lead-too-long');
    if (!isZero(plain.subarray(o + leadLen))) throw new ProtocolError('bad-padding');
    return { index, count, type, manifest: { kind, nameBytes, size, hashAlg, hash }, lead };
  }
  if (type === FRAME_TYPE.DATA) {
    if (index === 0) throw new ProtocolError('misplaced-data');
    if (plain.length < ENCRYPTED_HEADER_LEN + 2) throw new ProtocolError('truncated');
    const chunkLen = view.getUint16(5);
    if (chunkLen === 0 || chunkLen > MAX_CHUNK_BYTES) throw new ProtocolError('bad-chunk-length');
    if (ENCRYPTED_HEADER_LEN + 2 + chunkLen > plain.length) throw new ProtocolError('truncated');
    const end = ENCRYPTED_HEADER_LEN + 2 + chunkLen;
    if (!isZero(plain.subarray(end))) throw new ProtocolError('bad-padding');
    return { index, count, type, chunk: plain.subarray(7, end) };
  }
  throw new ProtocolError('bad-type');
}

/**
 * Turns a name from the wire into one that is safe to display and to use as a
 * download file name: valid UTF-8, no control or bidi characters, no path
 * separators, no leading dot, bounded length. Returns '' when nothing is left.
 */
export function sanitizeName(nameBytes) {
  let name;
  try {
    name = utf8Decode(nameBytes);
  } catch {
    throw new ProtocolError('bad-name');
  }
  name = name
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\\/]/g, '_')
    // Leading dots and spaces would make a hidden file or a relative path.
    .replace(/^[.\s]+/, '')
    .replace(/\s+$/, '');
  return Array.from(name).slice(0, 120).join('');
}

/** Name bytes the sender puts on the wire. */
export function encodeName(name, maxBytes) {
  let sanitized = '';
  try {
    sanitized = sanitizeName(utf8Encode(name));
  } catch {
    sanitized = '';
  }
  return utf8Encode(truncateUtf8(sanitized, Math.min(maxBytes, MAX_NAME_BYTES)));
}
