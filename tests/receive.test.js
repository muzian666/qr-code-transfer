/**
 * The receiving side: codes that the camera or an image brings in, the check
 * against the other screen, the staging area, settings, and the guards that
 * destroy everything.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { base45Decode, base45Encode } from '../web/assets/js/util/base45.js';
import { KDF_IDS } from '../web/assets/js/protocol/frame.js';
import { createCameraStream, createCanvas, StandInEvent } from './helpers/stand-ins.js';
import { manualFrames } from './helpers/manual-sender.js';
import {
  asksBeforeLeaving,
  blur,
  buttonNamed,
  click,
  codeCanvas,
  confirmPassphrase,
  findButton,
  fingerprintOf,
  GENERATED,
  headerButton,
  notices,
  openDevice,
  openReceive,
  overlay,
  press,
  receivedItem,
  receivedItems,
  scanCodes,
  sendFile,
  sendText,
  sha256Hex,
  squeeze,
  squeezed,
  startCamera,
  startRelay,
  stopCamera,
  textIn,
  toasts,
  type,
  waitFor,
} from './helpers/drive.js';

const encode = (text) => new TextEncoder().encode(text);

// Test input only; not a credential for anything.
const OTHER_PASSPHRASE = 'a different unit-test pass phrase';

/** Makes a transfer on a device that is then switched off, and returns what its screen showed. */
async function sendFrom(make) {
  const sender = openDevice();
  const sent = await make(sender);
  sender.environment.dispose();
  return sent;
}

const MESSAGE = '接收地址: bc1qxy2gdyedcjh09qwe\n金额: 0.042 BTC';

function enterCheck(card, head, tail) {
  type(card.querySelector('input[aria-label="前 4 位"]'), head);
  type(card.querySelector('input[aria-label="后 4 位"]'), tail);
}

test('a message read through the camera arrives masked, and copies exactly', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment, window } = device;
  /** Everything a person or a screenshot could read off the page. */
  const exposed = () => document.documentElement.textContent + [...document.querySelectorAll('textarea')].map((area) => area.value).join('');

  const stream = await startCamera(device, sent);
  // The page keeps the passphrase in its canonical form: no dashes, upper case.
  assert.equal(app.receivePassphrase, sent.passphrase.replaceAll('-', ''), 'the passphrase is in use once it is confirmed');
  assert.ok(textIn(document.querySelector('#main .passfield .field-issue')).includes('口令已确认'));
  assert.ok([...document.querySelectorAll('#main .field__hint')].some((hint) => textIn(hint).startsWith('识别引擎：')), 'the decoding engine is named');
  assert.equal(document.querySelector('#main video').autoplay, true);
  assert.equal(document.querySelector('#main video').muted, true, 'the camera never brings a microphone along');

  const card = await receivedItem(document);
  stopCamera(document);
  assert.equal(stream.stopped, 1, 'the camera is released');
  assert.equal(document.querySelector('#main video').srcObject, null);
  assert.equal(buttonNamed(document.querySelector('#main'), '停止扫描').hidden, true);

  assert.ok(squeezed(card.querySelector('.item__title')).includes('文本消息'));
  assert.ok(!exposed().includes('0.042'), 'the plaintext is not in the page while it is masked');
  assert.equal(app.staging.count(), 1);
  assert.equal(document.getElementById('staging-count').hidden, false);
  assert.equal(squeezed(document.getElementById('staging-count')), '1');
  assert.ok(notices(document).some((notice) => notice.includes('接收完成')));
  assert.equal(document.querySelector('#main .progress').hidden, true, 'the progress box goes away once the transfer is complete');

  click(buttonNamed(card, '复制'));
  await waitFor(() => environment.clipboard.length === 1, 'the copy');
  assert.deepEqual(environment.clipboard, [MESSAGE]);
  assert.equal(card.querySelector('textarea'), null, 'copying does not reveal anything');

  // Shown on request; hidden again whenever the user looks away.
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
  assert.ok(card.querySelector('textarea').hasAttribute('readonly'), 'there to read, not to edit');
  assert.ok(exposed().includes('0.042'), 'shown on request');
  blur(window);
  assert.equal(card.querySelector('textarea'), null, 'masked when the window loses focus');
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new StandInEvent('visibilitychange'));
  assert.equal(card.querySelector('textarea'), null, 'masked when the page is hidden');
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });

  // For text the checksum is optional, and it is never shown before it is checked.
  const digest = sha256Hex(encode(MESSAGE));
  assert.ok(!exposed().includes(digest.slice(0, 8)), 'the checksum is not shown before it is checked');
  const disclosure = card.querySelector('details');
  disclosure.open = true;
  disclosure.dispatchEvent(new StandInEvent('toggle'));
  assert.equal(buttonNamed(card, '确认').disabled, true);
  enterCheck(card, '0000', digest.slice(-4));
  click(buttonNamed(card, '确认'));
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致'));
  enterCheck(card, digest.slice(0, 4), digest.slice(-4));
  press(card.querySelector('input[aria-label="后 4 位"]'), 'Enter');
  // The check replaces itself: nothing left to enter, and the checksum now on show.
  assert.equal(card.querySelector('.verify'), null, 'the check is offered once');
  assert.equal(app.staging.list()[0].verified, true);
  assert.ok(squeezed(card.querySelector('.fingerprint')).includes(`${digest.slice(0, 4)}····${digest.slice(-4)}`));
  assert.ok(toasts(document).includes('校验一致：内容与发送端显示的校验码相符。'), 'the result is said out loud');
  assert.ok(!exposed().includes(digest), 'only the two ends are on show');
  click(buttonNamed(card, '完整SHA-256'));
  assert.ok(squeeze(exposed()).includes(digest), 'the whole checksum on request');
  // Still masked, as before.
  assert.equal(card.querySelector('textarea'), null);

  // Leaving the view forgets the passphrase; what arrived stays, for forwarding.
  click(document.querySelector('#main .btn--back'));
  assert.equal(app.receivePassphrase, null);
  assert.equal(app.staging.count(), 1);
  assert.ok(squeezed(document.querySelector('#main')).includes('暂留区里有1项'), 'the home view points at the staging area');
  assert.equal(app.hasContent(), true);
  openReceive(device);
  assert.equal(document.querySelector('#main input[type=password]').value, '', 'the passphrase is not carried back');
});

