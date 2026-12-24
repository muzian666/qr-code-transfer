/**
 * Reading codes from image files and from the camera with the built-in
 * decoder: a picture is judged before it is decoded, a choice is bounded, and
 * a picture the decoder chokes on costs the page a bounded moment and no more.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KIND } from '../web/assets/js/protocol/message.js';
import { SenderSession } from '../web/assets/js/protocol/sender.js';
import { CameraScanner } from '../web/assets/js/qr/camera.js';
import { createDecoder, FIRST_PASS_WIDTH, SLOW_DECODE_MS } from '../web/assets/js/qr/decode.js';
import { IMAGE_LIMITS, decodeImageFiles } from '../web/assets/js/qr/images.js';
import { imageSize } from '../web/assets/js/qr/image-size.js';
import { codeCanvas, openDevice, waitFor } from './helpers/drive.js';
import { createCanvas, createCameraStream, imageFile, installStandIns } from './helpers/stand-ins.js';

// Test inputs only; not credentials for anything.
const PASSPHRASE = 'unit-test pass phrase';

const ascii = (text) => [...text].map((c) => c.charCodeAt(0));
const be16 = (n) => [(n >> 8) & 255, n & 255];
const le = (n, length) => Array.from({ length }, (_, i) => (Math.floor(n / 2 ** (8 * i)) & 255));
const file = (bytes, name, type) => new File([Uint8Array.from(bytes)], name, { type });

function jpeg(width, height, { exifBytes = 0, stopBeforeSize = false } = {}) {
  const exif = exifBytes ? [0xff, 0xe1, ...be16(exifBytes + 2), ...new Array(exifBytes).fill(0x11)] : [];
  const size = [0xff, 0xc2, 0x00, 0x11, 0x08, ...be16(height), ...be16(width), 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  return file([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...exif, ...(stopBeforeSize ? [0xff, 0xda, 0x00, 0x08] : size), 0xff, 0xd9], 'photo.jpg', 'image/jpeg');
}

const gif = (width, height) => file([...ascii('GIF89a'), ...le(width, 2), ...le(height, 2), 0x70, 0, 0], 'anim.gif', 'image/gif');
const bmp = (width, height) => file([...ascii('BM'), ...le(54, 4), 0, 0, 0, 0, ...le(54, 4), ...le(40, 4), ...le(width, 4), ...le(height, 4)], 'pic.bmp', 'image/bmp');
const webpExtended = (width, height) => file([...ascii('RIFF'), ...le(30, 4), ...ascii('WEBP'), ...ascii('VP8X'), ...le(10, 4), 0, 0, 0, 0, ...le(width - 1, 3), ...le(height - 1, 3)], 'ext.webp', 'image/webp');
const webpLossless = (width, height) => {
  const w = width - 1;
  const h = height - 1;
  // Fourteen bits each, as one stream: the first byte of the height shares a byte with the top of the width.
  return file([...ascii('RIFF'), ...le(29, 4), ...ascii('WEBP'), ...ascii('VP8L'), ...le(9, 4), 0x2f, w & 255, ((w >> 8) & 0x3f) | ((h & 0x03) << 6), (h >> 2) & 255, (h >> 10) & 0x0f], 'lossless.webp', 'image/webp');
};
const webpLossy = (width, height) => file([...ascii('RIFF'), ...le(28, 4), ...ascii('WEBP'), ...ascii('VP8 '), ...le(20, 4), 0x9d, 0x01, 0x2a, ...le(width, 2), ...le(height, 2)], 'lossy.webp', 'image/webp');

test('the pixel size is read from the first bytes alone, for every kind of image browsers write', async () => {
  for (const [picture, width, height] of [
    [imageFile({ width: 640, height: 480 }), 640, 480],
    [imageFile({ width: 20000, height: 23000 }), 20000, 23000],
    [jpeg(4000, 3000), 4000, 3000],
    [jpeg(4000, 3000, { exifBytes: 60000 }), 4000, 3000],
    [jpeg(4000, 3000, { exifBytes: 65000 }), 4000, 3000, 'a size marker far down the file'],
    [gif(800, 600), 800, 600],
    [bmp(1920, 1080), 1920, 1080],
    [webpExtended(3000, 2000), 3000, 2000],
    [webpLossless(3000, 2000), 3000, 2000],
    [webpLossy(3000, 2000), 3000, 2000],
  ]) {
    assert.deepEqual(await imageSize(picture), { width, height }, picture.name);
  }
  // A top-down bitmap gives its height as a negative number.
  const topDown = bmp(1920, 1080);
  const bytes = new Uint8Array(await topDown.arrayBuffer());
  new DataView(bytes.buffer).setInt32(22, -1080, true);
  assert.deepEqual(await imageSize(new File([bytes], 'top.bmp', { type: 'image/bmp' })), { width: 1920, height: 1080 });

  // Anything else is not a picture whose size is known: not decoded later either.
  for (const unknown of [
    file(ascii('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), 'icon.svg', 'image/svg+xml'),
    file([], 'empty.png', 'image/png'),
    file(new Array(64).fill(0x89), 'noise.bin', 'application/octet-stream'),
    new File(['a picture of a code'], 'code.png', { type: 'image/png' }),
    imageFile({ width: 640, height: 480 }).slice(0, 12), // a PNG cut short
    jpeg(4000, 3000, { stopBeforeSize: true }), // the image data starts before any size marker
    null,
    undefined,
    42,
  ]) {
    assert.equal(await imageSize(unknown), null, String(unknown && unknown.name));
  }
});

test('a picture is judged before it is decoded, and a choice is bounded', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { environment } = device;
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: new Uint8Array(20).map((_, i) => i + 65), passphrase: PASSPHRASE, version: 15, ecc: 'H' });
  const code = imageFile({ name: 'code.png', width: 640, height: 480 });
  environment.imageBitmaps.set(code, codeCanvas(await session.frameText(0)));
  session.dispose();

  let decoded = 0;
  const real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (...args) => {
    decoded += 1;
    return real(...args);
  };
  t.after(() => {
    globalThis.createImageBitmap = real;
  });

  // A header bomb of a few dozen bytes, a file over the byte limit, and something that is
  // no picture at all: none of them is decoded, each is counted, and the real one is read.
  const result = await decodeImageFiles(
    [imageFile({ name: 'bomb.gif', type: 'image/gif', width: 20000, height: 20000, bytes: 29 }), imageFile({ name: 'big.png', bytes: 2000 }), new File(['not a picture'], 'notes.txt', { type: 'text/plain' }), new File(['x'], 'broken.png', { type: 'image/png' }), code],
    { limits: { maxBytes: 1000 } },
  );
  assert.equal(decoded, 1, 'only the picture that passed was decoded');
  assert.equal(result.texts.length, 1, 'and it yielded its code');
  assert.deepEqual(result.skipped, { 'too-large': 2, unsupported: 2 });
  assert.equal(result.ignored, 0);

  // More pictures than one choice may hold: the rest are not looked at, and the page is told how many.
  decoded = 0;
  const many = await decodeImageFiles(Array.from({ length: IMAGE_LIMITS.maxFiles + 2 }, (_, i) => imageFile({ name: `${i}.png`, width: 10, height: 10 })));
  assert.equal(decoded, IMAGE_LIMITS.maxFiles, 'each of the first ten was decoded');
  assert.equal(many.ignored, 2, 'and the other two never were');

  // Cancelled before it starts, nothing is decoded at all.
  decoded = 0;
  const signal = { cancelled: true };
  assert.deepEqual(await decodeImageFiles([code, code], { signal }), { texts: [], skipped: {}, ignored: 0 });
  assert.equal(decoded, 0);
  assert.equal(IMAGE_LIMITS.maxFiles, 10);
});

test('the built-in decoder reads a picture small first, and gives up on one it chokes on', async (t) => {
  const environment = install();
  t.after(() => environment.dispose());
  const decoder = createDecoder();
  await decoder.ready();
  assert.equal(decoder.engine, 'jsqr', 'this stand-in browser has no native detector');

  // Count the reads of pixel data the decoder makes, and how wide each one was.
  const reads = [];
  const realCreate = environment.document.createElement.bind(environment.document);
  environment.document.createElement = (name) => {
    const canvas = realCreate(name);
    if (name === 'canvas') {
      const context = canvas.getContext('2d');
      const real = context.getImageData.bind(context);
      context.getImageData = (x, y, width, height) => {
        reads.push(width);
        return real(x, y, width, height);
      };
    }
    return canvas;
  };

  /** A picture of `width` × `height` made of one-pixel vertical stripes: the pattern the decoder chokes on. */
  function stripes(width, height) {
    const canvas = createCanvas();
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#000000';
    for (let x = 0; x < width; x += 2) context.fillRect(x, 0, 1, height);
    return canvas;
  }
  const blank = (width, height) => {
    const canvas = createCanvas();
    canvas.width = width;
    canvas.height = height;
    return canvas;
  };

  // An ordinary picture that holds no code is read a second time at the width asked for,
  // since the first read was quick.
  reads.length = 0;
  assert.deepEqual(await decoder.scan(blank(FIRST_PASS_WIDTH, 1440), { maxWidth: 2000 }), []);
  assert.deepEqual(reads, [FIRST_PASS_WIDTH, FIRST_PASS_WIDTH], 'the second read is no wider than the picture');

  // A striped one: the first read is long and finds nothing, and there is no second.
  reads.length = 0;
  const started = performance.now();
  assert.deepEqual(await decoder.scan(stripes(FIRST_PASS_WIDTH, 1440), { maxWidth: 2000 }), []);
  const spent = performance.now() - started;
  assert.deepEqual(reads, [FIRST_PASS_WIDTH]);
  assert.ok(spent < 5000, `${spent.toFixed(0)} ms for a picture that takes many times that at full width`);

  // A code too fine to make out at the small size is still found at full width, since the
  // first read of an ordinary picture is quick.
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: new Uint8Array(1800).map((_, i) => (i * 7) % 256), passphrase: PASSPHRASE, version: 40, ecc: 'M' });
  const text = await session.frameText(0);
  const small = codeCanvas(text, 600);
  const photo = blank(2000, 3000);
  photo.getContext('2d').drawImage(small, 700, 1200, 555, 555);
  reads.length = 0;
  assert.deepEqual(await decoder.scan(photo, { maxWidth: 2000 }), [text]);
  assert.deepEqual(reads, [FIRST_PASS_WIDTH, 2000]);
  session.dispose();

  // The camera's width is the small one: one read, whatever the picture.
  reads.length = 0;
  assert.deepEqual(await decoder.scan(stripes(FIRST_PASS_WIDTH, 1440), { maxWidth: FIRST_PASS_WIDTH }), []);
  assert.deepEqual(reads, [FIRST_PASS_WIDTH]);
  assert.ok(SLOW_DECODE_MS > 100);
});

