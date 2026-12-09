/**
 * Base45 in the alphabet of RFC 9285. Its alphabet is exactly the 45 characters
 * of the QR "alphanumeric mode", so a frame costs 5.5 bits per byte instead of
 * 8 and every QR decoder returns the text unchanged.
 *
 * One deliberate difference from the RFC: two bytes are read as one big-endian
 * number, not a little-endian one, as everywhere else on the wire. Both ends
 * of a transfer are this page, so nothing else ever reads a frame.
 *
 * Two properties matter for this project:
 *  - an encoded string never starts or ends with a space when it starts with
 *    the ASCII frame magic, because the most significant digit of a full pair
 *    is at most 32 and a trailing single byte contributes a digit below 6;
 *  - decoding is strict, so a foreign QR code is rejected, never reinterpreted.
 */

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const CODES = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) CODES[ALPHABET.charCodeAt(i)] = i;

function codeOf(ch, index) {
  const c = ch.charCodeAt(index);
  return c < 128 ? CODES[c] : -1;
}

export function base45Encode(bytes) {
  const parts = [];
  let buffer = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const v = bytes[i] * 256 + bytes[i + 1];
    buffer += ALPHABET[v % 45] + ALPHABET[Math.floor(v / 45) % 45] + ALPHABET[Math.floor(v / 2025)];
    if (buffer.length >= 8192) {
      parts.push(buffer);
      buffer = '';
    }
  }
  if (bytes.length % 2 === 1) {
    const v = bytes[bytes.length - 1];
    buffer += ALPHABET[v % 45] + ALPHABET[Math.floor(v / 45)];
  }
  parts.push(buffer);
  return parts.join('');
}

/** Returns the decoded bytes, or null when the text is not valid Base45. */
export function base45Decode(text) {
  const len = text.length;
  if (len === 0 || len % 3 === 1) return null;
  const out = new Uint8Array(base45MaxBytes(len));
  const tripleEnd = len - (len % 3);
  let o = 0;
  let i = 0;
  for (; i < tripleEnd; i += 3) {
    const c0 = codeOf(text, i);
    const c1 = codeOf(text, i + 1);
    const c2 = codeOf(text, i + 2);
    if (c0 < 0 || c1 < 0 || c2 < 0) return null;
    const v = c0 + c1 * 45 + c2 * 2025;
    if (v > 0xffff) return null;
    out[o] = v >> 8;
    out[o + 1] = v & 0xff;
    o += 2;
  }
  if (len % 3 === 2) {
    const c0 = codeOf(text, i);
    const c1 = codeOf(text, i + 1);
    if (c0 < 0 || c1 < 0) return null;
    const v = c0 + c1 * 45;
    if (v > 0xff) return null;
    out[o] = v;
  }
  return out;
}

/** Number of characters base45Encode produces for n bytes. */
export function base45EncodedLength(n) {
  return Math.floor(n / 2) * 3 + (n % 2) * 2;
}

/** Largest number of bytes whose Base45 form fits in `chars` characters. */
export function base45MaxBytes(chars) {
  return Math.floor(chars / 3) * 2 + (chars % 3 === 2 ? 1 : 0);
}