test('the passphrase goes in without its dashes, in lower case, with spaces instead', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const groups = sent.passphrase.split('-');
  await startCamera(device, { passphrase: groups.join(' ').toLowerCase(), frames: sent.frames });
  assert.equal(app.receivePassphrase, groups.join(''), 'one passphrase, however it was typed');
  assert.ok(textIn(document.querySelector('#main .passfield .field-issue')).includes('口令已确认'));
  assert.ok([...document.querySelectorAll('#main .field__hint')].some((hint) => textIn(hint).includes('不区分大小写')), 'the page says it may be typed either way');

  const card = await receivedItem(document);
  stopCamera(document);
  assert.ok(squeezed(card.querySelector('.item__title')).includes('文本消息'));
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));
});

test('a passphrase made of symbols only is not a passphrase', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  openReceive(device);
  const issue = document.querySelector('#main .passfield .field-issue');
  // Confirmed with symbols only: nothing is adopted, and the page says why.
  confirmPassphrase(document, ' -- .. ');
  assert.equal(app.receivePassphrase, null);
  assert.ok(textIn(issue).includes('至少要有一个字母或数字'), squeezed(issue));
  assert.ok(!textIn(issue).includes('口令已确认'));

  // So the codes arrive as encrypted ones that wait for a passphrase, and
  // nothing can be tried against them, let alone rejected.
  await scanCodes(device, sent.frames);
  await waitFor(() => app.receiver.snapshot().length === 1, 'the codes to be noticed');
  assert.equal(app.receiver.snapshot()[0].state, 'awaiting-passphrase');
  assert.equal(receivedItems(document).length, 0);
  assert.ok(textIn(issue).includes('至少要有一个字母或数字'), squeezed(issue));
  assert.equal(document.activeElement, document.querySelector('#main input[type=password]'));

  // The real one, in lower case and with dots where the dashes were, is taken as it is.
  confirmPassphrase(document, sent.passphrase.toLowerCase().replaceAll('-', '.'));
  assert.equal(app.receivePassphrase, sent.passphrase.replaceAll('-', ''));
  const card = await receivedItem(document);
  stopCamera(document);
  assert.ok(squeezed(card.querySelector('.item__title')).includes('文本消息'));
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));
});

