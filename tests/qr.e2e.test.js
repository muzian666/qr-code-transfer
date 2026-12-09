/**
 * End to end through real QR codes: the sender's frame text is laid out as a
 * QR matrix, rasterised to pixels, read back with the vendored jsQR decoder,
 * and fed to the receiver. This is the same path the camera takes, with the
 * lens replaced by perfect pixels.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KIND } from '../web/assets/js/protocol/message.js';
import { ReceiverSession, TRANSFER_STATE } from '../web/assets/js/protocol/receiver.js';
import { SenderSession } from '../web/assets/js/protocol/sender.js';
import { CapacityError, ECC_LEVELS, SIZE_PRESETS, frameCapacity } from '../web/assets/js/qr/capacity.js';
import { buildMatrix } from '../web/assets/js/qr/matrix.js';
import { rasterize } from '../web/assets/js/qr/raster.js';
import { utf8Decode, utf8Encode } from '../web/assets/js/util/bytes.js';

// jsQR ships as a browser bundle that registers itself on the `self` global,
// exactly as it does in the page. Node has no `self`, so provide one, then
// load the bundle as an ordinary ES module.
globalThis.self = globalThis;
await import('../web/vendor/jsQR.js');
const jsQR = globalThis.jsQR;

// Test input only; not a credential for anything.
const PASSPHRASE = 'unit-test pass phrase';

/** What a camera does to a QR code on a screen, here without any lens defects. */
function readQr(matrix, { scale = 4, quiet = 4 } = {}) {
  const image = rasterize(matrix, { scale, quiet });
  const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
  return result ? result.data : null;
}

test('every preset and error-correction level survives the QR round trip', async () => {
  const bytes = utf8Encode('帧内容 frame content 测试 0123456789');
  const incompatible = new Set(['xs-Q', 'xs-H']);
  for (const preset of SIZE_PRESETS) {
    for (const ecc of ECC_LEVELS) {
      const made = SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: preset.version, ecc });
      if (incompatible.has(`${preset.id}-${ecc}`)) {
        await assert.rejects(made, (e) => e instanceof CapacityError);
        continue;
      }
      const session = await made;
      const receiver = new ReceiverSession();
      receiver.setPassphrase(PASSPHRASE);
      let item = null;
      for (let index = 0; index < session.count; index += 1) {
        const text = await session.frameText(index);
        const matrix = buildMatrix(text, ecc);
        assert.equal(matrix.version, preset.version, `v${preset.version}-${ecc}: full frame uses the whole version`);
        assert.equal(matrix.size, preset.version * 4 + 17);
        assert.equal(readQr(matrix), text, `v${preset.version}-${ecc} frame ${index} decodes back exactly`);
        const decoded = await receiver.ingestText(readQr(matrix));
        if (decoded) item = decoded;
      }
      assert.deepEqual(item.bytes, bytes, `v${preset.version}-${ecc}`);
      session.dispose();
      receiver.dispose();
    }
  }
});

test('a multi-frame transfer completes through QR codes read out of order', async () => {
  const bytes = utf8Encode('隔离网络中的转账说明。'.repeat(300));
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.ok(session.count > 10 && session.count < 40);
  const codes = [];
  for (let index = 0; index < session.count; index += 1) {
    codes.push(readQr(buildMatrix(await session.frameText(index), 'M')));
  }
  assert.equal(new Set(codes).size, session.count, 'every frame is a different QR code');

  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  let item = null;
  // Reverse order, with every third frame read twice, as a camera would.
  const order = [];
  for (let index = session.count - 1; index >= 0; index -= 1) {
    order.push(index);
    if (index % 3 === 0) order.push(index);
  }
  for (const index of order) {
    const decoded = await receiver.ingestText(codes[index]);
    if (decoded) item = decoded;
  }
  assert.ok(item);
  assert.equal(utf8Decode(item.bytes), utf8Decode(bytes));
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.COMPLETE);
  session.dispose();
  receiver.dispose();
});

test('dense frames still decode with few pixels per module', async () => {
  const bytes = utf8Encode('small module test 小模块测试');
  for (const [version, ecc, scale] of [[10, 'M', 2], [20, 'M', 2], [26, 'M', 3], [40, 'M', 4]]) {
    const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version, ecc });
    const text = await session.frameText(0);
    assert.equal(readQr(buildMatrix(text, ecc), { scale, quiet: 4 }), text, `v${version} at ${scale}px per module`);
    session.dispose();
  }
});

