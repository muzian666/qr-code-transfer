/**
 * The pixel size of an image file, read from its first bytes alone.
 *
 * Decoding a picture allocates four bytes per pixel, so a file of a few dozen
 * bytes can ask for gigabytes: one whose header says 20000 × 20000 is decoded
 * in full before anything else is done with it. The size is read here first,
 * so that such a file is refused before it costs anything.
 *
 * Returns { width, height }, or null when the bytes are not a PNG, JPEG, GIF,
 * BMP or WebP: what browsers write and what cameras and screenshots produce.
 * Anything else is refused for the same reason: a picture whose size cannot
 * be known beforehand is not decoded.
 */

/** Enough for every header, including a JPEG with its size marker after a long EXIF block. */
const HEADER_BYTES = 1024 * 1024;

const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u32be = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u16le = (b, o) => b[o] | (b[o + 1] << 8);
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const i32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) | 0;

function png(b) {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function gif(b) {
  if (b.length < 10 || b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x38) return null;
  return { width: u16le(b, 6), height: u16le(b, 8) };
}

function bmp(b) {
  if (b.length < 26 || b[0] !== 0x42 || b[1] !== 0x4d) return null;
  // A BITMAPCOREHEADER gives the size in two bytes; every later header in four, and may give a negative height for a top-down bitmap.
  if (u32le(b, 14) === 12) return { width: u16le(b, 18), height: u16le(b, 20) };
  return { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)) };
}

/** JPEG: the size sits in a frame header (SOFn) segment, wherever the segments before it put it. */
function jpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o + 4 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1];
    if (marker === 0xff) {
      o += 1; // a padding byte
      continue;
    }
    // Start of image, end of image, restart markers and TEM carry no length.
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      if (marker !== 0xd8) return null;
      o += 2;
      continue;
    }
    // The image data follows: the size is not to be found after this point.
    if (marker === 0xda) return null;
    // SOF0 to SOF15, minus the four numbers that are not frame headers (Huffman, JPG, DAC).
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      if (o + 9 > b.length) return null;
      return { height: u16be(b, o + 5), width: u16be(b, o + 7) };
    }
    o += 2 + u16be(b, o + 2);
  }
  return null;
}

function webp(b) {
  if (b.length < 16 || b[0] !== 0x52 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x46) return null;
  if (b[8] !== 0x57 || b[9] !== 0x45 || b[10] !== 0x42 || b[11] !== 0x50) return null;
  const tag = (name) => name.every((c, i) => b[12 + i] === c);
  if (tag([0x56, 0x50, 0x38, 0x58])) {
    // An extended file: the canvas is one more than the 24-bit fields say.
    if (b.length < 30) return null;
    return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  if (tag([0x56, 0x50, 0x38, 0x4c])) {
    // Lossless: 14 bits each, one less than the size, after a signature byte.
    if (b.length < 25 || b[20] !== 0x2f) return null;
    return { width: 1 + (b[21] | ((b[22] & 0x3f) << 8)), height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) };
  }
  if (tag([0x56, 0x50, 0x38, 0x20])) {
    // Lossy: a three-byte frame tag, then 14 bits each.
    if (b.length < 27 || b[20] !== 0x9d || b[21] !== 0x01 || b[22] !== 0x2a) return null;
    return { width: u16le(b, 23) & 0x3fff, height: u16le(b, 25) & 0x3fff };
  }
  return null;
}

/**
 * @param {Blob} file
 * @returns {Promise<{ width: number, height: number } | null>}
 */
export async function imageSize(file) {
  if (!file || typeof file.slice !== 'function') return null;
  const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  return png(head) ?? jpeg(head) ?? gif(head) ?? bmp(head) ?? webp(head);
}
