/**
 * Drawing a QR matrix on a canvas so that every module falls on whole device
 * pixels. A module that straddles pixels blurs into grey on the camera side
 * and costs error-correction capacity.
 */

import { rasterize } from './raster.js';

const QUIET_MODULES = 4;
const MAX_DPR = 3;

/** Device pixels per module that a matrix gets when shown at a CSS size. */
export function pixelsPerModule(matrix, cssSize) {
  const dpr = Math.max(1, Math.min(MAX_DPR, window.devicePixelRatio || 1));
  return Math.max(1, Math.floor((cssSize * dpr) / (matrix.size + QUIET_MODULES * 2)));
}

/** Returns the CSS size the canvas ended up with. */
export function drawMatrix(canvas, matrix, cssSize) {
  const dpr = Math.max(1, Math.min(MAX_DPR, window.devicePixelRatio || 1));
  const total = matrix.size + QUIET_MODULES * 2;
  const modulePx = pixelsPerModule(matrix, cssSize);
  const pixels = modulePx * total;

  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext('2d');
  context.imageSmoothingEnabled = false;

  // Paint the matrix once at one pixel per module, then scale with nearest-neighbour.
  const source = document.createElement('canvas');
  source.width = matrix.size;
  source.height = matrix.size;
  const raster = rasterize(matrix, { scale: 1, quiet: 0 });
  source.getContext('2d').putImageData(new ImageData(raster.data, raster.width, raster.height), 0, 0);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, pixels, pixels);
  const origin = QUIET_MODULES * modulePx;
  context.drawImage(source, origin, origin, matrix.size * modulePx, matrix.size * modulePx);

  const css = pixels / dpr;
  canvas.style.width = `${css}px`;
  canvas.style.height = `${css}px`;
  return css;
}
