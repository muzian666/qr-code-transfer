/**
 * The receiving side: codes that the camera or an image brings in, the check
 * against the other screen, the staging area, settings, and the guards that
 * destroy everything.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { base45Decode, base45Encode } from '../web/assets/js/util/base45.js';
import { KDF_IDS } from '../web/assets/js/protocol/frame.js';
import { KIND } from '../web/assets/js/protocol/message.js';
import { checkCodeHex } from '../web/assets/js/protocol/checkcode.js';
import { createCameraStream, createCanvas, imageFile, StandInEvent } from './helpers/stand-ins.js';
import { manualFrames } from './helpers/manual-sender.js';
import {
  asksBeforeLeaving,
  blur,
  buttonNamed,
  checkParts,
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
  setTextCheck,
  sha256Hex,
  squeeze,
  squeezed,
  startCamera,
  startRelay,
  stopCamera,
  textIn,
  toasts,
  type,
  verifyWith,
  waitFor,
} from './helpers/drive.js';

const encode = (text) => new TextEncoder().encode(text);

// Test input only; not a credential for anything.
const OTHER_PASSPHRASE = 'a different unit-test pass phrase';

/** What the page adds once a transfer has arrived and the camera went off with it. */
const CAMERA_OFF = '摄像头已自动关闭，需要再接收时再点「开始扫描」。';

/** Makes a transfer on a device that is then switched off, and returns what its screen showed. The device is switched off even when making the transfer fails: a page left on would keep its timers running. */
async function sendFrom(make) {
  const sender = openDevice();
  try {
    return await make(sender);
  } finally {
    sender.environment.dispose();
  }
}

const MESSAGE = '接收地址: bc1qxy2gdyedcjh09qwe\n金额: 0.042 BTC';

const chips = (card) => [...card.querySelectorAll('.chip')].map((chip) => squeezed(chip));

test('with the setting on, a message read through the camera stays hidden until its check code is compared, then shows and copies exactly', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment, window } = device;
  /** Everything a person or a screenshot could read off the page. */
  const exposed = () => document.documentElement.textContent + [...document.querySelectorAll('textarea')].map((area) => area.value).join('');

  // A text waits for its check code only when the operator has asked for it.
  assert.equal(app.settings.checkTexts, false, 'and by default they have not');
  setTextCheck(document, true);
  assert.equal(app.settings.checkTexts, true);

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
  // Nothing shows where a text came from, encrypted or not: it waits for the check like a file does.
  assert.deepEqual(chips(card), ['待核对']);
  assert.equal(findButton(card, '显示'), null, 'the text cannot be shown before the check');
  assert.equal(findButton(card, '复制'), null, 'and not copied either');
  assert.ok(!exposed().includes('0.042'), 'the plaintext is not in the page while it is unchecked');
  assert.equal(app.staging.count(), 1);
  assert.equal(document.getElementById('staging-count').hidden, false);
  assert.equal(squeezed(document.getElementById('staging-count')), '1');
  assert.ok(notices(document).some((notice) => notice.includes('接收完成')));
  assert.ok(notices(document).some((notice) => notice.includes('通过后才能显示和复制')), 'and it says what comes next');
  assert.equal(document.querySelector('#main .progress').hidden, true, 'the progress box goes away once the transfer is complete');

  // The check: eight characters at each end, read off the sending screen. Before the comparison
  // the page holds neither end of the code, wherever a screenshot could read it.
  const { head, tail } = checkParts(sent.fingerprint);
  const shownText = () => squeeze(exposed()).toUpperCase();
  for (const part of [head, tail]) assert.equal(shownText().includes(part), false, 'the check code is not in the page before it is compared');
  click(buttonNamed(card, '核对校验码'));
  const first = card.querySelector('input[aria-label="前 8 位"]');
  const last = card.querySelector('input[aria-label="后 8 位"]');
  const confirm = buttonNamed(card, '确认');
  assert.equal(first.getAttribute('maxlength'), '8');
  assert.equal(confirm.disabled, true);
  type(first, 'zz!!');
  assert.equal(first.value, '', 'only hexadecimal characters get through');
  type(first, head.toLowerCase().slice(0, 4));
  assert.equal(confirm.disabled, true, 'eight characters each');
  assert.equal(document.activeElement, first, 'the first half is not complete yet');
  type(first, head.toLowerCase());
  assert.equal(first.value, head, 'typed in lower case, kept in upper');
  assert.equal(confirm.disabled, true, 'both halves are needed');
  assert.equal(document.activeElement, last, 'the focus moves on once the first half is complete');
  type(last, tail.toLowerCase());
  assert.equal(confirm.disabled, false, 'both halves complete: the comparison can be made');
  type(first, '00000000');
  assert.equal(confirm.disabled, false);
  click(confirm);
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致'));
  assert.equal(first.value, '', 'the wrong entry is cleared for another try');
  assert.equal(findButton(card, '显示'), null, 'a failed check still shows nothing');
  for (const part of [head, tail]) assert.equal(shownText().includes(part), false);

  enterCheck(card, head, tail);
  press(last, 'Enter');
  // The check replaces itself: nothing left to enter, and the check code now on show.
  assert.equal(card.querySelector('.verify'), null, 'the check is offered once');
  assert.equal(app.staging.list()[0].verified, true);
  assert.deepEqual(chips(card), ['已核对']);
  assert.ok(squeezed(card.querySelector('.fingerprint')).includes(`${head}····${tail}`));
  assert.ok(toasts(document).includes('校验一致：与发送端显示的校验码相符。'), 'the result is said out loud');
  assert.ok(card.querySelector('.hash').hidden, 'only the two ends are on show; the whole code waits to be asked for');
  click(buttonNamed(card, '完整SHA-256'));
  assert.equal(card.querySelector('.hash').hidden, false);
  assert.ok(shownText().includes(sent.checkCode), 'the whole check code on request');
  // Still hidden, as before.
  assert.equal(card.querySelector('textarea'), null);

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

  // Copying puts exactly the message on the clipboard, and reveals nothing.
  click(buttonNamed(card, '复制'));
  await waitFor(() => environment.clipboard.length === 1, 'the copy');
  assert.deepEqual(environment.clipboard, [MESSAGE]);
  assert.equal(card.querySelector('textarea'), null, 'copying does not reveal anything');

  // Leaving the view forgets the passphrase; what arrived stays, for forwarding.
  click(document.querySelector('#main .btn--back'));
  assert.equal(app.receivePassphrase, null);
  assert.equal(app.staging.count(), 1);
  assert.ok(squeezed(document.querySelector('#main')).includes('暂留区里有1项'), 'the home view points at the staging area');
  assert.equal(app.hasContent(), true);
  openReceive(device);
  assert.equal(document.querySelector('#main input[type=password]').value, '', 'the passphrase is not carried back');
});