test('a wrong passphrase is reported, and the right one then completes', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  await startCamera(device, { passphrase: OTHER_PASSPHRASE, frames: sent.frames });

  await waitFor(() => textIn(document.querySelector('#main .passfield .field-issue')).includes('口令不正确'), 'the rejection');
  assert.equal(receivedItems(document).length, 0, 'nothing is delivered');
  assert.equal(app.staging.count(), 0);
  assert.ok(notices(document).some((notice) => notice.includes('口令不正确')));
  assert.ok(squeezed(document.querySelector('#main .progress')).includes('口令不正确'), 'the progress box names the waiting transfer');
  assert.equal(document.activeElement, document.querySelector('#main input[type=password]'), 'the passphrase field is focused for another try');
  // Typing clears the complaint; the new passphrase is tried only once it is confirmed.
  type(document.querySelector('#main input[type=password]'), 'ab');
  assert.equal(textIn(document.querySelector('#main .passfield .field-issue')), '');

  confirmPassphrase(document, sent.passphrase);
  await receivedItem(document);
  stopCamera(document);
  assert.equal(app.staging.count(), 1, 'only the transfer made under the right passphrase arrives');
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));
});

test('a transfer that was not encrypted arrives with no passphrase at all, and is marked as such', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE, { encrypted: false }));
  assert.equal(sent.passphrase, null);

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  await startCamera(device, { frames: sent.frames });
  assert.equal(app.receivePassphrase, null, 'no passphrase was given');
  const card = await receivedItem(document);
  stopCamera(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));
  // Received as anything else is, and marked, because nothing but the checksum says where it came from.
  assert.equal(app.staging.list()[0].encrypted, false);
  assert.equal(textIn(card.querySelector('.item__title')), '文本消息');
  const chips = () => [...card.querySelectorAll('.chip')].map((chip) => squeezed(chip));
  assert.deepEqual(chips(), ['未加密']);
  assert.ok(notices(document).some((notice) => notice.includes('这次传输没有加密')), 'said out loud');
  assert.ok(squeezed(document.querySelector('#main .callout--warn')).includes('核对校验码'));
  assert.ok(textIn(card.querySelector('details summary')).includes('未加密'), 'and the checksum is recommended');

  // The checksum still checks it against the sending screen, and is then shown as done.
  const digest = sha256Hex(encode(MESSAGE));
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
  card.querySelector('details').open = true;
  card.querySelector('details').dispatchEvent(new StandInEvent('toggle'));
  enterCheck(card, digest.slice(0, 4), digest.slice(-4));
  click(buttonNamed(card, '确认'));
  assert.deepEqual(chips(), ['未加密', '已核对']);
  assert.equal(app.staging.list()[0].verified, true);

  // The staging area lists it with the same mark.
  headerButton(document, 'btn-staging');
  assert.equal(textIn(document.querySelector('#layer-root .drawer .item .chip--warn')), '未加密');
  press(document.activeElement, 'Escape');
});

test('what was encrypted is not marked, and a passphrase already typed does not get in the way of what was not', async (t) => {
  const sealed = await sendFrom((device) => sendText(device, '加密的那一段'));
  const clear = await sendFrom((device) => sendText(device, '没有加密的那一段', { encrypted: false }));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  await startCamera(device, { passphrase: sealed.passphrase, frames: sealed.frames });
  await receivedItem(document);
  assert.equal(app.staging.list()[0].encrypted, true);
  assert.equal(document.querySelector('#main .item .chip--warn'), null, 'nothing to warn about');
  assert.equal(textIn(document.querySelector('#main .callout--ok')), '接收完成。可以复制，或转发给下一台设备。');

  // The passphrase is still in use. A transfer that needs none is not asked about it.
  stopCamera(document);
  await scanCodes(device, clear.frames);
  await waitFor(() => app.staging.count() === 2, 'the unencrypted transfer to arrive');
  stopCamera(document);
  assert.equal(app.staging.count(), 2);
  assert.equal(app.staging.list()[0].encrypted, false);
  assert.deepEqual(app.staging.list()[0].bytes, encode('没有加密的那一段'));
  assert.equal(app.receivePassphrase, sealed.passphrase.replaceAll('-', ''), 'the passphrase is where it was left');
  assert.equal(app.receiver.snapshot().some((transfer) => transfer.error), false);
});

test('a file that was not encrypted still waits for the checksum before it can be downloaded', async (t) => {
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '钱包地址 备份.txt', { type: 'text/plain' });
  const sent = await sendFrom((device) => sendFile(device, file, { encrypted: false }));
  const digest = sha256Hex(bytes);

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  await startCamera(device, { frames: sent.frames });
  const card = await receivedItem(document);
  stopCamera(document);
  assert.equal(findButton(card, '下载文件'), null, 'nothing can be downloaded before the check');
  const chips = () => [...card.querySelectorAll('.chip')].map((chip) => squeezed(chip));
  assert.deepEqual(chips(), ['未加密', '待核对']);
  click(buttonNamed(card, '核对校验码'));
  enterCheck(card, digest.slice(0, 4), digest.slice(-4));
  click(buttonNamed(card, '确认'));
  assert.deepEqual(chips(), ['未加密', '已核对']);
  click(buttonNamed(card, '下载文件'));
  assert.deepEqual(new Uint8Array(await environment.downloads[0].arrayBuffer()), bytes);
});

