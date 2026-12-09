/**
 * Reading QR codes from image files, for when there is no camera: a page
 * loaded over plain HTTP from another device, a locked-down browser, or a
 * screenshot. Multi-frame transfers are impractical this way, but a single
 * frame, such as a wallet address, works fine.
 */

import { createDecoder } from './decode.js';

let sharedDecoder = null;

export async function decodeImageFiles(files, { onProgress } = {}) {
  if (!sharedDecoder) sharedDecoder = createDecoder();
  await sharedDecoder.ready();
  const texts = [];
  const list = [...files].filter((file) => typeof file === 'object' && file !== null);
  let index = 0;
  for (const file of list) {
    index += 1;
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      if (onProgress) onProgress({ index, total: list.length, ok: false });
      continue;
    }
    try {
      const found = await sharedDecoder.scan(bitmap, { maxWidth: 2000 });
      texts.push(...found);
      if (onProgress) onProgress({ index, total: list.length, ok: found.length > 0 });
    } catch {
      if (onProgress) onProgress({ index, total: list.length, ok: false });
    } finally {
      if (typeof bitmap.close === 'function') bitmap.close();
    }
  }
  return texts;
}
