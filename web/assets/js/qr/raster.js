/**
 * Rasterises a QR matrix to RGBA pixels. Pure: no DOM. The browser draws the
 * result through a canvas; the tests feed it straight to the decoder.
 *
 * `quiet` is the quiet zone in modules (the QR standard asks for four) and is
 * painted white, so the light margin travels with the image rather than
 * depending on what is behind it.
 */

import { isDark } from './matrix.js';

export function rasterize(matrix, { scale = 1, quiet = 4 } = {}) {
  if (!Number.isInteger(scale) || scale < 1) throw new RangeError('bad scale');
  if (!Number.isInteger(quiet) || quiet < 0) throw new RangeError('bad quiet zone');
  const total = matrix.size + quiet * 2;
  const width = total * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let row = 0; row < matrix.size; row += 1) {
    const y0 = (row + quiet) * scale;
    for (let col = 0; col < matrix.size; col += 1) {
      if (!isDark(matrix, row, col)) continue;
      const x0 = (col + quiet) * scale;
      for (let y = y0; y < y0 + scale; y += 1) {
        let o = (y * width + x0) * 4;
        for (let x = 0; x < scale; x += 1) {
          data[o] = 0;
          data[o + 1] = 0;
          data[o + 2] = 0;
          o += 4;
        }
      }
    }
  }
  return { data, width, height: width };
}