test('a forwarded item goes out the same way by default: with no passphrase unless one is asked for', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE, { encrypted: false }));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document } = device;
  await startCamera(device, { frames: sent.frames });
  const card = await receivedItem(document);
  stopCamera(document);
  click(buttonNamed(card, '转发'));
  const view = document.querySelector('#main .view');
  assert.equal(view.querySelector('.passfield').hidden, true, 'nothing is asked for');
  assert.equal(view.querySelector('.callout--warn').hidden, false, 'and the page says what will happen');
  const relayed = await startRelay(device, { encrypted: false });
  assert.equal(relayed.passphrase, null);
  assert.equal(base45Decode(relayed.frames[0].text)[4], KDF_IDS.NONE);

  const third = openDevice();
  t.after(() => third.environment.dispose());
  await startCamera(third, { frames: relayed.frames });
  const thirdCard = await receivedItem(third.document);
  stopCamera(third.document);
  click(buttonNamed(thirdCard, '显示'));
  assert.equal(thirdCard.querySelector('textarea').value, MESSAGE);
  assert.equal(third.app.staging.list()[0].encrypted, false);
});

test('a transfer made by the first version of the page still arrives, with its passphrase as it was shown', async (t) => {
  // A policy test string, not a credential for anything.
  const typed = 'UnitTest-Code 42';
  const { frames } = await manualFrames({ bytes: encode(MESSAGE), passphrase: typed, kdfId: KDF_IDS.ARGON2ID_V1 });

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const codes = frames.map((text) => ({ canvas: codeCanvas(text) }));
  // In another case it is not the passphrase of that transfer, and the page says why.
  await startCamera(device, { passphrase: typed.toLowerCase(), frames: codes });
  const issue = document.querySelector('#main .passfield .field-issue');
  await waitFor(() => textIn(issue).includes('口令不正确'), 'the rejection');
  assert.ok(textIn(issue).includes('旧版本'), squeezed(issue));
  assert.ok(notices(document).some((notice) => notice.includes('区分大小写和符号')), 'the status line says the same');
  assert.equal(receivedItems(document).length, 0);

  // As it was shown on the old sending screen, it opens.
  confirmPassphrase(document, typed);
  assert.equal(app.receivePassphrase, 'UNITTESTCODE42', 'the page keeps the passphrase in its canonical form');
  const card = await receivedItem(document);
  stopCamera(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));
});

test('a file read through the camera is checked against the other screen before it can be downloaded', async (t) => {
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '钱包地址 备份.txt', { type: 'text/plain' });
  const sent = await sendFrom((device) => sendFile(device, file));
  const digest = sha256Hex(bytes);

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  const page = () => document.documentElement.textContent;
  await startCamera(device, sent);

  const card = await receivedItem(document);
  stopCamera(document);
  assert.ok(squeezed(card.querySelector('.item__title')).includes('钱包地址备份.txt'));
  assert.ok(squeezed(card.querySelector('.chip')).includes('待核对'));
  assert.equal(findButton(card, '下载文件'), null, 'nothing can be downloaded yet');
  for (const part of [digest.slice(0, 8), digest.slice(-8)]) {
    assert.ok(!page().includes(part), 'the checksum is not shown before it is checked');
  }

  // The check.
  click(buttonNamed(card, '核对校验码'));
  const confirm = buttonNamed(card, '确认');
  assert.equal(confirm.disabled, true, 'both halves are needed');
  type(card.querySelector('input[aria-label="前 4 位"]'), 'zz!!');
  assert.equal(card.querySelector('input[aria-label="前 4 位"]').value, '', 'only hexadecimal characters get through');
  type(card.querySelector('input[aria-label="前 4 位"]'), 'AB');
  assert.equal(confirm.disabled, true, 'four characters each');
  type(card.querySelector('input[aria-label="后 4 位"]'), digest.slice(-4));
  assert.equal(confirm.disabled, true);
  type(card.querySelector('input[aria-label="前 4 位"]'), '0000');
  assert.equal(confirm.disabled, false);
  click(confirm);
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致'));
  assert.equal(card.querySelector('input[aria-label="前 4 位"]').value, '', 'the wrong entry is cleared for another try');
  assert.equal(findButton(card, '下载文件'), null, 'a failed check still gives no download');
  for (const part of [digest.slice(0, 8), digest.slice(-8)]) assert.ok(!page().includes(part));

  enterCheck(card, digest.slice(0, 4).toLowerCase(), digest.slice(-4));
  click(confirm);
  assert.equal(card.querySelector('.verify'), null, 'the check is done with');
  assert.ok(toasts(document).includes('校验一致：内容与发送端显示的校验码相符。'));
  assert.equal(app.staging.list()[0].verified, true);
  assert.ok(squeezed(card.querySelector('.chip')).includes('已核对'));
  assert.equal(squeezed(card.querySelector('.fingerprint')), fingerprintOf(digest));
  assert.equal(document.activeElement, buttonNamed(card, '下载文件'), 'focus moves on to what comes next');

  // The download: the bytes as sent, under the sanitised name, forced to a byte stream.
  assert.equal(environment.downloads.length, 0);
  click(buttonNamed(card, '下载文件'));
  assert.equal(environment.downloads.length, 1);
  assert.equal(environment.downloads[0].type, 'application/octet-stream');
  assert.deepEqual(new Uint8Array(await environment.downloads[0].arrayBuffer()), bytes);
  assert.deepEqual(document._followedLinks, [{ href: 'blob:stand-in/1', download: '钱包地址 备份.txt' }]);
  assert.deepEqual(document._commands, [], 'no legacy clipboard or command tricks');
});