function enterCheck(card, head, tail) {
  type(card.querySelector('input[aria-label="前 8 位"]'), head);
  type(card.querySelector('input[aria-label="后 8 位"]'), tail);
}

test('by default a text can be shown and copied as it arrives, the comparison is offered all the same, and the setting makes it wait', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment, window } = device;
  assert.equal(app.settings.checkTexts, false, 'a text does not wait for its check code unless asked');
  await startCamera(device, sent);
  const card = await receivedItem(document);
  stopCamera(document);

  // Shown and copied at once, and said to be unchecked: nothing shows where it came from.
  assert.deepEqual(chips(card), ['待核对']);
  assert.ok(textIn(card.querySelector('.field__hint')).includes('尚未核对'));
  assert.equal(card.querySelector('.fingerprint'), null, 'and its check code is not on this screen before the comparison');
  assert.equal(textIn(document.querySelector('#main .callout--ok')), `接收完成。文本可以直接显示和复制；也可以对照发送端核对校验码。${CAMERA_OFF}`);
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
  // Hidden again when the window loses focus, and copying reveals nothing.
  blur(window);
  assert.equal(card.querySelector('textarea'), null, 'masked when the window loses focus');
  click(buttonNamed(card, '复制'));
  await waitFor(() => environment.clipboard.length === 1, 'the copy');
  assert.deepEqual(environment.clipboard, [MESSAGE]);
  assert.equal(card.querySelector('textarea'), null, 'copying does not reveal anything');

  // The setting, as the dialog shows it. The moment it is on, a text already on the page that was
  // not compared is held back, and it is let out again when the setting is off.
  headerButton(document, 'btn-settings');
  const dialog = document.querySelector('#layer-root .dialog');
  const toggle = [...dialog.querySelectorAll('[role=switch]')].at(-1);
  assert.equal(toggle.getAttribute('aria-label'), '接收文本也要核对校验码');
  assert.equal(toggle.getAttribute('aria-checked'), 'false', 'off, as the page opens');
  assert.ok(squeezed(dialog).includes('文本收到即可显示和复制'), 'and the dialog says what it does');
  click(toggle);
  assert.equal(app.settings.checkTexts, true);
  click(buttonNamed(dialog, '完成'));
  assert.equal(findButton(card, '显示'), null, 'held back');
  assert.ok(textIn(card.querySelector('.field__hint')).includes('文本保持隐藏'));
  setTextCheck(document, false);
  assert.equal(app.settings.checkTexts, false);
  assert.ok(findButton(card, '显示'), 'let out again');

  // The comparison is offered all the same, and is made against the other screen. A text that
  // can be shown anyway is not said to be held back, and a mismatch takes nothing from it.
  click(buttonNamed(card, '核对校验码'));
  assert.ok(textIn(card.querySelector('.verify .field__hint')).includes('确认这就是它显示的那次传输'));
  for (const part of Object.values(checkParts(sent.fingerprint))) {
    assert.equal(textIn(card).toUpperCase().includes(part), false, 'the check code is read off the sending screen, not this one');
  }
  enterCheck(card, '00000000', '00000000');
  click(buttonNamed(card, '确认'));
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致：这不是发送端屏幕上显示那个校验码的传输'));
  assert.ok(findButton(card, '显示'), 'nothing is taken away');
  enterCheck(card, ...Object.values(checkParts(sent.fingerprint)));
  click(buttonNamed(card, '确认'));
  assert.deepEqual(chips(card), ['已核对']);
  assert.equal(findButton(card, '核对校验码'), null, 'the comparison is offered once');
  assert.ok(card.querySelector('.fingerprint'), 'and the check code is on show once it is compared');
  assert.ok(toasts(document).includes('校验一致：与发送端显示的校验码相符。'));

  // With the setting on, a text that arrives waits for its check code as a file does.
  setTextCheck(document, true);
  const other = await sendFrom((device) => sendText(device, '另一段文本，在打开设置之后到达。'));
  confirmPassphrase(document, other.passphrase);
  await scanCodes(device, other.frames);
  const waiting = await waitFor(() => receivedItems(document).find((item) => item !== card), 'the second text to arrive');
  stopCamera(document);
  assert.deepEqual(chips(waiting), ['待核对']);
  assert.equal(findButton(waiting, '显示'), null, 'it waits');
  assert.equal(findButton(waiting, '复制'), null);
  assert.ok(textIn(waiting.querySelector('.field__hint')).includes('文本保持隐藏'));
  assert.equal(textIn(document.querySelector('#main .callout--ok')), `接收完成。请对照发送端核对校验码，通过后才能显示和复制。${CAMERA_OFF}`);
  verifyWith(waiting, other.fingerprint);
  click(buttonNamed(waiting, '显示'));
  assert.equal(waiting.querySelector('textarea').value, '另一段文本，在打开设置之后到达。');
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