test('the camera takes a breath after a frame that took long to read, so the page keeps its share of the time', async (t) => {
  const environment = install();
  t.after(() => environment.dispose());
  const delays = [];
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (run, delay, ...rest) => {
    delays.push(delay);
    return realTimeout(run, delay, ...rest);
  };
  t.after(() => {
    globalThis.setTimeout = realTimeout;
  });

  // A stripe pattern in front of the camera: the built-in decoder needs far too long for each frame.
  const stream = createCameraStream({ width: 960, height: 1440 });
  const frame = createCanvas();
  frame.width = stream.width;
  frame.height = stream.height;
  const context = frame.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, stream.width, stream.height);
  context.fillStyle = '#000000';
  for (let x = 0; x < stream.width; x += 2) context.fillRect(x, 0, 1, stream.height);
  stream.frame = frame;
  environment.getUserMedia = async () => stream;
  const video = environment.document.createElement('video');
  const texts = [];
  const scanner = await CameraScanner.start({ video, onText: (text) => texts.push(text), intervalMs: 80 });
  assert.equal(video.srcObject, stream);

  // The first tick is scheduled at the ordinary interval; each one after a slow read waits as long as the read took.
  await waitFor(() => delays.length >= 3, 'three frames to be read');
  scanner.stop();
  assert.equal(texts.length, 0);
  assert.equal(delays[0], 80);
  assert.ok(delays[1] > SLOW_DECODE_MS && delays[1] <= 1500, `the pause after a slow frame: ${delays.slice(1).join(', ')} ms`);
  assert.ok(delays[2] > SLOW_DECODE_MS);
});

/** The stand-ins on their own, for code that needs no page. */
function install() {
  return installStandIns();
}
