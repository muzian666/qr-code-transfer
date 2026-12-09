/**
 * Frame container (protocol version 1).
 *
 * A frame is what one QR code carries. Only the first 25 bytes are in the
 * clear, and none of them depends on the content or on the frame's position:
 *
 *   offset  size  field
 *   0       3     magic "QTX"
 *   3       1     protocol version (0x01)
 *   4       1     KDF id (0x01 = Argon2id, 64 MiB, t=3, p=1)
 *   5       16    transfer salt (random, per transfer)
 *   21      4     frame nonce
 *   25      n     AES-256-GCM ciphertext, ending with the 16-byte tag
 *
 * The nonce is the frame index put through a permutation that is keyed with
 * the transfer key (see nonceForIndex). Neither end needs to read the index
 * back: the true index travels encrypted. To anyone else the nonce is an
 * opaque label, and neighbouring frames look unrelated. What it cannot hide
 * is how many different QR codes one transfer shows: anyone who watches a
 * whole cycle can count them. The frame count itself travels inside the AEAD,
 * and so does the padding: the plaintext is padded with zero bytes up to the
 * full capacity of the frame before it is encrypted, which leaves no length
 * field to hide and makes every frame of a transfer, the last one included,
 * exactly as long as the QR code can carry. The padding is fixed, so a frame
 * that is encrypted again (see SenderSession) is the same frame.
 *
 * The 25-byte header is the AEAD's additional authenticated data.
 */

import { base45Decode, base45Encode } from '../util/base45.js';

export const MAGIC = 'QTX';
export const PROTOCOL_VERSION = 0x01;
export const KDF_IDS = Object.freeze({ ARGON2ID_V1: 0x01 });

export const SALT_LEN = 16;
export const NONCE_LEN = 4;
export const TAG_LEN = 16;
export const HEADER_LEN = 3 + 1 + 1 + SALT_LEN + NONCE_LEN;
export const FRAME_FIXED_OVERHEAD = HEADER_LEN + TAG_LEN;

/** KDF ids this build can derive a key with. */
export const SUPPORTED_KDF_IDS = Object.freeze([KDF_IDS.ARGON2ID_V1]);

/** Smallest plaintext the protocol can produce: index, count, type. */
export const MIN_PLAINTEXT_LEN = 5;
export const MIN_FRAME_LEN = HEADER_LEN + TAG_LEN + MIN_PLAINTEXT_LEN;

/**
 * A fixed bijection of the 32-bit words. Each step is one-to-one (a word
 * shifted against itself, a multiply by an odd constant), so distinct inputs
 * always give distinct outputs.
 */
function mix32(x) {
  x ^= x >>> 16;
  x = Math.imul(x, 0x21f0aaad);
  x ^= x >>> 15;
  x = Math.imul(x, 0x735a2d97);
  x ^= x >>> 15;
  return x >>> 0;
}

/**
 * The nonce of frame `index`, big-endian: the index XOR the transfer's mask,
 * then scrambled. It is one-to-one, so distinct frames still get distinct
 * nonces. The scrambling is what a bare XOR would lack: frames 0 to 9 would
 * then have nonces that all sit side by side in one block of sixteen, which
 * shows anyone how the frames are numbered.
 */
export function nonceForIndex(index, mask) {
  if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) throw new RangeError('frame index out of range');
  if (mask.length !== NONCE_LEN) throw new RangeError('bad nonce mask length');
  const maskWord = new DataView(mask.buffer, mask.byteOffset, mask.byteLength).getUint32(0);
  const nonce = new Uint8Array(NONCE_LEN);
  new DataView(nonce.buffer).setUint32(0, mix32((index ^ maskWord) >>> 0));
  return nonce;
}

export function buildHeader(salt, nonce) {
  if (salt.length !== SALT_LEN || nonce.length !== NONCE_LEN) throw new RangeError('bad salt or nonce length');
  const header = new Uint8Array(HEADER_LEN);
  header.set([0x51, 0x54, 0x58], 0);
  header[3] = PROTOCOL_VERSION;
  header[4] = KDF_IDS.ARGON2ID_V1;
  header.set(salt, 5);
  header.set(nonce, 21);
  return header;
}

/** A frame is exactly as long as the QR code can carry: the header, then the ciphertext. */
export function buildFrame(header, ciphertext, frameLength) {
  if (header.length !== HEADER_LEN || header.length + ciphertext.length !== frameLength) {
    throw new RangeError('frame length must equal the QR capacity');
  }
  const frame = new Uint8Array(frameLength);
  frame.set(header, 0);
  frame.set(ciphertext, header.length);
  return frame;
}

export function encodeFrameText(frame) {
  return base45Encode(frame);
}

/**
 * A frame as read from a QR code.
 * @typedef {object} ParsedFrame
 * @property {Uint8Array} salt
 * @property {Uint8Array} nonce
 * @property {Uint8Array} header
 * @property {Uint8Array} cipher
 */

/**
 * Parse a string read from a QR code.
 * @param {string} text
 * @returns {{ ok: true, frame: ParsedFrame } | { ok: false, reason: 'foreign' | 'unsupported-version' | 'unsupported-kdf' }}
 */
export function parseFrameText(text) {
  const bytes = base45Decode(text);
  if (!bytes || bytes.length < MIN_FRAME_LEN) return { ok: false, reason: 'foreign' };
  if (bytes[0] !== 0x51 || bytes[1] !== 0x54 || bytes[2] !== 0x58) return { ok: false, reason: 'foreign' };
  if (bytes[3] !== PROTOCOL_VERSION) return { ok: false, reason: 'unsupported-version' };
  if (!SUPPORTED_KDF_IDS.includes(bytes[4])) return { ok: false, reason: 'unsupported-kdf' };
  return {
    ok: true,
    frame: {
      salt: bytes.subarray(5, 21),
      nonce: bytes.subarray(21, 25),
      header: bytes.subarray(0, HEADER_LEN),
      cipher: bytes.subarray(HEADER_LEN),
    },
  };
}