test('a code read from an image file is received without a camera', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  // This browser offers no camera at all.
  assert.ok(squeezed(document.getElementById('statusline')).includes('不支持调用摄像头'));
  const view = openReceive(device);
  assert.equal(buttonNamed(view, '开始扫描').hidden, true);
  assert.ok(notices(document).some((notice) => notice.includes('无法调用摄像头')));
  confirmPassphrase(document, sent.passphrase);

  const picker = view.querySelector('input[type=file]');
  assert.equal(picker.accept, 'image/*');
  assert.equal(picker.multiple, true);
  const image = new File(['a picture of a code'], 'code.png', { type: 'image/png' });
  environment.imageBitmaps.set(image, sent.frames[0].canvas);
  picker.files = [image];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  const card = await receivedItem(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));

  // An image without a code says so, instead of failing quietly.
  const blank = new File(['a picture of nothing'], 'blank.png', { type: 'image/png' });
  environment.imageBitmaps.set(blank, createCanvas());
  picker.files = [blank];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  await waitFor(() => notices(document).some((notice) => notice.includes('没有识别到二维码')), 'the empty-image notice');
  assert.equal(app.staging.count(), 1);
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
});

test('codes that belong to nobody, or to a newer protocol, are handled without harm', async (t) => {
  const sent = await sendFrom((device) => sendText(device, 'version probe'));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;

  const stream = await startCamera(device, { passphrase: sent.passphrase, frames: [{ canvas: codeCanvas('HELLO WORLD 123') }] });
  await sleep(400);
  assert.equal(receivedItems(document).length, 0);
  assert.equal(app.staging.count(), 0);
  assert.deepEqual(notices(document), [], 'a foreign code is ignored without a word');

  // The same code, with the bytes that name the protocol version and the key derivation changed.
  for (const [offset, value, expected] of [
    [3, 0x02, '更新版本'],
    [4, 0x7f, '不支持的保护方式'],
  ]) {
    const frame = base45Decode(sent.frames[0].text);
    frame[offset] = value;
    stream.frame = codeCanvas(base45Encode(frame));
    await waitFor(() => notices(document).some((notice) => notice.includes(expected)), expected);
  }
  assert.equal(app.staging.count(), 0);

  // Once more, claiming to be unencrypted: its ciphertext is not read as plaintext, the
  // transfer is none the worse, and the real frame still arrives.
  const asClear = base45Decode(sent.frames[0].text);
  asClear[4] = KDF_IDS.NONE;
  stream.frame = codeCanvas(base45Encode(asClear));
  await waitFor(() => notices(document).some((notice) => notice.includes('未加密二维码，已忽略')), 'the forged frame to be dropped');
  assert.equal(app.staging.count(), 0);
  assert.ok(app.receiver.snapshot().every((transfer) => transfer.state !== 'failed'), 'nothing is left failed');
  stream.frame = sent.frames[0].canvas;
  const card = await receivedItem(document);
  stopCamera(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode('version probe'));
  assert.equal(app.staging.list()[0].encrypted, true, 'and it is not mistaken for the forged frame');
});