test('frames forged under a transfer\'s salt get the passphrase blamed once, and the real frames take the blame back', async (t) => {
  // A transfer of several frames, so that there is a moment between the first real frame and the last.
  const text = '几帧真正的内容，用来看到误会消除的那一刻。'.repeat(6);
  const sent = await sendFrom((device) => sendText(device, text));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  const issue = document.querySelector('#main .passfield .field-issue');

  // Whoever photographed the sender's screen knows its salt and can show frames that carry it.
  const frame = base45Decode(sent.frames[0].text);
  for (let i = 1; i <= 3; i += 1) {
    const copy = frame.slice();
    copy[copy.length - 1] ^= i;
    await app.receiver.ingestText(base45Encode(copy));
  }
  await waitFor(() => textIn(issue).includes('口令不正确'), 'the rejection');
  assert.ok(notices(document).some((notice) => notice.includes('口令不正确，未能解密')));
  assert.equal(receivedItems(document).length, 0);

  // The real frames arrive, and nobody types anything: the report is taken back, and the transfer completes.
  await scanCodes(device, sent.frames);
  await waitFor(() => notices(document).some((notice) => notice.includes('口令是正确的')), 'the report to be taken back');
  assert.equal(textIn(issue).includes('口令不正确'), false);
  assert.ok(textIn(issue).includes('口令已确认'));
  const card = await receivedItem(document);
  stopCamera(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode(text));
  assert.ok(squeezed(card.querySelector('.item__title')).includes('文本消息'));
});

