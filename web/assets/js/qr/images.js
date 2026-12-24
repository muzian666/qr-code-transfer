/**
 * Reading QR codes from image files, for when there is no camera: a page
 * loaded over plain HTTP from another device, a locked-down browser, or a
 * screenshot. Multi-frame transfers are impractical this way, but a single
 * frame, such as a wallet address, works fine.
 *
 * Each picture is looked at before it is decoded (see image-size.js), and a
 * choice is bounded in number, so that a handful of files cannot hold the
 * page for long. The caller may cancel between one picture and the next.
 */

import { createDecoder } from './decode.js';
import { imageSize } from './image-size.js';

/** What is refused, and why: the page puts it into words. */
class RefusedImage extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'RefusedImage';
    this.reason = reason;
  }
}

export const IMAGE_LIMITS = Object.freeze({
  /** Pictures read from one choice. Each may hold the page for a moment, and a queue of them must not. */
  maxFiles: 10,
  /** Pixels in one picture: four bytes each are allocated when it is decoded. */
  maxPixels: 80_000_000,
  maxBytes: 64 * 1024 * 1024,
  /** The width a picture is decoded to at most; a narrower copy is read first (see decode.js). */
  decodeWidth: 2000,
});

let sharedDecoder = null;

/** Decodes the picture, scaled down to `decodeWidth` where the browser can do that while decoding. */
async function decodeBitmap(file, size, decodeWidth) {
  const ratio = Math.min(1, decodeWidth / size.width, (decodeWidth * 1.5) / size.height);
  if (ratio >= 1) return createImageBitmap(file);
  try {
    return await createImageBitmap(file, {
      resizeWidth: Math.max(1, Math.round(size.width * ratio)),
      resizeHeight: Math.max(1, Math.round(size.height * ratio)),
      resizeQuality: 'medium',
    });
  } catch {
    return createImageBitmap(file);
  }
}

/**
 * @param {Iterable<File>} files
 * @param {{ signal?: { cancelled: boolean }, limits?: Partial<typeof IMAGE_LIMITS> }} [options]
 *   `signal.cancelled` set to true stops after the picture being read
 * @returns {Promise<{ texts: string[], skipped: Record<string, number>, ignored: number }>}
 *   the QR texts found, how many pictures were refused and why, and how many were not looked at at all
 */
export async function decodeImageFiles(files, { signal, limits: inner = {} } = {}) {
  const limits = { ...IMAGE_LIMITS, ...inner };
  if (!sharedDecoder) sharedDecoder = createDecoder();
  await sharedDecoder.ready();
  const texts = [];
  const skipped = {};
  const all = [...files].filter((file) => typeof file === 'object' && file !== null);
  const list = all.slice(0, limits.maxFiles);
  for (const file of list) {
    if (signal?.cancelled) break;
    let bitmap;
    try {
      const size = await imageSize(file);
      if (!size) throw new RefusedImage('unsupported');
      if (size.width * size.height > limits.maxPixels || file.size > limits.maxBytes) throw new RefusedImage('too-large');
      bitmap = await decodeBitmap(file, size, limits.decodeWidth);
    } catch (error) {
      const reason = error instanceof RefusedImage ? error.reason : 'unreadable';
      skipped[reason] = (skipped[reason] ?? 0) + 1;
      continue;
    }
    try {
      if (!signal?.cancelled) texts.push(...(await sharedDecoder.scan(bitmap, { maxWidth: limits.decodeWidth })));
    } catch {
      // A picture that cannot be read is one with no code in it.
    } finally {
      if (typeof bitmap.close === 'function') bitmap.close();
    }
  }
  return { texts, skipped, ignored: all.length - list.length };
}