test('a camera that will not open is explained, and a simpler request is tried first', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  const view = openReceive(device);
  const start = buttonNamed(view, '开始扫描');
  const running = () => buttonNamed(view, '停止扫描').hidden === false;

  for (const [name, expected] of [
    ['NotAllowedError', '权限被拒绝'],
    ['NotFoundError', '未检测到摄像头'],
    ['NotReadableError', '无法读取'],
    ['OverconstrainedError', '没有符合要求的摄像头'],
  ]) {
    environment.getUserMedia = async () => {
      throw Object.assign(new Error(name), { name });
    };
    click(start);
    await waitFor(() => notices(document).some((notice) => notice.includes(expected)), expected);
    assert.equal(app.busy, false, 'nothing is running');
    assert.equal(start.hidden, false, 'the start control is back');
    assert.equal(running(), false);
  }

  // When the first request cannot be satisfied, the camera is asked again without demands.
  const requests = [];
  environment.getUserMedia = async (constraints) => {
    requests.push(constraints);
    if (requests.length === 1) throw Object.assign(new Error('OverconstrainedError'), { name: 'OverconstrainedError' });
    return createCameraStream();
  };
  click(start);
  await waitFor(running, 'the camera to start with the simpler request');
  assert.deepEqual(requests[1], { audio: false, video: true });
  stopCamera(document);
});

test('a page that is not a secure context offers no camera, and says why', async (t) => {
  const device = openDevice({ insecure: true });
  t.after(() => device.environment.dispose());
  const { document, environment } = device;
  assert.ok(squeezed(document.getElementById('statusline')).includes('非安全上下文'));
  assert.ok(document.getElementById('statusline').classList.contains('statusline--warn'));
  const view = openReceive(device);
  assert.equal(buttonNamed(view, '开始扫描').hidden, true);
  assert.ok(notices(document).some((notice) => notice.includes('HTTPS打开')), notices(document).join(' | '));
  // Even a browser that would allow it is not asked.
  const requests = [];
  environment.getUserMedia = async (constraints) => {
    requests.push(constraints);
    return createCameraStream();
  };
  assert.equal(requests.length, 0);
});

test('leaving the receive view while the camera is still starting closes the camera', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  const view = openReceive(device);
  confirmPassphrase(document, OTHER_PASSPHRASE);
  let open = null;
  environment.getUserMedia = () =>
    new Promise((resolve) => {
      open = resolve;
    });

  const start = buttonNamed(view, '开始扫描');
  click(start);
  assert.equal(start.disabled, true);
  assert.ok(squeezed(start).includes('正在打开摄像头'));

  click(document.querySelector('#main .btn--back'));
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.hasContent(), false, 'the passphrase is not kept');

  // The permission prompt is answered only now.
  const stream = createCameraStream();
  open(stream);
  await waitFor(() => stream.stopped === 1, 'the camera to be closed');
  assert.equal(app.busy, false, 'the page is not left thinking a scan is running');
  assert.equal(document.querySelector('video'), null);
});