test('a transfer that was not encrypted arrives with no passphrase at all, is marked and warned about, and waits for the check only when asked', async (t) => {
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
  // Received as anything else is, and marked, because nothing but the check code says where it came from.
  assert.equal(app.staging.list()[0].encrypted, false);
  assert.equal(textIn(card.querySelector('.item__title')), '文本消息');
  assert.deepEqual(chips(card), ['未加密', '待核对']);
  assert.ok(notices(document).some((notice) => notice.includes('这次传输没有加密')), 'said out loud');
  assert.ok(squeezed(document.querySelector('#main .callout--warn')).includes('建议先对照发送端核对校验码'));
  // A text is shown at once, as the setting stands by default, with the comparison offered.
  assert.ok(findButton(card, '显示'));
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);

  // The check code still checks it against the sending screen, and is then shown as done.
  click(buttonNamed(card, '核对校验码'));
  verifyWith(card, sent.fingerprint);
  assert.deepEqual(chips(card), ['未加密', '已核对']);
  assert.equal(app.staging.list()[0].verified, true);

  // With the setting on, the same kind of transfer waits for the check as a file does.
  setTextCheck(document, true);
  const again = await sendFrom((device) => sendText(device, '又一段不加密的文本。', { encrypted: false }));
  await scanCodes(device, again.frames);
  const waiting = await waitFor(() => receivedItems(document).find((item) => item !== card), 'the second text to arrive');
  stopCamera(document);
  assert.deepEqual(chips(waiting), ['未加密', '待核对']);
  assert.equal(findButton(waiting, '显示'), null, 'nothing to show before the check');
  assert.equal(findButton(waiting, '复制'), null);
  assert.ok(squeezed(document.querySelector('#main .callout--warn')).includes('通过后才能显示或复制'));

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
  assert.deepEqual(chips(document.querySelector('#main .item')), ['待核对'], 'nothing about it being in the clear');
  assert.equal(textIn(document.querySelector('#main .callout--ok')), `接收完成。文本可以直接显示和复制；也可以对照发送端核对校验码。${CAMERA_OFF}`);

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

test('a forged transfer with the same content but another name or type does not pass the comparison', async (t) => {
  const bytes = new Uint8Array(600).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '工资单-2026.pdf', { type: 'application/pdf' });
  const sent = await sendFrom((device) => sendFile(device, file));
  // A relay that got hold of the passphrase can seal whatever manifest it likes: here the same
  // bytes, as a text. The frames are as authentic as the real ones; only the check code tells.
  const forged = await manualFrames({ kind: KIND.TEXT, bytes, passphrase: sent.passphrase, version: 15, ecc: 'H' });
  const forgedCode = fingerprintOf(await checkCodeHex({ kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: bytes.length, contentHash: new Uint8Array(createHash('sha256').update(bytes).digest()) }));
  assert.notEqual(forgedCode, sent.fingerprint, 'the forged transfer has a check code of its own, which the real screen never showed');

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  // With the setting on, the forged text waits for the check as a file does. Whether a text may be
  // shown without one is the operator's choice; here it is not.
  app.settings.checkTexts = true;
  await startCamera(device, { passphrase: sent.passphrase, frames: forged.frames.map((text) => ({ canvas: codeCanvas(text) })) });
  const card = await receivedItem(document);
  stopCamera(document);
  assert.ok(squeezed(card.querySelector('.item__title')).includes('文本消息'), 'the receiver shows what the forged frames claim to be');
  assert.equal(app.receiver.snapshot().some((transfer) => transfer.error), false, 'nothing in the protocol objects: the frames are authentic');
  assert.deepEqual(app.staging.list()[0].bytes, bytes, 'and the content is the very content that was sent');

  // The operator types the code on the real sending screen: it does not match.
  click(buttonNamed(card, '核对校验码'));
  enterCheck(card, ...Object.values(checkParts(sent.fingerprint)));
  click(buttonNamed(card, '确认'));
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致'));
  assert.equal(app.staging.list()[0].verified, false);
  assert.equal(findButton(card, '显示'), null, 'and the content stays hidden');

  // Only the forged transfer's own code passes: what decides is the code read off a screen.
  enterCheck(card, ...Object.values(checkParts(forgedCode)));
  click(buttonNamed(card, '确认'));
  assert.equal(app.staging.list()[0].verified, true);
});

