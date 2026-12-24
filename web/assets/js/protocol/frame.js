/**
 * Frame container (protocol version 1).
 *
 * A frame is what one QR code carries. Only the first 25 bytes are in the
 * clear, and none of them depends on the content:
 *
 *   offset  size  field
 *   0       3     magic "QTX"
 *   3       1     protocol version (0x02; 0x01 is still read)
 *   4       1     KDF id (see KDF_IDS: none, or Argon2id, 64 MiB, t=3, p=1, over the passphrase in a given form)
 *   5       16    transfer salt (random, per transfer)
 *   21      4     frame nonce
 *   25      n     AES-256-GCM ciphertext ending with the 16-byte tag, or, when there is no key, the plaintext itself
 *
 * Encrypted frames. The nonce is the frame index put through a permutation
 * that is keyed with the transfer key (see nonceForIndex). Neither end needs
 * to read the index back: the true index travels encrypted. To anyone else
 * the nonce is an opaque label, and neighbouring frames look unrelated. What
 * it cannot hide is how many different QR codes one transfer shows: anyone who
 * watches a whole cycle can count them. The frame count itself travels inside
 * the AEAD, and so does the padding: the plaintext is padded with zero bytes
 * up to the full capacity of the frame before it is encrypted, which leaves
 * no length field to hide and makes every frame of a transfer, the last one
 * included, exactly as long as the QR code can carry. The padding is fixed,
 * so a frame that is encrypted again (see SenderSession) is the same frame.
 *
 * Unencrypted frames (KDF id 0) are for transfers that choose no passphrase.
 * They have the same header and the same plaintext layout, padded the same
 * way, and nothing else: no key, no tag. Anyone who photographs the code can
 * read the content, and anyone can make one. The nonce field is simply the
 * frame index, big-endian, because there is nothing left to hide.
 *
 * The 25-byte header is the AEAD's additional authenticated data.
 */

import { base45Decode, base45Encode } from '../util/base45.js';

export const MAGIC = 'QTX';
/**
 * The protocol version every new frame goes out with.
 *
 * Version 2 lays a frame out exactly as version 1 did. The one thing that
 * changed is what the check code on the sending screen is made from (see
 * checkcode.js): since version 2 it covers the name, the type and the length
 * of the content as well as the content itself. The receiver has to know
 * which of the two a sender showed, so it reads it here. A version 1
 * receiver shown a version 2 frame says that it comes from a newer version.
 */
export const PROTOCOL_VERSION = 0x02;
/** Every protocol version this build reads, newest first. */
export const SUPPORTED_VERSIONS = Object.freeze([PROTOCOL_VERSION, 0x01]);

/**
 * Whether a frame's protocol version is one this build can read.
 * @param {number} value
 * @returns {boolean}
 */
export function isSupportedVersion(value) {
  return SUPPORTED_VERSIONS.some((version) => version === value);
}

/**
 * What stands between a frame and whoever photographs it, as byte 4 says.
 *
 * 0 is nothing at all: the body is the plaintext, and no passphrase is needed
 * to read it. 1 and 2 are the same Argon2id; what differs is the form the
 * passphrase is in before it is derived (see kdf.js). Id 1 is the first
 * version of the page, which used the passphrase exactly as it was typed.
 * Id 2 ignores case and symbols, so a one-time code can be typed without
 * its dashes.
 */
export const KDF_IDS = Object.freeze({ NONE: 0x00, ARGON2ID_V1: 0x01, ARGON2ID_V2: 0x02 });

/**
 * A KDF id, as byte 4 of a frame carries it.
 * @typedef {(typeof KDF_IDS)[keyof typeof KDF_IDS]} KdfId
 */

/** The ids that derive a key from a passphrase. */
export const ENCRYPTED_KDF_IDS = Object.freeze([KDF_IDS.ARGON2ID_V2, KDF_IDS.ARGON2ID_V1]);

/**
 * The KDF id every new encrypted transfer goes out with.
 * @type {KdfId}
 */