test('decoding tolerates sensor noise and an imperfect quiet zone', async () => {
  const bytes = utf8Encode('noise tolerance test 抗噪测试');
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const matrix = buildMatrix(await session.frameText(0), 'M');
  const image = rasterize(matrix, { scale: 3, quiet: 3 });
  // Deterministic pseudo-random luminance jitter of up to 28 either way, like a webcam sensor.
  let x = 20261209;
  for (let i = 0; i < image.data.length; i += 4) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const jitter = ((x >>> 24) % 57) - 28;
    for (let c = 0; c < 3; c += 1) image.data[i + c] = Math.max(0, Math.min(255, image.data[i + c] + jitter));
  }
  const result = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
  assert.ok(result, 'a noisy capture still decodes');
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const item = await receiver.ingestText(result.data);
  assert.equal(utf8Decode(item.bytes), utf8Decode(bytes));
  session.dispose();
  receiver.dispose();
});

test('an unrelated QR code decodes and is then ignored by the receiver', async () => {
  const matrix = buildMatrix('HELLO WORLD 123', 'M');
  const text = readQr(matrix);
  assert.equal(text, 'HELLO WORLD 123');
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  assert.equal(await receiver.ingestText(text), null);
  assert.equal(receiver.snapshot().length, 0);
  receiver.dispose();
});

test('rasteriser paints exactly the dark modules inside a white quiet zone', () => {
  const text = 'UCAW50 TEST RASTER';
  const matrix = buildMatrix(text, 'M');
  const dark = matrix.dark.reduce((n, v) => n + v, 0);
  for (const [scale, quiet] of [[1, 0], [1, 4], [3, 2], [7, 4]]) {
    const image = rasterize(matrix, { scale, quiet });
    const side = (matrix.size + quiet * 2) * scale;
    assert.equal(image.width, side);
    assert.equal(image.height, side);
    assert.equal(image.data.length, side * side * 4);
    let black = 0;
    let white = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      assert.equal(image.data[i], image.data[i + 1]);
      assert.equal(image.data[i], image.data[i + 2]);
      assert.equal(image.data[i + 3], 255, 'fully opaque');
      if (image.data[i] === 0) black += 1;
      else {
        assert.equal(image.data[i], 255, 'only pure black and pure white');
        white += 1;
      }
    }
    assert.equal(black, dark * scale * scale);
    assert.equal(white + black, side * side);
    if (quiet > 0) {
      // The first quiet-zone rows are entirely white.
      for (let y = 0; y < quiet * scale; y += 1) {
        for (let x = 0; x < side; x += 1) assert.equal(image.data[(y * side + x) * 4], 255);
      }
    }
  }
  assert.throws(() => rasterize(matrix, { scale: 0 }), RangeError);
  assert.throws(() => rasterize(matrix, { quiet: -1 }), RangeError);
});

test('matrix builder reports overflow instead of throwing a string', () => {
  assert.throws(() => buildMatrix('A'.repeat(4297), 'L'), (e) => e.name === 'QrOverflowError');
  assert.throws(() => buildMatrix('abc', 'X'), RangeError);
  const big = buildMatrix('A'.repeat(4296), 'L');
  assert.equal(big.version, 40);
});

test('a frame never exceeds the capacity its version was chosen for', async () => {
  const capacity = frameCapacity(40, 'M');
  const session = await SenderSession.create({ kind: KIND.FILE, name: 'name.txt', bytes: new Uint8Array(2260), passphrase: PASSPHRASE, version: 40, ecc: 'M' });
  for (let index = 0; index < session.count; index += 1) {
    const text = await session.frameText(index);
    // 2260 bytes are 3390 Base45 characters; the 3391st character of the version cannot be used by Base45.
    assert.equal(text.length, 3390);
    assert.ok(text.length <= capacity.chars);
    assert.equal(text.length + 2 > capacity.chars, true, 'one more byte would not fit');
    const matrix = buildMatrix(text, 'M');
    assert.equal(matrix.version, 40);
  }
  session.dispose();
});