test('a file that was not encrypted still waits for the check code before it can be downloaded', async (t) => {
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '钱包地址 备份.txt', { type: 'text/plain' });
  const sent = await sendFrom((device) => sendFile(device, file, { encrypted: false }));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  await startCamera(device, { frames: sent.frames });
  const card = await receivedItem(document);
  stopCamera(document);
  assert.equal(findButton(card, '下载文件'), null, 'nothing can be downloaded before the check');
  assert.deepEqual(chips(card), ['未加密', '待核对']);
  click(buttonNamed(card, '核对校验码'));
  enterCheck(card, ...Object.values(checkParts(sent.fingerprint)));
  click(buttonNamed(card, '确认'));
  assert.deepEqual(chips(card), ['未加密', '已核对']);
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
  // Forwarding needs no check: what is forwarded is checked where it is received.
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
  verifyWith(thirdCard, relayed.fingerprint);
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

test('a transfer from an older sender is compared against the plain content hash, and says why', async (t) => {
  // Before protocol version 2 the sending screen showed nothing but the content hash.
  const { frames } = await manualFrames({ bytes: encode(MESSAGE), passphrase: OTHER_PASSPHRASE, version: 15, ecc: 'H', protocolVersion: 1 });
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  await startCamera(device, { passphrase: OTHER_PASSPHRASE, frames: frames.map((text) => ({ canvas: codeCanvas(text) })) });
  const card = await receivedItem(document);
  stopCamera(document);
  const contentHash = sha256Hex(encode(MESSAGE));
  assert.equal(app.staging.list()[0].legacyCheck, true);
  assert.equal(app.staging.list()[0].fingerprint, contentHash.toLowerCase());
  click(buttonNamed(card, '核对校验码'));
  const hint = card.querySelector('.verify .field__hint');
  assert.ok(textIn(hint).includes('旧版本'), 'the page says the sending screen is an older one');
  assert.ok(textIn(hint).includes('前8位和后8位'), 'and still asks for eight characters at each end');
  verifyWith(card, fingerprintOf(contentHash));
  assert.deepEqual(chips(card), ['已核对']);
});

test('a file read through the camera is checked against the other screen before it can be downloaded', async (t) => {
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '钱包地址 备份.txt', { type: 'text/plain' });
  const sent = await sendFrom((device) => sendFile(device, file));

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
  const { head, tail } = checkParts(sent.fingerprint);
  const pageText = () => squeeze(page()).toUpperCase();
  for (const part of [head, tail]) {
    assert.equal(pageText().includes(part), false, 'the check code is not in the page before it is checked');
  }

  // The check.
  click(buttonNamed(card, '核对校验码'));
  const confirm = buttonNamed(card, '确认');
  assert.equal(confirm.disabled, true, 'both halves are needed');
  type(card.querySelector('input[aria-label="前 8 位"]'), 'zz!!');
  assert.equal(card.querySelector('input[aria-label="前 8 位"]').value, '', 'only hexadecimal characters get through');
  type(card.querySelector('input[aria-label="前 8 位"]'), 'AB');
  assert.equal(confirm.disabled, true, 'eight characters each');
  type(card.querySelector('input[aria-label="后 8 位"]'), tail);
  assert.equal(confirm.disabled, true);
  type(card.querySelector('input[aria-label="前 8 位"]'), '00000000');
  assert.equal(confirm.disabled, false);
  click(confirm);
  assert.ok(squeezed(card.querySelector('.verify__status')).includes('校验不一致'));
  assert.equal(card.querySelector('input[aria-label="前 8 位"]').value, '', 'the wrong entry is cleared for another try');
  assert.equal(findButton(card, '下载文件'), null, 'a failed check still gives no download');
  for (const part of [head, tail]) assert.equal(pageText().includes(part), false);

  enterCheck(card, head.toLowerCase(), tail);
  click(confirm);
  assert.equal(card.querySelector('.verify'), null, 'the check is done with');
  assert.ok(toasts(document).includes('校验一致：与发送端显示的校验码相符。'));
  assert.equal(app.staging.list()[0].verified, true);
  assert.ok(squeezed(card.querySelector('.chip')).includes('已核对'));
  assert.equal(squeezed(card.querySelector('.fingerprint')), sent.fingerprint);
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

test('a card goes with its item, and never hands out what has been zeroed', async (t) => {
  const text = await sendFrom((device) => sendText(device, MESSAGE));
  const bytes = new Uint8Array(300).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '密钥备份.bin');
  const bin = await sendFrom((device) => sendFile(device, file));
  // Another text for the last part: a transfer this receiver has already had is recognised by
  // its frames and not delivered a second time.
  const AGAIN = '又一段文本，用来看清显示之后被清空的情形。';
  const again = await sendFrom((device) => sendText(device, AGAIN));

  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;

  // A text arrives, its check is opened, and the item is deleted from the staging area meanwhile.
  await startCamera(device, text);
  const card = await receivedItem(document);
  stopCamera(document);
  click(buttonNamed(card, '核对校验码'));
  headerButton(document, 'btn-staging');
  const remove = buttonNamed(document.querySelector('#layer-root .drawer .item'), '删除');
  click(remove);
  click(remove);
  assert.equal(app.staging.count(), 0);
  assert.equal(receivedItems(document).length, 0, 'the card went with its item');
  assert.equal(card.isConnected, false);
  press(document.activeElement, 'Escape');
  // The form that was open is gone with the card: there is nothing left to type the right code into,
  // and nothing is claimed or marked.
  assert.equal(card.querySelector('.verify'), null, 'the open comparison went with the item');
  assert.equal(card.childElementCount, 0, 'the card holds nothing at all');
  assert.equal(app.staging.count(), 0);
  assert.deepEqual(app.staging.list(), []);
  assert.ok(!toasts(document).includes('校验一致：与发送端显示的校验码相符。'), 'no success is claimed for an item that is gone');

  // A file arrives and is verified; deleted from the drawer afterwards, its card goes too, and
  // its download button, pressed on the detached card, downloads nothing.
  confirmPassphrase(document, bin.passphrase);
  await scanCodes(device, bin.frames);
  const fileCard = await receivedItem(document);
  stopCamera(document);
  verifyWith(fileCard, bin.fingerprint);
  assert.ok(findButton(fileCard, '下载文件'));
  headerButton(document, 'btn-staging');
  const removeFile = buttonNamed(document.querySelector('#layer-root .drawer .item'), '删除');
  click(removeFile);
  click(removeFile);
  assert.equal(app.staging.count(), 0);
  assert.equal(fileCard.isConnected, false);
  assert.equal(fileCard.childElementCount, 0, 'the card holds nothing more: no download button to press');
  assert.ok(bytes.every((byte, i) => byte === ((i * 7 + 3) % 251)), 'the file the test sent is untouched: the page zeroed its own copy');
  assert.equal(environment.downloads.length, 0);
  await sleep(20);
  assert.equal(environment.downloads.length, 0, 'a deleted item is not downloaded as zeros');
  press(document.activeElement, 'Escape');

  // A text shown, then its item cleared with all the rest: the plaintext leaves the page with the card.
  confirmPassphrase(document, again.passphrase);
  await scanCodes(device, again.frames);
  const shown = await receivedItem(document);
  stopCamera(document);
  verifyWith(shown, again.fingerprint);
  click(buttonNamed(shown, '显示'));
  assert.equal(shown.querySelector('textarea').value, AGAIN);
  app.staging.clear();
  assert.equal(shown.isConnected, false);
  assert.equal(document.querySelector('#main textarea'), null, 'nothing of the plaintext stays in the page');
  // The card holds nothing more that could be pressed.
  assert.equal(shown.querySelector('button, textarea'), null);
  assert.deepEqual(environment.clipboard, []);
});

test('leaving the receive view gives up every transfer that has not arrived, keys and chunks with it', async (t) => {
  const sent = await sendFrom((device) => sendText(device, '一段很长的内容，需要很多帧才能传完。'.repeat(30)));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, window } = device;
  const givenUp = () => toasts(document).filter((toast) => toast.includes('已放弃1个未完成的接收')).length;

  await startCamera(device, sent);
  await waitFor(() => (app.receiver.pending()[0]?.receivedDataFrames ?? 0) >= 2, 'a few frames to arrive');
  stopCamera(document);
  const [pending] = app.receiver.pending();
  assert.equal(pending.state, 'active');
  assert.equal(app.hasWork(), true, 'a transfer in progress is work, wherever on the page it is');
  assert.equal(asksBeforeLeaving(window), true, 'leaving the page now would lose it');
  assert.ok(squeezed(document.querySelector('#main .progress')).includes('段'), 'and the page shows it');
  const transfer = [...app.receiver._transfers.values()][0];
  const chunk = [...transfer.chunks.values()][0];
  assert.ok(chunk.some((byte) => byte !== 0));
  assert.ok(transfer.keys.size > 0);

  // The wipe button offers to destroy it, and says so.
  headerButton(document, 'btn-wipe');
  assert.ok(squeezed(overlay(document)).includes('未完成的接收'), 'the wipe says what it will destroy');
  click(buttonNamed(overlay(document), '取消'));

  // Back: the transfer is given up, with its keys and its decrypted chunks, and the page says so.
  click(document.querySelector('#main .btn--back'));
  assert.deepEqual(app.receiver.pending(), []);
  assert.deepEqual(app.receiver.snapshot(), []);
  assert.ok(chunk.every((byte) => byte === 0), 'the decrypted chunk is zeroed');
  assert.equal(transfer.keys.size, 0, 'and the key let go');
  assert.equal(app.hasWork(), false);
  assert.equal(app.hasContent(), false);
  assert.equal(asksBeforeLeaving(window), false);
  assert.equal(givenUp(), 1, 'and the page says so');
  headerButton(document, 'btn-wipe');
  assert.equal(document.querySelectorAll('.dialog').length, 0, 'nothing is left to wipe');

  // A wipe instead of leaving: nothing is said about giving up, and nothing is left either.
  openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  await scanCodes(device, sent.frames);
  await waitFor(() => (app.receiver.pending()[0]?.receivedDataFrames ?? 0) >= 1, 'a frame to arrive');
  stopCamera(document);
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .btn--danger'));
  await waitFor(() => app.receiver.pending().length === 0 && squeezed(document.querySelector('#main h1')) === '把信息带进隔离的电脑', 'the wipe');
  assert.equal(givenUp(), 1, 'a wipe says it wiped, and does not also say that a transfer was given up');
  assert.ok(toasts(document).some((toast) => toast.includes('已清空全部内容')));

  // An idle wipe covers a transfer left waiting as well.
  openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  await scanCodes(device, sent.frames);
  await waitFor(() => (app.receiver.pending()[0]?.receivedDataFrames ?? 0) >= 1, 'a frame to arrive');
  stopCamera(document);
  const realNow = Date.now;
  Date.now = () => realNow() + 16 * 60_000;
  t.after(() => {
    Date.now = realNow;
  });
  app._checkIdle();
  assert.equal(app.receiver.pending().length, 0, 'destroyed once the time is up');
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
  const image = imageFile({ name: 'code.png', width: 640, height: 480 });
  environment.imageBitmaps.set(image, sent.frames[0].canvas);
  picker.files = [image];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  const card = await receivedItem(document);
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));

  // An image without a code says so, instead of failing quietly.
  const blank = imageFile({ name: 'blank.png' });
  environment.imageBitmaps.set(blank, createCanvas());
  picker.files = [blank];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  await waitFor(() => notices(document).some((notice) => notice.includes('没有识别到二维码')), 'the empty-image notice');
  assert.equal(app.staging.count(), 1);
  verifyWith(card, sent.fingerprint);
  click(buttonNamed(card, '显示'));
  assert.equal(card.querySelector('textarea').value, MESSAGE);
});

