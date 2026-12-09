/**
 * Byte-level helpers shared by the protocol, QR and UI layers.
 * Every multi-byte integer on the wire is big-endian.
 */

const HEX = '0123456789abcdef';
const textEncoder = new TextEncoder();
let strictDecoder = null;

export function utf8Encode(text) {
  return textEncoder.encode(text);
}

/**
 * Strict UTF-8 decode: throws on invalid byte sequences instead of silently
 * substituting U+FFFD. `ignoreBOM` keeps a leading BOM as a character so the
 * decode is a true inverse of utf8Encode.
 */
export function utf8Decode(bytes) {
  if (!strictDecoder) strictDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  return strictDecoder.decode(bytes);
}

export function utf8ByteLength(text) {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/** Cut a string so its UTF-8 form fits in maxBytes, without splitting a code point. */
export function truncateUtf8(text, maxBytes) {
  let n = 0;
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    const w = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    if (n + w > maxBytes) break;
    n += w;
    out += ch;
  }
  return out;
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  return out;
}

export function hexToBytes(hex) {
  if (hex.length % 2 !== 0) throw new Error('hex: odd length');
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i += 1) {
    const hi = HEX.indexOf(hex[i * 2].toLowerCase());
    const lo = HEX.indexOf(hex[i * 2 + 1].toLowerCase());
    if (hi < 0 || lo < 0) throw new Error('hex: invalid digit');
    out[i] = (hi << 4) | lo;
  }
  return out;
}

/** getRandomValues accepts at most 65536 bytes per call. */
export function fillRandom(target) {
  for (let o = 0; o < target.length; o += 65536) {
    crypto.getRandomValues(target.subarray(o, Math.min(target.length, o + 65536)));
  }
  return target;
}

export function randomBytes(length) {
  return fillRandom(new Uint8Array(length));
}

export function concatBytes(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Best-effort zeroisation of byte buffers holding secrets. */
export function wipe(...parts) {
  for (const p of parts) if (p) p.fill(0);
}

/** Length-independent comparison for equal-length secrets. */
export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a[i] ^ b[i];
  return d === 0;
}

export function toU16(value) {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, value);
  return out;
}
