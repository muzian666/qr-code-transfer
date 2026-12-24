/**
 * How much a single QR code can carry, and how a transfer is split into frames.
 *
 * Frame text is Base45, so the encoder uses QR "alphanumeric mode". Its
 * capacity is derived from the number of data codewords of a version and
 * error-correction level; the table below is verified against the vendored
 * encoder for all 160 combinations in the test suite.
 */

import { HEADER_LEN, MIN_PLAINTEXT_LEN, TAG_LEN } from '../protocol/frame.js';
import { ENCRYPTED_HEADER_LEN, manifestPlaintextLength } from '../protocol/message.js';
import { base45MaxBytes } from '../util/base45.js';

export const ECC_LEVELS = Object.freeze(['L', 'M', 'Q', 'H']);
export const MAX_VERSION = 40;
/** One index and one count field, both 16-bit. */
export const MAX_FRAMES = 65535;
/** The manifest must always leave this much room for its lead chunk. */
export const MIN_CHUNK_BYTES = 64;

/** Data codewords per QR version (index 1-40) and error-correction level (L, M, Q, H). */
export const DATA_CODEWORDS = Object.freeze([
  null,
  [19, 16, 13, 9], [34, 28, 22, 16], [55, 44, 34, 26], [80, 64, 48, 36], [108, 86, 62, 46],
  [136, 108, 76, 60], [156, 124, 88, 66], [194, 154, 110, 86], [232, 182, 132, 100], [274, 216, 154, 122],
  [324, 254, 180, 140], [370, 290, 206, 158], [428, 334, 244, 180], [461, 365, 261, 197], [523, 415, 295, 223],
  [589, 453, 325, 253], [647, 507, 367, 283], [721, 563, 397, 313], [795, 627, 445, 341], [861, 669, 485, 385],
  [932, 714, 512, 406], [1006, 782, 568, 442], [1094, 860, 614, 464], [1174, 914, 664, 514], [1276, 1000, 718, 538],
  [1370, 1062, 754, 596], [1468, 1128, 808, 628], [1531, 1193, 871, 661], [1631, 1267, 911, 701], [1735, 1373, 985, 745],
  [1843, 1455, 1033, 793], [1955, 1541, 1115, 845], [2071, 1631, 1171, 901], [2191, 1725, 1231, 961], [2306, 1812, 1286, 986],
  [2434, 1914, 1354, 1054], [2566, 1992, 1426, 1096], [2702, 2102, 1502, 1142], [2812, 2216, 1582, 1222], [2956, 2334, 1666, 1276],
]);

/**
 * The sizes offered in the interface; their display words live in ui/i18n.js (`opt.size.*`).
 */
export const SIZE_PRESETS = Object.freeze([
  { id: 'xs', version: 10 },
  { id: 's', version: 15 },
  { id: 'm', version: 20 },
  { id: 'l', version: 26 },
  { id: 'xl', version: 40 },
]);
/**
 * What a transfer starts with. Chosen for a camera that is not sharp: a
 * smaller code has fewer, larger modules, and the highest error-correction
 * level puts up with blur, glare and a bad angle. Both cost capacity, which
 * the frame interval pays for in time rather than in failed reads.
 */
export const DEFAULT_SIZE_PRESET = 's';
export const DEFAULT_ECC = 'H';

/** Bits of the character-count field in alphanumeric mode. */
function charCountBits(version) {
  return version <= 9 ? 9 : version <= 26 ? 11 : 13;
}

/** Characters of QR alphanumeric mode that fit in a version at an ECC level. */
export function alphanumericChars(version, ecc) {
  const row = DATA_CODEWORDS[version];
  const eccIndex = ECC_LEVELS.indexOf(ecc);
  if (!row || eccIndex < 0) throw new RangeError('bad QR version or error-correction level');
  const bits = row[eccIndex] * 8 - 4 - charCountBits(version);
  return Math.floor(bits / 11) * 2 + (bits % 11 >= 6 ? 1 : 0);
}

/**
 * What one frame can carry for a QR version and error-correction level.
 * An encrypted frame ends with its 16-byte authentication tag; an unencrypted
 * one does not, so the same code carries that much more for it.
 */
export function frameCapacity(version, ecc, { encrypted = true } = {}) {
  const chars = alphanumericChars(version, ecc);
  const frameBytes = base45MaxBytes(chars);
  const plaintextBytes = frameBytes - HEADER_LEN - (encrypted ? TAG_LEN : 0);
  if (plaintextBytes < MIN_PLAINTEXT_LEN) throw new RangeError('capacity too small');
  return Object.freeze({
    version,
    ecc,
    encrypted,
    modules: version * 4 + 17,
    chars,
    frameBytes,
    plaintextBytes,
    /** Largest chunk a data frame can carry. */
    chunkBytes: plaintextBytes - ENCRYPTED_HEADER_LEN - 2,
  });
}

export function presetById(id) {
  return SIZE_PRESETS.find((p) => p.id === id) || SIZE_PRESETS.find((p) => p.id === DEFAULT_SIZE_PRESET);
}

export class CapacityError extends Error {
  constructor(code) {
    super(code);
    this.name = 'CapacityError';
    this.code = code;
  }
}

/**
 * Splits `size` bytes into frames for a capacity and a name length.
 * Returns { count, chunkSize }. Chunk 0 travels inside the manifest frame.
 */
export function planTransfer(size, capacity, nameByteLength) {
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('bad content size');
  const leadRoom = capacity.plaintextBytes - manifestPlaintextLength(nameByteLength, 0);
  if (leadRoom < MIN_CHUNK_BYTES) throw new CapacityError('FRAME_TOO_SMALL');
  const chunkSize = Math.min(size, leadRoom);
  const count = size <= chunkSize ? 1 : 1 + Math.ceil((size - chunkSize) / chunkSize);
  if (count > MAX_FRAMES) throw new CapacityError('TOO_LARGE');
  return { count, chunkSize };
}
