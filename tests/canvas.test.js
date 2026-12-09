/**
 * The drawing and decoding code is the one place where the page talks to the
 * browser's canvas. A stand-in canvas that has nothing but an RGBA bitmap lets
 * the real functions run here: drawMatrix paints, createDecoder reads, and the
 * vendored jsQR decodes what was painted.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KIND } from '../web/assets/js/protocol/message.js';
import { SenderSession } from '../web/assets/js/protocol/sender.js';
import { createDecoder } from '../web/assets/js/qr/decode.js';
import { buildMatrix } from '../web/assets/js/qr/matrix.js';
import { rasterize } from '../web/assets/js/qr/raster.js';
import { drawMatrix } from '../web/assets/js/qr/render.js';
import { utf8Encode } from '../web/assets/js/util/bytes.js';
import { createCanvas, ImageDataStandIn } from './helpers/stand-ins.js';

// jsQR ships as a browser bundle that registers itself on the `self` global.
globalThis.self = globalThis;
await import('../web/vendor/jsQR.js');

globalThis.ImageData = ImageDataStandIn;
globalThis.document = { createElement: createCanvas };
globalThis.window = globalThis;

// Test input only; not a credential for anything.
const PASSPHRASE = 'unit-test pass phrase';

const QUIET_MODULES = 4;

/**
 * Asserts the canvas shows the matrix and nothing else: pure black modules on
 * white, whole pixels per module, and a white quiet zone.
 */
function assertCleanCode(canvas, matrix) {
  const { data, width } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const modulePx = width / (matrix.size + QUIET_MODULES * 2);
  assert.equal(Math.floor(modulePx), modulePx, 'every module falls on whole pixels');
  let dark = 0;
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const o = (y * width + x) * 4;
      assert.equal(data[o], data[o + 1]);
      assert.equal(data[o], data[o + 2]);
      assert.equal(data[o + 3], 255, 'fully opaque');
      assert.ok(data[o] === 0 || data[o] === 255, 'only pure black and pure white');
      const row = Math.floor(y / modulePx) - QUIET_MODULES;
      const col = Math.floor(x / modulePx) - QUIET_MODULES;
      const inside = row >= 0 && col >= 0 && row < matrix.size && col < matrix.size;
      if (data[o] === 0) {
        assert.ok(inside && matrix.dark[row * matrix.size + col] === 1, 'black only where the matrix is dark');
        dark += 1;
      } else if (inside) {
        assert.equal(matrix.dark[row * matrix.size + col], 0, 'white where the matrix is light');
      }
    }
  }
  assert.equal(dark, matrix.dark.reduce((n, v) => n + v, 0) * modulePx * modulePx);
  return modulePx;
}

test('drawn codes decode back exactly at every pixel density', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('画布测试 canvas drawing 0123456789'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const text = await session.frameText(0);
  const matrix = buildMatrix(text, 'M');
  const decoder = createDecoder();
  const densities = new Set();
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    globalThis.devicePixelRatio = dpr;
    for (const cssSize of [160, 180, 360, 760]) {
      const canvas = createCanvas();
      const css = drawMatrix(canvas, matrix, cssSize);
      assert.equal(css, canvas.width / dpr, `dpr ${dpr}, ${cssSize}px: the canvas is shown at its natural size`);
      assert.equal(canvas.style.width, `${css}px`);
      assert.equal(canvas.style.height, `${css}px`);
      const modulePx = assertCleanCode(canvas, matrix);
      densities.add(modulePx);
      // Below two pixels per module a camera cannot be expected to read the code.
      if (modulePx >= 2) assert.deepEqual(await decoder.scan(canvas), [text], `dpr ${dpr}, ${cssSize}px`);
    }
  }
  // floor(cssSize * dpr / 105) over the grid above.
  assert.deepEqual([...densities].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 9, 10, 14, 21]);
  session.dispose();
});

test('the largest, densest frame decodes when shown at full size', async () => {
  const session = await SenderSession.create({ kind: KIND.FILE, name: 'dense.bin', bytes: new Uint8Array(2260), passphrase: PASSPHRASE, version: 40, ecc: 'M' });
  const text = await session.frameText(0);
  const matrix = buildMatrix(text, 'M');
  assert.equal(matrix.size, 177);
  globalThis.devicePixelRatio = 2;
  const canvas = createCanvas();
  drawMatrix(canvas, matrix, 760);
  // 185 modules in 1520 device pixels: 8 pixels per module.
  assert.equal(assertCleanCode(canvas, matrix), 8);
  assert.deepEqual(await createDecoder().scan(canvas, { maxWidth: 2000 }), [text]);
  session.dispose();
});

test('the rasteriser output is what the drawing code paints', () => {
  const matrix = buildMatrix('UCA CANVAS STAND-IN', 'M');
  const image = rasterize(matrix, { scale: 1, quiet: 0 });
  assert.equal(image.width, matrix.size);
  globalThis.devicePixelRatio = 1;
  const canvas = createCanvas();
  drawMatrix(canvas, matrix, (matrix.size + QUIET_MODULES * 2) * 4);
  assert.equal(assertCleanCode(canvas, matrix), 4);
});

test('a code inside a camera frame decodes, wherever it sits', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('camera frame test 摄像头画面测试'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const text = await session.frameText(0);
  const code = createCanvas();
  globalThis.devicePixelRatio = 1;
  drawMatrix(code, buildMatrix(text, 'M'), 315);
  for (const [x, y] of [[0, 0], [162, 82], [325, 165]]) {
    const frame = createCanvas();
    frame.width = 640;
    frame.height = 480;
    const context = frame.getContext('2d');
    context.fillStyle = '#30343a';
    context.fillRect(0, 0, 640, 480);
    context.drawImage(code, x, y, code.width, code.height);
    assert.deepEqual(await createDecoder().scan(frame, { maxWidth: 960 }), [text], `code at ${x},${y}`);
  }
  session.dispose();
});

test('the decoder uses jsQR where there is no native detector and says so', async () => {
  assert.equal(globalThis.BarcodeDetector, undefined);
  const decoder = createDecoder();
  assert.equal(decoder.engine, null, 'the engine is not known before the first read');
  assert.equal(await decoder.ready(), 'jsqr');
  assert.equal(decoder.engine, 'jsqr');
  assert.deepEqual(await decoder.scan(createCanvas()), [], 'a blank canvas yields nothing');
});