export const KDF_ID = KDF_IDS.ARGON2ID_V2;

export const SALT_LEN = 16;
export const NONCE_LEN = 4;
export const TAG_LEN = 16;
export const HEADER_LEN = 3 + 1 + 1 + SALT_LEN + NONCE_LEN;
/** What an encrypted frame carries besides its plaintext: the header and the tag. */
export const FRAME_FIXED_OVERHEAD = HEADER_LEN + TAG_LEN;

/** Every kind of frame this build can read. */
export const SUPPORTED_KDF_IDS = Object.freeze([...ENCRYPTED_KDF_IDS, KDF_IDS.NONE]);

/**
 * Whether a frame's KDF id is one this build can read.
 * @param {number} value
 * @returns {value is KdfId}
 */
export function isSupportedKdfId(value) {
  return SUPPORTED_KDF_IDS.some((kdfId) => kdfId === value);
}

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

/**
 * The nonce field of an unencrypted frame: the frame index itself, big-endian.
 * Nothing is encrypted, so there is nothing to hide about the order.
 * @param {number} index
 * @returns {Uint8Array}
 */
export function plainNonceForIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) throw new RangeError('frame index out of range');
  const nonce = new Uint8Array(NONCE_LEN);
  new DataView(nonce.buffer).setUint32(0, index);
  return nonce;
}

/**
 * `kdfId` says what protects the frame; it is left out for an ordinary encrypted one.
 * `version` is left out for a frame of the current protocol version.
 * @param {Uint8Array} salt
 * @param {Uint8Array} nonce
 * @param {KdfId} [kdfId]
 * @param {number} [version]
 * @returns {Uint8Array}
 */
export function buildHeader(salt, nonce, kdfId = KDF_ID, version = PROTOCOL_VERSION) {
  if (salt.length !== SALT_LEN || nonce.length !== NONCE_LEN) throw new RangeError('bad salt or nonce length');
  if (!isSupportedKdfId(kdfId)) throw new RangeError('unknown KDF id');
  if (!isSupportedVersion(version)) throw new RangeError('unknown protocol version');
  const header = new Uint8Array(HEADER_LEN);
  header.set([0x51, 0x54, 0x58], 0);
  header[3] = version;
  header[4] = kdfId;
  header.set(salt, 5);
  header.set(nonce, 21);
  return header;
}

/**
 * A frame is exactly as long as the QR code can carry: the header, then the ciphertext or the plaintext.
 * @param {Uint8Array} header
 * @param {Uint8Array} body
 * @param {number} frameLength
 * @returns {Uint8Array}
 */
export function buildFrame(header, body, frameLength) {
  if (header.length !== HEADER_LEN || header.length + body.length !== frameLength) {
    throw new RangeError('frame length must equal the QR capacity');
  }
  const frame = new Uint8Array(frameLength);
  frame.set(header, 0);
  frame.set(body, header.length);
  return frame;
}

export function encodeFrameText(frame) {
  return base45Encode(frame);
}

/**
 * A frame as read from a QR code.
 * @typedef {object} ParsedFrame
 * @property {number} version the protocol version
 * @property {KdfId} kdfId
 * @property {Uint8Array} salt
 * @property {Uint8Array} nonce
 * @property {Uint8Array} header
 * @property {Uint8Array} body the ciphertext ending with its tag, or the plaintext of an unencrypted frame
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
  if (!isSupportedVersion(bytes[3])) return { ok: false, reason: 'unsupported-version' };
  if (!isSupportedKdfId(bytes[4])) return { ok: false, reason: 'unsupported-kdf' };
  return {
    ok: true,
    frame: {
      version: bytes[3],
      kdfId: bytes[4],
      salt: bytes.subarray(5, 21),
      nonce: bytes.subarray(21, 25),
      header: bytes.subarray(0, HEADER_LEN),
      body: bytes.subarray(HEADER_LEN),
    },
  };
}