test('the staging area keeps what arrived, forwards it under a new passphrase, and lets it be deleted', async (t) => {
  const first = await sendFrom((device) => sendText(device, MESSAGE));
  const second = await sendFrom((device) => sendText(device, '第二段内容，经过同一个接收端。'));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;

  // Two transfers in a row on one device, each under its own passphrase.
  await startCamera(device, first);
  await receivedItem(document);
  stopCamera(document);
  confirmPassphrase(document, second.passphrase);
  await scanCodes(device, second.frames);
  await waitFor(() => receivedItems(document).length === 2, 'the second item');
  stopCamera(document);
  assert.equal(app.staging.count(), 2);

  // The drawer.
  headerButton(document, 'btn-staging');
  let drawer = document.querySelector('#layer-root .drawer');
  assert.ok(squeezed(drawer).includes('2项'), squeezed(drawer));
  let cards = drawer.querySelectorAll('.item');
  assert.equal(cards.length, 2, 'both items');
  assert.equal(document.activeElement, buttonNamed(drawer, '清空全部'), 'focus moved into the drawer');
  // Escape closes it and gives the focus back.
  press(document.activeElement, 'Escape');
  assert.equal(document.querySelector('.drawer'), null);
  assert.equal(document.activeElement, document.getElementById('btn-staging'));

  // Deleting takes a second click, and zeroes what was held.
  headerButton(document, 'btn-staging');
  drawer = document.querySelector('#layer-root .drawer');
  cards = drawer.querySelectorAll('.item');
  const [newest, older] = app.staging.list();
  const olderBytes = older.bytes;
  const remove = buttonNamed(cards[1], '删除');
  click(remove);
  assert.ok(squeezed(remove).includes('确认删除'));
  assert.equal(app.staging.count(), 2, 'one click changes nothing');
  click(remove);
  assert.equal(app.staging.count(), 1);
  assert.ok(olderBytes.every((byte) => byte === 0), 'the buffer is zeroed');
  assert.equal(squeezed(document.querySelector('#layer-root .drawer')).includes('1项'), true);
  assert.equal(newest.bytes.every((byte) => byte === 0), false, 'the other item is untouched');

  // Forwarding the rest: a new passphrase, and the staging item is read, not copied out.
  click(buttonNamed(document.querySelector('#layer-root .drawer .item'), '转发'));
  assert.equal(document.querySelector('.drawer'), null, 'the drawer makes way');
  const view = document.querySelector('#main .view');
  assert.equal(squeezed(view.querySelector('h1')), '转发暂留区内容');
  assert.equal(view.querySelector('textarea'), null, 'nothing to retype');
  assert.equal(view.querySelector('[aria-label="内容类型"]'), null, 'and nothing to choose');
  assert.ok(textIn(view.querySelector('.file-summary')).includes('将按下面的保护方式重新生成二维码'));
  const relayed = await startRelay(device);
  assert.match(relayed.passphrase, GENERATED);
  assert.notEqual(relayed.passphrase, second.passphrase, 'a relay is a new transfer, under a new passphrase');
  // While the sender reads the item, removing it must not zero the buffer under it.
  app.staging.remove(newest.id);
  assert.equal(newest.bytes.every((byte) => byte === 0), false, 'still being read');
  click(document.querySelector('.stage__controls .btn--danger'));
  assert.ok(newest.bytes.every((byte) => byte === 0), 'zeroed as soon as nobody reads it');
  assert.equal(app.staging.count(), 0);
  device.environment.dispose();

  // The third device gets the same text, under the new passphrase only.
  const third = openDevice();
  t.after(() => third.environment.dispose());
  const { document: thirdDocument, app: thirdApp } = third;
  await startCamera(third, relayed);
  const card = await receivedItem(thirdDocument);
  stopCamera(thirdDocument);
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, '第二段内容，经过同一个接收端。');
  assert.equal(thirdApp.staging.count(), 1);

  // Clearing the staging area takes an armed click and then a confirmation.
  headerButton(thirdDocument, 'btn-staging');
  let clearAll = buttonNamed(overlay(thirdDocument), '清空全部');
  click(clearAll);
  assert.ok(squeezed(clearAll).includes('确认清空'));
  assert.equal(thirdApp.staging.count(), 1, 'arming changes nothing');
  click(clearAll);
  let dialog = overlay(thirdDocument);
  assert.ok(squeezed(dialog).includes('暂留区里的1项内容将立即销毁'));
  click(buttonNamed(dialog, '取消'));
  assert.equal(thirdApp.staging.count(), 1, 'cancelling keeps it');

  headerButton(thirdDocument, 'btn-staging');
  clearAll = buttonNamed(overlay(thirdDocument), '清空全部');
  click(clearAll);
  click(clearAll);
  click(overlay(thirdDocument).querySelector('.btn--danger'));
  await waitFor(() => thirdApp.staging.count() === 0, 'the staging area to be emptied');
  assert.equal(overlay(thirdDocument), null, 'the drawer closes on an empty area');
  assert.equal(thirdDocument.getElementById('staging-count').hidden, true);
  headerButton(thirdDocument, 'btn-staging');
  assert.ok(squeezed(overlay(thirdDocument)).includes('暂留区是空的'));
});