test('pictures that are too large, too many, or no pictures at all are skipped and counted, never decoded', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document, environment } = device;
  const view = openReceive(device);
  const picker = view.querySelector('input[type=file]');
  let decoded = 0;
  const real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (...args) => {
    decoded += 1;
    return real(...args);
  };
  t.after(() => {
    globalThis.createImageBitmap = real;
  });

  // A header bomb of a few dozen bytes, a file over the byte limit, something that is no picture,
  // and more pictures than one choice may hold.
  const many = Array.from({ length: 10 }, (_, i) => imageFile({ name: `${i}.png`, width: 8, height: 8 }));
  for (const picture of many) environment.imageBitmaps.set(picture, createCanvas());
  picker.files = [imageFile({ name: 'bomb.gif', type: 'image/gif', width: 20000, height: 20000, bytes: 29 }), new File(['not a picture'], 'notes.txt', { type: 'text/plain' }), ...many];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  await waitFor(() => buttonNamed(view, '识别二维码图片').disabled === false, 'the images to be dealt with');
  const said = notices(document).join('|');
  assert.ok(said.includes('已跳过1张过大的图片'), said);
  assert.ok(said.includes('不是PNG、JPEG、GIF、BMP或WebP图片'), said);
  assert.ok(said.includes('其余2张未处理'), said);
  // Ten files were looked at: the bomb and the text file among them, both refused without being decoded.
  assert.equal(decoded, 8, 'the bomb and the text file were never decoded');
  assert.equal(receivedItems(document).length, 0);
});

