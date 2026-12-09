/**
 * QR matrix from frame text. Pure: no DOM, so it runs in Node tests as well.
 *
 * Frame text is Base45, which is exactly the QR "alphanumeric mode" alphabet,
 * so the encoder is told to use that mode. The version is chosen
 * automatically: the smallest that holds the text.
 */

import { qrcode } from '../../../vendor/qrcode.mjs';
import { ECC_LEVELS } from './capacity.js';

export class QrOverflowError extends Error {
  constructor(detail) {
    super(`QR overflow: ${detail}`);
    this.name = 'QrOverflowError';
  }
}

/**
 * Returns { size, version, dark }, where `dark` is a size*size byte map of
 * modules (1 = dark) in row-major order.
 */
export function buildMatrix(text, ecc) {
  if (!ECC_LEVELS.includes(ecc)) throw new RangeError('bad error-correction level');
  let qr;
  try {
    qr = qrcode(0, ecc); // 0 = automatic version
    qr.addData(text, 'Alphanumeric');
    qr.make();
  } catch (error) {
    // The vendored encoder signals overflow by throwing a string.
    throw new QrOverflowError(String(error));
  }
  const size = qr.getModuleCount();
  const dark = new Uint8Array(size * size);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (qr.isDark(row, col)) dark[row * size + col] = 1;
    }
  }
  return { size, version: (size - 17) / 4, dark };
}

export function isDark(matrix, row, col) {
  return matrix.dark[row * matrix.size + col] === 1;
}