test('settings change this page while it is open', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  headerButton(document, 'btn-settings');
  let dialog = document.querySelector('#layer-root .dialog');
  assert.ok(squeezed(dialog).includes('刷新后一切恢复默认'));
  const [mask, sound] = dialog.querySelectorAll('[role=switch]');
  assert.equal(sound.getAttribute('aria-checked'), 'true');
  click(sound);
  assert.equal(sound.getAttribute('aria-checked'), 'false');
  assert.equal(app.settings.sound, false);
  click(mask);
  assert.equal(app.settings.maskOnBlur, false);

  const [wipe, size, ecc, protection, interval] = dialog.querySelectorAll('select');
  assert.deepEqual(
    [wipe, size, ecc, protection, interval].map((select) => select.getAttribute('aria-label')),
    ['无操作时自动清空', '默认二维码尺寸', '默认纠错级别', '保护方式', '默认切换间隔'],
  );
  // Nothing is encrypted until the operator asks for a passphrase.
  assert.equal(protection.value, 'none');
  for (const [select, value, setting, expected] of [
    [wipe, '0', 'autoWipeMinutes', 0],
    [size, 'xl', 'qrSize', 'xl'],
    [ecc, 'H', 'ecc', 'H'],
    [protection, 'passphrase', 'protection', 'passphrase'],
    [interval, '400', 'intervalMs', 400],
  ]) {
    select.value = value;
    select.dispatchEvent(new StandInEvent('change', { bubbles: true }));
    assert.equal(app.settings[setting], expected);
  }
  click(buttonNamed(dialog, '完成'));
  assert.equal(document.querySelector('.dialog'), null);
  assert.equal(document.activeElement, document.getElementById('btn-settings'), 'focus returns to where it came from');

  // The send view starts from these settings.
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  const selects = view.querySelectorAll('select');
  assert.deepEqual(
    selects.map((select) => [select.getAttribute('aria-label'), select.value]),
    [
      ['二维码尺寸', 'xl'],
      ['纠错级别', 'H'],
      ['切换间隔', '400'],
    ],
  );
  assert.equal(view.querySelector('.passfield').hidden, false, 'the passphrase is asked for, as chosen');
  type(view.querySelector('textarea'), 'hello');
  assert.match(textIn(view.querySelector('.summary')), /^保护方式口令加密帧数1/);

  // Chosen in the dialog while the sending page is open, it shows there too, so that what the page
  // shows is always what will be sent.
  headerButton(document, 'btn-settings');
  dialog = document.querySelector('#layer-root .dialog');
  const again = dialog.querySelector('select[aria-label="保护方式"]');
  again.value = 'none';
  again.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  assert.equal(view.querySelector('.passfield').hidden, false, 'nothing changes behind a dialog that is still open');
  click(buttonNamed(dialog, '完成'));
  assert.equal(view.querySelector('.passfield').hidden, true);
  assert.equal(view.querySelector('.callout--warn').hidden, false);
  assert.match(textIn(view.querySelector('.summary')), /^保护方式不加密/);
  assert.equal(buttonNamed(view, '开始传输').disabled, false, 'with no passphrase, there is nothing to wait for');
});

test('wipe and the idle timer destroy everything, and a transfer in progress is never interrupted', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, window } = device;

  // A passphrase on its own can be wiped, though it is not worth a prompt when leaving.
  openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  assert.equal(app.hasContent(), true);
  assert.equal(asksBeforeLeaving(window), false, 'a passphrase on its own is not work worth a prompt');
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .btn--danger'));
  await waitFor(() => app.receivePassphrase === null, 'the wipe');
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');

  // Receive something and let it sit.
  await startCamera(device, sent);
  await receivedItem(document);
  stopCamera(document);
  assert.equal(asksBeforeLeaving(window), true);
  const held = app.staging.list()[0].bytes;
  const realNow = Date.now;
  let ahead = 0;
  Date.now = () => realNow() + ahead;
  t.after(() => {
    Date.now = realNow;
  });
  app.settings.autoWipeMinutes = 5;

  ahead = 4 * 60_000 + 5_000;
  app._checkIdle();
  assert.equal(app.staging.count(), 1, 'not yet');
  assert.ok(toasts(document).some((toast) => toast.includes('再有1分钟')));

  ahead = 5 * 60_000 + 1_000;
  app._checkIdle();
  assert.equal(app.staging.count(), 0, 'destroyed once the time is up');
  assert.ok(held.every((byte) => byte === 0));
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.ok(toasts(document).some((toast) => toast.includes('自动清空')));

  // A transfer being shown is never cut short by the idle timer.
  ahead = 0;
  app.idleReset();
  await sendText(device, 'in progress');
  ahead = 60 * 60_000;
  app._checkIdle();
  assert.ok(document.querySelector('.stage'), 'the codes are still being shown');

  // Leaving the page for good destroys everything; coming back through the
  // back/forward cache starts over from an empty page.
  window.dispatchEvent(new StandInEvent('pagehide'));
  assert.equal(document.getElementById('main').childElementCount, 0);
  assert.equal(app.view, null);
  assert.equal(app.staging.count(), 0);
  assert.equal(asksBeforeLeaving(window), false);
  window.dispatchEvent(new StandInEvent('pageshow', { persisted: true }));
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
});