test('an image read that is still running when the page is left ends there, and feeds nothing', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE, { encrypted: false }));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  const view = openReceive(device);
  const picker = view.querySelector('input[type=file]');
  const image = imageFile({ name: 'code.png' });
  environment.imageBitmaps.set(image, sent.frames[0].canvas);
  let release = null;
  const real = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (...args) => {
    await new Promise((resolve) => (release = resolve));
    return real(...args);
  };
  t.after(() => {
    globalThis.createImageBitmap = real;
  });
  picker.files = [image, image];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  await waitFor(() => release !== null, 'the first picture to be begun');
  // The page is left with the first picture still being decoded.
  click(document.querySelector('#main .btn--back'));
  release();
  await sleep(100);
  assert.equal(receivedItems(document).length, 0, 'nothing arrives on a page that was left');
  assert.equal(app.staging.count(), 0);
  assert.equal(app.hasWork(), false);
  assert.equal(document.querySelector('#main h1') && squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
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
  // (Version 2 being the current one, the probe for "newer" is 3.)
  for (const [offset, value, expected] of [
    [3, 0x03, '更新版本'],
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

test('the camera is let go once everything being received has arrived, and stays off until it is started again', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, environment } = device;
  const view = openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  const stream = await scanCodes(device, sent.frames);
  const running = () => buttonNamed(view, '停止扫描').hidden === false;
  assert.equal(running(), true);

  // It arrives, and the camera is let go with it: the preview goes, the start control is back, and the
  // page says both that it has arrived and that the camera is off.
  await receivedItem(document);
  assert.equal(stream.stopped, 1, 'released as soon as the transfer has arrived');
  assert.equal(document.querySelector('#main video').srcObject, null);
  assert.equal(view.querySelector('.scan').hidden, true, 'the preview goes');
  assert.equal(running(), false);
  assert.equal(buttonNamed(view, '开始扫描').hidden, false, 'and it can be started again');
  assert.ok(![...view.querySelectorAll('.field__hint')].some((hint) => textIn(hint).startsWith('识别引擎：')), 'nothing names a running decoder');
  assert.equal(app.busy, false, 'nothing runs any more');
  assert.equal(textIn(document.querySelector('#main .callout--ok')), `接收完成。文本可以直接显示和复制；也可以对照发送端核对校验码。${CAMERA_OFF}`);
  assert.deepEqual(app.staging.list()[0].bytes, encode(MESSAGE));

  // It stays off: nothing asks for the camera again, whatever is shown to it from here on.
  let asked = 0;
  environment.getUserMedia = async () => {
    asked += 1;
    return createCameraStream();
  };
  await sleep(300);
  assert.equal(asked, 0, 'the camera is not asked for again by itself');
  assert.equal(stream.stopped, 1, 'and what was released stays released');
  assert.equal(running(), false);

  // Started again by hand, it reads the next transfer, and is let go once more when that has arrived.
  const next = await sendFrom((device) => sendText(device, '下一段内容，重新开始扫描之后到达。'));
  confirmPassphrase(document, next.passphrase);
  const again = await scanCodes(device, next.frames);
  assert.equal(running(), true);
  await waitFor(() => app.staging.count() === 2, 'the next text to arrive');
  assert.equal(again.stopped, 1, 'let go again once it has');
  assert.equal(running(), false);
  assert.deepEqual(app.staging.list()[0].bytes, encode('下一段内容，重新开始扫描之后到达。'));

  // Two transfers on their way at once: the first to arrive leaves the camera on, because the other is
  // still being received and its codes keep being read.
  const first = await sendFrom((device) => sendText(device, '同时接收的第一段。'));
  const last = await sendFrom((device) => sendText(device, '同时接收的第二段，口令要稍后才输入。'));
  confirmPassphrase(document, first.passphrase);
  const both = await scanCodes(device, [...first.frames, ...last.frames]);
  await waitFor(() => app.staging.count() === 3, 'the first of the two to arrive');
  assert.deepEqual(app.staging.list()[0].bytes, encode('同时接收的第一段。'));
  assert.equal(both.stopped, 0, 'the camera stays on for the other');
  assert.equal(running(), true);
  assert.equal(app.busy, true);
  // The other arrives once its passphrase is typed, and that is what lets the camera go.
  confirmPassphrase(document, last.passphrase);
  await waitFor(() => app.staging.count() === 4, 'the second of the two to arrive');
  assert.equal(both.stopped, 1, 'let go once the last of them has arrived');
  assert.equal(running(), false);

  // Read from images, there is no camera to let go, and nothing is said about one.
  const fromImages = await sendFrom((device) => sendText(device, '从图片识别进来的一段。'));
  confirmPassphrase(document, fromImages.passphrase);
  const picker = view.querySelector('input[type=file]');
  const image = imageFile({ name: 'code.png' });
  environment.imageBitmaps.set(image, fromImages.frames[0].canvas);
  picker.files = [image];
  picker.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  await waitFor(() => app.staging.count() === 5, 'the text read from the image');
  assert.equal(textIn(document.querySelector('#main .callout--ok')), '接收完成。文本可以直接显示和复制；也可以对照发送端核对校验码。');
  assert.equal(running(), false);

  // What cannot be kept has not been received: the staging area is full, so the codes will have to be
  // shown again, and the camera stays on for them.
  const overflow = await sendFrom((device) => sendText(device, '暂留区满了之后到达的一段。'));
  while (app.staging.count() < 20) app.staging.add({ kind: KIND.TEXT, name: '', bytes: new Uint8Array(1), sha256: '00' });
  confirmPassphrase(document, overflow.passphrase);
  const full = await scanCodes(device, overflow.frames);
  await waitFor(() => notices(document).some((notice) => notice.includes('暂留区已满')), 'the staging area to refuse it');
  assert.equal(app.staging.count(), 20);
  assert.equal(full.stopped, 0, 'the camera stays on');
  assert.equal(running(), true);
  assert.equal(app.busy, true);
});

test('a transfer that took longer than the idle time to arrive is not wiped as it arrives', async (t) => {
  const sent = await sendFrom((device) => sendText(device, MESSAGE));
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const realNow = Date.now;
  let ahead = 0;
  Date.now = () => realNow() + ahead;
  t.after(() => {
    Date.now = realNow;
  });
  app.settings.autoWipeMinutes = 5;

  // The camera looks at nothing for longer than the idle time: a scan is never interrupted.
  openReceive(device);
  confirmPassphrase(document, sent.passphrase);
  const stream = await scanCodes(device, [{ canvas: createCanvas() }]);
  ahead = 6 * 60_000;
  app._checkIdle();
  assert.equal(buttonNamed(document.querySelector('#main'), '停止扫描').hidden, false, 'the scan goes on');

  // The codes are shown at last and the transfer arrives. With the scan over the page is no longer
  // held, and what has arrived gets its whole idle time from that moment on.
  stream.frame = sent.frames[0].canvas;
  await receivedItem(document);
  assert.equal(stream.stopped, 1, 'the scan is over');
  assert.equal(app.busy, false);
  app._checkIdle();
  assert.equal(app.staging.count(), 1, 'not wiped for having taken long to arrive');
  ahead += 4 * 60_000;
  app._checkIdle();
  assert.equal(app.staging.count(), 1);
  assert.ok(toasts(document).some((toast) => toast.includes('再有1分钟')), 'the warning comes in time');
  ahead += 60_000 + 1_000;
  app._checkIdle();
  assert.equal(app.staging.count(), 0, 'and the time is up all the same');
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

  // Deleting takes a second click, and zeroes what was held. The card on the receive page goes too.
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
  assert.equal(receivedItems(document).length, 1, 'and its card left the receive page');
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
  verifyWith(card, relayed.fingerprint);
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
  assert.equal(receivedItems(thirdDocument).length, 0, 'and the cards on the receive page went with it');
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
  // A text waits for its check code only while this is on, and it is off as the page opens.
  const textCheck = [...dialog.querySelectorAll('[role=switch]')].at(-1);
  assert.equal(textCheck.getAttribute('aria-label'), '接收文本也要核对校验码');
  assert.equal(textCheck.getAttribute('aria-checked'), 'false');
  click(textCheck);
  assert.equal(app.settings.checkTexts, true);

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
    [ecc, 'M', 'ecc', 'M'],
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
    [...selects].map((select) => [select.getAttribute('aria-label'), select.value]),
    [
      ['二维码尺寸', 'xl'],
      ['纠错级别', 'M'],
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
