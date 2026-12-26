/**
 * The page document, the shell and the sending side, driven the way a user
 * drives them. The receiving side is in receive.test.js.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { ReceiverSession } from '../web/assets/js/protocol/receiver.js';
import { KDF_IDS } from '../web/assets/js/protocol/frame.js';
import { fitStage } from '../web/assets/js/ui/views/send-stage.js';
import { base45Decode } from '../web/assets/js/util/base45.js';
import { bytesToHex, utf8Decode } from '../web/assets/js/util/bytes.js';
import { StandInEvent } from './helpers/stand-ins.js';
import {
  blur,
  buttonNamed,
  chooseProtection,
  click,
  finishSending,
  fingerprintOf,
  FRAME_INTERVAL_MS,
  GENERATED,
  headerButton,
  openDevice,
  overlay,
  sendText,
  sha256Hex,
  signature,
  space,
  squeezed,
  textIn,
  type,
  waitFor,
} from './helpers/drive.js';

const encode = (text) => new TextEncoder().encode(text);

/** Whether the page would ask before being left. */
function asksBeforeLeaving(window) {
  const event = new StandInEvent('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

test('the page document gives the application exactly what it binds to', (t) => {
  const { document, environment } = openDevice();
  t.after(() => environment.dispose());

  for (const id of ['topbar', 'statusline', 'main', 'layer-root', 'toast-root', 'btn-home', 'btn-staging', 'btn-settings', 'btn-lang', 'btn-wipe', 'staging-count']) {
    assert.equal(document.querySelectorAll(`#${id}`).length, 1, `#${id} appears exactly once`);
  }
  assert.equal(document.getElementById('btn-home').localName, 'button', 'going home must not reload the page');
  assert.equal(document.getElementById('main').getAttribute('tabindex'), '-1');
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.ok(squeezed(document.querySelector('title')).length > 0);

  const scripts = [...document.querySelectorAll('script')];
  assert.deepEqual(
    scripts.map((script) => [script.getAttribute('src'), script.getAttribute('type'), script.hasAttribute('defer'), squeezed(script)]),
    [
      ['./vendor/jsQR.js', null, true, ''],
      ['./assets/js/app.js', 'module', false, ''],
    ],
    'two scripts, both from this origin, the decoder first, nothing inline',
  );
  for (const element of document.querySelectorAll('*')) {
    for (const name of element._attributes.keys()) {
      assert.ok(!/^on/i.test(name), `no event handler attributes (${name})`);
    }
    for (const attribute of ['src', 'href']) {
      const value = element.getAttribute(attribute);
      if (value !== null) assert.ok(value.startsWith('./'), `${attribute}="${value}" is relative, so it cannot leave this origin`);
    }
  }
  assert.equal(document.querySelectorAll('iframe, form, object, embed, base').length, 0, 'nothing that could load or submit elsewhere');

  const policy = document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  for (const required of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'"]) {
    assert.ok(policy.includes(required), `the policy has ${required}`);
  }
  assert.ok(!policy.includes('unsafe'), 'the policy has nothing unsafe');
  assert.ok(document.querySelector('meta[http-equiv="Cache-Control"]').getAttribute('content').includes('no-store'));
});

test('the shell starts on the home view and moves between the directions', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;

  const main = document.getElementById('main');
  assert.equal(squeezed(main.querySelector('h1')), '把信息带进隔离的电脑');
  assert.equal(document.querySelectorAll('#statusline .statusline__item').length, 3);
  for (const name of ['staging-icon', 'settings-icon', 'wipe-icon']) assert.equal(document.getElementById(name).childElementCount, 1);
  assert.ok(document.getElementById('staging-count').hidden, 'no badge while nothing is staged');
  assert.equal(document.querySelectorAll('.toast').length, 0);

  click(main.querySelector('.choice'));
  assert.equal(squeezed(main.querySelector('h1')), '发送');
  assert.ok(main.querySelector('textarea'), 'the message box is there at once');
  assert.equal(main.querySelector('.seg__item[aria-pressed=true]'), main.querySelector('.seg__item'), 'text is the selected kind');
  click(main.querySelector('.btn--back'));
  assert.equal(squeezed(main.querySelector('h1')), '把信息带进隔离的电脑');

  click(main.querySelectorAll('.choice')[1]);
  assert.equal(squeezed(main.querySelector('h1')), '接收');
  headerButton(document, 'btn-home');
  assert.equal(squeezed(main.querySelector('h1')), '把信息带进隔离的电脑');
  assert.equal(main.childElementCount, 1, 'one view at a time');
  assert.equal(app.hasWork(), false);
  assert.equal(app.busy, false);
});

test('the page opens with the settings an ordinary camera can keep up with', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  assert.equal(app.settings.qrSize, 's', 'a 77×77 code, the size shown as "中"');
  assert.equal(app.settings.ecc, 'H', 'the strongest error correction');
  assert.equal(app.settings.intervalMs, 700, 'the slowest frame interval');
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  assert.deepEqual(
    [...view.querySelectorAll('select')].map((select) => [select.getAttribute('aria-label'), select.value, squeezed([...select.querySelectorAll('option')].find((option) => option.value === select.value))]),
    [
      ['二维码尺寸', 's', '中·77×77，普通摄像头推荐'],
      ['纠错级别', 'H', 'H·纠错最强，推荐'],
      ['切换间隔', '700', '很慢·普通摄像头推荐'],
    ],
  );
  headerButton(document, 'btn-settings');
  const dialog = document.querySelector('#layer-root .dialog');
  assert.deepEqual([...dialog.querySelectorAll('select')].map((select) => select.value), ['15', 's', 'H', 'none', '700']);
});

test('wipe with nothing to destroy says so instead of asking', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document } = device;
  headerButton(document, 'btn-wipe');
  assert.equal(document.querySelectorAll('.dialog').length, 0, 'no confirmation');
  assert.ok(squeezed(document.querySelector('.toast')).includes('没有需要清空的内容'));
});

test('typed content counts as content until it is sent, left or wiped', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, window } = device;
  assert.equal(asksBeforeLeaving(window), false, 'nothing to lose on an empty page');

  click(document.querySelector('#main .choice'));
  const area = document.querySelector('#main textarea');
  type(area, 'a draft that must not be lost without a word');
  assert.equal(app.hasContent(), true);
  assert.equal(asksBeforeLeaving(window), true, 'leaving now would lose the draft');

  // Cancelling keeps it.
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .dialog__actions button'));
  assert.equal(document.querySelector('.dialog'), null);
  assert.equal(area.value, 'a draft that must not be lost without a word');
  assert.equal(app.hasContent(), true);

  // Confirming destroys it, and the page goes back to the start.
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .btn--danger'));
  await waitFor(() => !area.isConnected, 'the wipe');
  assert.equal(area.value, '', 'the draft is gone from the page');
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.hasContent(), false);
  assert.equal(asksBeforeLeaving(window), false);
  assert.ok(squeezed(document.querySelector('.toast')).includes('已清空全部内容'));

  // Leaving the view drops the draft without asking twice.
  click(document.querySelector('#main .choice'));
  type(document.querySelector('#main textarea'), 'another draft');
  click(document.querySelector('#main .btn--back'));
  assert.equal(app.hasContent(), false);
});

test('a short message is one code, and the screen shows what to check and what to type', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const message = '接收地址: bc1qxy2gdyedcjh09qwe\n金额: 0.042 BTC';
  const bytes = encode(message);

  const { passphrase, frames, fingerprint, checkCode, screen } = await sendText(device, message);
  assert.equal(frames.length, 1, 'a short message fits in one code');
  assert.equal(fingerprint, fingerprintOf(checkCode), 'the code on the screen is the two ends of the check code');
  assert.equal(screen.title, '正在发送文本消息');
  assert.equal(screen.note, '校验码·接收端需核对');
  assert.equal(screen.counter, '共1帧');

  // The passphrase is hidden until asked for, and hidden again when the window loses focus.
  const shown = document.querySelector('.passrow .fingerprint');
  assert.ok(!squeezed(shown).includes(passphrase), 'the passphrase is masked');
  click(document.querySelector('.passrow button'));
  assert.equal(squeezed(shown), passphrase);
  blur(window);
  assert.ok(!squeezed(shown).includes(passphrase), 'masked again on blur');
  // The whole check code is hidden as well: the check is made against the other screen.
  assert.ok(document.querySelector('.stage .hash').hidden);
  click(document.querySelector('.stage__foot .btn--ghost'));
  assert.equal(squeezed(document.querySelector('.stage .hash')), checkCode);
  assert.ok(document.querySelector('.stage__paused').hidden, 'nothing pauses a single frame');
  assert.ok(document.querySelector('.stage__controls button').hidden, 'so there is no pause control');
  assert.ok(document.querySelector('.stage__warn').hidden, 'and the screen has enough pixels');

  assert.equal(app.busy, true, 'an idle wipe must not interrupt a transfer');
  assert.equal(app.hasWork(), true, 'leaving the page now would lose the transfer');

  // An independent reader makes sure the code on the screen really carries the message.
  const reader = new ReceiverSession();
  reader.setPassphrase(passphrase);
  const item = await reader.ingestText(frames[0].text);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(fingerprintOf(item.fingerprint.toUpperCase()), fingerprint, 'and the check code the reader would ask for is the one shown');
  reader.dispose();

  const canvases = [...document.querySelectorAll('.stage__canvas')];
  click(document.querySelector('.stage__controls .btn--danger'));
  assert.equal(document.querySelector('.stage'), null);
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.busy, false);
  assert.equal(app.hasWork(), false);
  assert.ok(canvases.every((canvas) => canvas.width === 0 && canvas.height === 0), 'the codes shown are dropped with the screen');
  assert.ok(squeezed(document.querySelector('.toast')).includes('传输已结束'));
});

test('a long message cycles through several codes, and pauses on request', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document, window } = device;
  const message = '隔离网络中的转账说明，请逐字核对。'.repeat(60);
  const bytes = encode(message);

  const { passphrase, planned, frames } = await sendText(device, message);
  assert.ok(planned > 3, `several codes (${planned})`);
  assert.equal(frames.length, planned);
  assert.equal(new Set(frames.map((frame) => frame.text)).size, planned, 'every code is different');
  assert.ok(squeezed(document.querySelector('.stage__counter')).includes(`/${planned}帧`));

  // Pause: no code is shown and nothing is drawn; continue: the codes go on.
  const canvases = [...document.querySelectorAll('.stage__canvas')];
  const pause = document.querySelector('.stage__controls button');
  const visibleCode = () => document.querySelector('.stage__canvas:not([hidden])');
  let marks = canvases.map(signature);
  const changed = () =>
    waitFor(() => canvases.some((canvas, i) => signature(canvas) !== marks[i]) && visibleCode(), 'the codes to change again');
  click(pause);
  assert.equal(document.querySelector('.stage__paused').hidden, false);
  assert.equal(visibleCode(), null, 'no code stays on the screen while paused');
  marks = canvases.map(signature);
  await sleep(FRAME_INTERVAL_MS * 20);
  assert.deepEqual(canvases.map(signature), marks, 'nothing is drawn while paused');
  click(pause);
  assert.equal(document.querySelector('.stage__paused').hidden, true);
  await changed();

  // The space bar pauses and resumes, but only when no control has the focus.
  space(document);
  assert.equal(document.querySelector('.stage__paused').hidden, false);
  space(document);
  assert.equal(document.querySelector('.stage__paused').hidden, true);
  await changed();
  marks = canvases.map(signature);
  pause.focus();
  pause.dispatchEvent(new StandInEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
  assert.equal(document.querySelector('.stage__paused').hidden, true, 'a focused control keeps the space bar for itself');

  // Every frame decodes, and a reader reassembles the message from them in any order.
  const reader = new ReceiverSession();
  reader.setPassphrase(passphrase);
  let item = null;
  for (const frame of [...frames].reverse()) item = (await reader.ingestText(frame.text)) ?? item;
  assert.equal(utf8Decode(item.bytes), message);
  reader.dispose();

  // On the way out of the page, nothing stays.
  window.dispatchEvent(new StandInEvent('pagehide'));
  assert.equal(document.querySelector('.stage'), null);
  assert.equal(document.getElementById('main').childElementCount, 0);
});

test('the frame interval, the QR size and the error correction can be changed while the codes are shown', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const message = '发送时调整参数。'.repeat(60);
  const { passphrase, planned, fingerprint, frames } = await sendText(device, message);
  const stage = document.querySelector('.stage');
  const selects = [...stage.querySelectorAll('.stage__options select')];
  assert.deepEqual(selects.map((select) => select.getAttribute('aria-label')), ['二维码尺寸', '切换间隔', '纠错级别']);
  assert.deepEqual([selects[0].value, selects[2].value], ['s', 'H'], 'they open on what the transfer was started with');
  assert.ok(textIn(document.querySelector('.stage__options-hint')).includes('重新生成二维码'), 'and say what changing the size does');
  const total = () => Number(squeezed(document.querySelector('.stage__counter')).match(/\/(\d+)帧/)[1]);
  const regenerate = async (select, value, fewer) => {
    const before = total();
    select.value = value;
    select.dispatchEvent(new StandInEvent('change', { bubbles: true }));
    // Until the new frames are ready the old ones keep cycling, and the screen says so.
    assert.equal(document.querySelector('.stage__regenerating').hidden, false);
    await waitFor(() => (fewer ? total() < before : total() > before), `the frame count to change from ${before}`);
    assert.equal(document.querySelector('.stage__regenerating').hidden, true);
  };

  // The interval takes effect at once: it is a setting, and changes nothing else.
  selects[1].value = '400';
  selects[1].dispatchEvent(new StandInEvent('change', { bubbles: true }));
  assert.equal(app.settings.intervalMs, 400);
  assert.equal(total(), planned);

  // A larger code carries more per frame, so there are fewer frames, under another salt.
  const saltOf = (frame) => bytesToHex(base45Decode(frame.text).subarray(5, 21));
  await regenerate(selects[0], 'm', true);
  const larger = await finishSending(device);
  assert.ok(larger.planned < planned);
  assert.equal(larger.fingerprint, fingerprint, 'the check code does not depend on the QR size');
  assert.notEqual(saltOf(larger.frames[0]), saltOf(frames[0]), 'the receiver sees another transfer, so no frame number is used twice under one key');
  assert.equal(app.settings.qrSize, 'm', 'and the next transfer starts from it');

  // Weaker error correction carries more per frame as well.
  await regenerate(selects[2], 'L', true);
  const weaker = await finishSending(device);
  assert.ok(weaker.planned < larger.planned);
  assert.equal(app.settings.ecc, 'L');
  // Both sets of frames decode and reassemble the message under the passphrase typed at the start.
  for (const set of [larger, weaker]) {
    const reader = new ReceiverSession();
    reader.setPassphrase(passphrase);
    let item = null;
    for (const frame of set.frames) item = (await reader.ingestText(frame.text)) ?? item;
    assert.equal(utf8Decode(item.bytes), message);
    reader.dispose();
  }

  // The interval changed in the settings dialog behind this screen shows here too.
  headerButton(document, 'btn-settings');
  const interval = document.querySelector('#layer-root .dialog select[aria-label="默认切换间隔"]');
  interval.value = '150';
  interval.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  click(buttonNamed(overlay(document), '完成'));
  assert.equal(app.settings.intervalMs, 150);
  assert.equal(selects[1].value, '150');
  // A transfer of one frame has nothing to re-plan in size, and its pause control stays away.
  click(document.querySelector('.stage__controls .btn--danger'));
  await sendText(device, 'one frame');
  assert.equal(document.querySelector('.stage__controls button').hidden, true);
  const again = [...document.querySelectorAll('.stage__options select')];
  assert.deepEqual([again[0].value, again[1].value, again[2].value], ['m', '100', 'L'], 'the new transfer opens on the settings the last one ended with');
  again[0].value = 'xl';
  again[0].dispatchEvent(new StandInEvent('change', { bubbles: true }));
  assert.equal(document.querySelector('.stage__regenerating').hidden, false);
  await waitFor(() => app.settings.qrSize === 'xl' && again[0].disabled === false, 'the new frames');
  assert.equal(document.querySelector('.stage__regenerating').hidden, true);
  assert.ok(squeezed(document.querySelector('.stage__counter')).startsWith('共1帧'), 'one frame at the largest size too');
  click(document.querySelector('.stage__controls .btn--danger'));

  // Ending the transfer while new frames are being made: they are never shown.
  await sendText(device, message);
  const size = document.querySelector('.stage__options select');
  size.value = 'xs';
  size.dispatchEvent(new StandInEvent('change', { bubbles: true }));
  click(document.querySelector('.stage__controls .btn--danger'));
  await sleep(800);
  assert.equal(document.querySelector('.stage'), null);
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.busy, false);
  assert.equal(app.hasWork(), false);
  assert.equal(app.settings.qrSize, 'xl', 'a change that never completed is not a setting');
});

test('on a phone the code takes the width of the window and the foot scrolls; in a desktop window the foot keeps what it needs', () => {
  // A code of the default size has 77 modules along a side, 85 with its quiet zone. The title bar
  // is 69 px as laid out, and the foot is as tall as a browser makes it at each window size: taller
  // on a phone, where the settings wrap over several rows. On screen the code is rounded down to
  // whole device pixels a module.
  const cases = [
    // window, density, the foot as laid out, the code, the foot it may take, device pixels a module
    [[390, 664], 3, 517, 358, 201, 12, 'a phone under the browser\'s bars'],
    [[390, 844], 3, 517, 358, 381, 12, 'the same phone without them'],
    [[360, 560], 2.625, 536, 295, 160, 9, 'a small phone: the code gives up some width, and the controls stay in sight'],
    [[375, 548], 2, 536, 283, 160, 6, 'a compact phone under the browser\'s bars, to the same rule'],
    [[844, 390], 3, 350, 170, 120, 6, 'a phone on its side, too short for its width: the least a camera can film'],
    [[430, 1000], 3, 430, 398, 497, 14, 'a tall phone, where the foot fits beside the code as it is'],
    [[1366, 768], 1, 350, 313, 350, 3, 'a desktop window: the foot has what it needs, and the code what is left'],
    [[1280, 800], 2, 350, 345, 350, 8, 'a dense desktop window, to the same rule'],
    [[1024, 600], 1, 350, 170, 325, 2, 'a short desktop window: two device pixels a module, and the foot scrolls'],
    [[1280, 500], 2, 350, 170, 225, 4, 'a short window on a dense screen: never under 160 CSS pixels'],
    [[700, 1000], 1, 350, 545, 350, 6, 'a narrow desktop window is no phone: the foot still has what it needs'],
    [[768, 1024], 2, 350, 569, 350, 13, 'nor is a tablet'],
  ];
  for (const [[width, height], dpr, natural, code, foot, pixels, why] of cases) {
    const room = fitStage({ width, height, dpr, top: 69, natural, modules: 77 });
    assert.deepEqual(room, { code, foot }, `${width}×${height} at ${dpr}: ${why}`);
    assert.equal(Math.floor((room.code * dpr) / 85), pixels, `${width}×${height} at ${dpr}: what comes out on screen`);
  }

  // Whatever the window, a code is never laid out too small to be filmed, and the foot never loses its slice.
  for (const dpr of [1, 1.5, 2, 2.625, 3]) {
    for (let width = 280; width <= 1920; width += 37) {
      for (let height = 280; height <= 1400; height += 41) {
        const room = fitStage({ width, height, dpr, top: 69, natural: 517, modules: 77 });
        const onScreen = (Math.floor((room.code * dpr) / 85) * 85) / dpr;
        assert.ok(onScreen >= 160, `${width}×${height} at ${dpr}: the code is ${onScreen} px on screen`);
        assert.ok(room.foot >= 120, `${width}×${height} at ${dpr}: the foot has ${room.foot} px`);
      }
    }
  }
});

test('leaving the sending form while the transfer is being prepared throws the late transfer away', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  type(view.querySelector('textarea'), 'a message that must not come back on its own');
  chooseProtection(view, true);

  // The form is locked while the key is derived, and the page counts as busy.
  click(buttonNamed(view, '开始传输'));
  assert.equal(view.querySelector('textarea').disabled, true);
  assert.equal(buttonNamed(view, '生成').disabled, true);
  for (const control of view.querySelectorAll('.seg__item, select')) assert.equal(control.disabled, true);
  assert.ok(squeezed(view.querySelector('.btn--block')).includes('正在加密并派生密钥'));
  assert.equal(app.busy, true);

  // Back to the start before the key is ready.
  click(document.querySelector('#main .btn--back'));
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.hasWork(), false);
  // The derivation ends later: no transfer is shown, and nothing is left behind.
  await waitFor(() => app.busy === false, 'the preparation to run out');
  await sleep(200);
  assert.equal(document.querySelector('.stage'), null);
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.equal(app.hasWork(), false);
  assert.equal(app.busy, false);
  assert.deepEqual([...document.querySelectorAll('.toast')], []);
});

test('a wipe while the transfer is being prepared leaves nothing for it to come back to', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  type(view.querySelector('textarea'), 'wiped while being prepared');
  click(buttonNamed(view, '开始传输'));
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .btn--danger'));
  await waitFor(() => app.receivePassphrase === null && document.querySelector('.stage') === null && squeezed(document.querySelector('#main h1')) === '把信息带进隔离的电脑', 'the wipe');
  await sleep(800);
  assert.equal(document.querySelector('.stage'), null, 'the transfer that was being prepared is not shown');
  assert.equal(app.hasWork(), false);
  assert.equal(app.busy, false);
  assert.equal(view.isConnected, false);

  // The same with a weak passphrase: the confirmation is still open when the page is wiped.
  click(document.querySelector('#main .choice'));
  const second = document.querySelector('#main .view');
  type(second.querySelector('textarea'), 'weak passphrase, wiped');
  chooseProtection(second, true);
  type(second.querySelector('input[type=password]'), '1234');
  click(buttonNamed(second, '开始传输'));
  assert.ok(overlay(document), 'the transfer waits to be confirmed');
  headerButton(document, 'btn-wipe');
  click(document.querySelector('#layer-root .dialog .btn--danger'));
  await waitFor(() => overlay(document) === null && second.isConnected === false, 'the wipe');
  await sleep(300);
  assert.equal(document.querySelector('.stage'), null);
  assert.equal(app.hasWork(), false);
});

test('a file that finishes reading after the page was left is wiped, and never shown', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document, window } = device;
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  const [textTab, fileTab] = view.querySelectorAll('.seg__item');
  click(fileTab);
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  let finishRead = null;
  const slow = { name: 'slow.bin', size: bytes.length, arrayBuffer: () => new Promise((resolve) => (finishRead = resolve)) };
  view.querySelector('.dropzone').dispatchEvent(new StandInEvent('drop', { bubbles: true, cancelable: true, dataTransfer: { files: [slow] } }));

  // While the file is being read the page is held: it counts as busy, and a wipe is offered.
  await sleep(0);
  assert.equal(typeof finishRead, 'function', 'the file is being read');
  assert.equal(app.busy, true);
  assert.equal(asksBeforeLeaving(window), true, 'leaving now would lose what is being read');
  headerButton(document, 'btn-wipe');
  assert.ok(overlay(document), 'there is something to wipe');
  click(buttonNamed(overlay(document), '取消'));
  assert.equal(buttonNamed(view, '开始传输').disabled, true);
  click(textTab);
  assert.equal(view.querySelector('textarea'), null, 'nothing can be changed while a file is being read');

  // The page is left; the read ends afterwards.
  click(document.querySelector('#main .btn--back'));
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  finishRead(bytes.buffer);
  await waitFor(() => app.busy === false, 'the read to be done with');
  await sleep(50);
  assert.ok(bytes.every((byte) => byte === 0), 'what was read is zeroed at once');
  assert.equal(document.querySelector('.file-summary'), null);
  assert.equal(app.viewDirty, false);
  assert.equal(app.hasWork(), false);
  assert.equal(app.hasContent(), false);
  assert.equal(asksBeforeLeaving(window), false);
  headerButton(document, 'btn-wipe');
  assert.equal(document.querySelectorAll('.dialog').length, 0, 'there is nothing left to wipe');
});

test('a file can be dropped, named, sized and sent', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const bytes = new Uint8Array(3000).map((_, i) => (i * 7 + 3) % 251);
  const file = new File([bytes], '钱包地址 备份.txt', { type: 'text/plain' });

  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  const [textTab, fileTab] = view.querySelectorAll('.seg__item');
  click(fileTab);
  assert.equal(view.querySelector('textarea'), null, 'the message box gives way to the file picker');
  const zone = view.querySelector('.dropzone');
  zone.dispatchEvent(new StandInEvent('dragover', { bubbles: true, cancelable: true }));
  assert.ok(zone.classList.contains('dropzone--over'));
  zone.dispatchEvent(new StandInEvent('dragleave', { bubbles: true, cancelable: true }));
  assert.ok(!zone.classList.contains('dropzone--over'));
  zone.dispatchEvent(new StandInEvent('drop', { bubbles: true, cancelable: true, dataTransfer: { files: [file] } }));
  await waitFor(() => textIn(view.querySelector('.file-summary')).includes('钱包地址备份.txt'), 'the picked file to be shown');

  const summary = view.querySelector('.file-summary');
  assert.ok(squeezed(summary).includes('2.93KB'), squeezed(summary));
  assert.equal(view.querySelector('input[type=file]').isConnected, true, 'the hidden picker sits in the page');
  // Switching to text and back keeps the file.
  click(textTab);
  assert.ok(view.querySelector('textarea'));
  click(fileTab);
  assert.ok(textIn(view.querySelector('.file-summary')).includes('钱包地址备份.txt'), 'the file is still picked');

  // The codes are made to change fast: at the default 700 ms a round of this file takes the better part of a minute.
  app.settings.intervalMs = FRAME_INTERVAL_MS;
  click(view.querySelector('.btn--block'));
  const { frames, planned, screen } = await finishSending(device);
  assert.equal(frames.length, planned);
  assert.ok(planned > 6, `at the default size and error correction the file takes more than the six frames of a larger code (${planned})`);
  assert.equal(screen.title, '正在发送钱包地址备份.txt');
  assert.equal(screen.note, '校验码·接收端需核对');
  // The transfer works from a copy of its own: the form's copy is zeroed when the form goes away.
  assert.ok(bytes.every((byte, i) => byte === ((i * 7 + 3) % 251)), 'the file the test dropped is untouched: the page read its own copy');
  click(document.querySelector('.stage__controls .btn--danger'));
});

test('a file that is too large is refused before it is read', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document } = device;
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  const [textTab, fileTab] = view.querySelectorAll('.seg__item');
  click(fileTab);
  const tooBig = { name: 'huge.iso', size: 65 * 1024 * 1024, arrayBuffer: async () => { throw new Error('must not be read'); } };
  view.querySelector('.dropzone').dispatchEvent(new StandInEvent('drop', { bubbles: true, cancelable: true, dataTransfer: { files: [tooBig] } }));
  await waitFor(() => textIn(view.querySelector('.field-issue')).includes('文件过大'), 'the size complaint');
  assert.equal(view.querySelector('.btn--block').disabled, true);
  click(textTab);
  assert.equal(textIn(view.querySelector('.field-issue')), '', 'the complaint belongs to the file, not to the text');
});

test('a weak passphrase is warned about, and is sent once the operator confirms', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document } = device;
  const message = 'a message';
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  type(view.querySelector('textarea'), message);
  // The page starts with no passphrase at all. A weak one can only be typed once a passphrase is asked for.
  click(buttonNamed(view, '口令加密'));
  const input = view.querySelector('input[type=password]');
  const generated = input.value;
  assert.match(generated, GENERATED);
  const start = view.querySelector('.btn--block');
  const [eye, regenerate] = view.querySelectorAll('.passfield__row button');
  const complaint = view.querySelector('.passfield .field-issue');

  // A generated one-time passphrase is strong: there is nothing to complain about.
  assert.equal(squeezed(complaint), '');
  assert.equal(start.disabled, false);

  // A weak passphrase does not hold the transfer back. It is warned about, as a
  // warning and not as an error.
  type(input, 'password');
  assert.equal(start.disabled, false, 'a common word is allowed');
  assert.ok(squeezed(complaint).includes('太常见'), squeezed(complaint));
  assert.ok(complaint.classList.contains('field-issue--warn'));
  assert.equal(input.classList.contains('input--error'), false);
  type(input, 'abc');
  assert.ok(squeezed(complaint).includes('偏短'), squeezed(complaint));
  assert.equal(start.disabled, false, 'and so is a short one');

  // Symbols on their own are no passphrase at all: nothing to derive a key from.
  type(input, ' -- .. ');
  assert.equal(start.disabled, true);
  assert.ok(squeezed(complaint).includes('至少要有一个字母或数字'), squeezed(complaint));
  // A freshly generated one takes its place, without typing anything else.
  click(regenerate);
  assert.match(input.value, GENERATED);
  assert.notEqual(input.value, generated, 'a fresh one-time passphrase each time');
  assert.equal(start.disabled, false);
  assert.equal(squeezed(complaint), '');

  // A generated passphrase is shown, so the operator can read it off; the
  // field hides it again when the window loses focus, and shows it only on request.
  assert.equal(input.type, 'text');
  blur(device.window);
  assert.equal(input.type, 'password');
  click(eye);
  assert.equal(input.type, 'text');
  blur(device.window);
  assert.equal(input.type, 'password');

  // A four-digit passphrase can be guessed in moments, so the transfer waits for a decision.
  type(input, '1234');
  click(start);
  const dialog = overlay(document);
  assert.ok(dialog, 'the transfer waits to be confirmed');
  assert.ok(squeezed(dialog).includes('口令强度不足'), squeezed(dialog));
  assert.ok(squeezed(dialog).includes('约7位'), `the estimate is given (${squeezed(dialog)})`);
  assert.ok(!squeezed(dialog.querySelector('.dialog__body')).includes('1234'), 'the passphrase is not repeated');
  assert.equal(squeezed(buttonNamed(dialog, '仍然传输')), '仍然传输');
  assert.equal(start.disabled, true, 'and cannot be started a second time meanwhile');

  // Declining leaves everything as it was.
  click(buttonNamed(dialog, '取消'));
  await sleep(0);
  assert.equal(overlay(document), null);
  assert.equal(document.querySelector('.stage'), null, 'nothing is sent');
  assert.equal(input.value, '1234', 'the passphrase is left as it was typed');
  assert.equal(document.activeElement, input);
  assert.equal(start.disabled, false);
  assert.equal(regenerate.disabled, false, 'and the form can be used again');
  assert.equal(view.querySelector('textarea').disabled, false);

  // Accepting sends it, under that passphrase and no other.
  click(start);
  click(buttonNamed(overlay(document), '仍然传输'));
  const { frames } = await finishSending(device);
  assert.equal(frames.length, 1);
  const shown = document.querySelector('.passrow .fingerprint');
  click(document.querySelector('.passrow button'));
  assert.equal(squeezed(shown), '1234', 'the sending screen shows it as it was typed');
  const reader = new ReceiverSession();
  reader.setPassphrase('1234');
  assert.deepEqual((await reader.ingestText(frames[0].text)).bytes, encode(message));
  reader.dispose();
  const stranger = new ReceiverSession();
  stranger.setPassphrase('12345');
  assert.equal(await stranger.ingestText(frames[0].text), null, 'weak is not the same as open');
  stranger.dispose();
  click(document.querySelector('.stage__controls .btn--danger'));
  assert.equal(document.querySelector('.stage'), null);
});

test('nothing is encrypted until a passphrase is asked for', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  const message = '收款地址 bc1qxy2gdyedcjh09qwe';
  assert.equal(app.settings.protection, 'none', 'the page opens with no passphrase in mind');
  click(document.querySelector('#main .choice'));
  const view = document.querySelector('#main .view');
  const [none, passphrase] = view.querySelectorAll('[aria-labelledby="protection-label"] button');
  const warning = view.querySelector('.callout--warn');
  const passfield = view.querySelector('.passfield');
  const input = view.querySelector('input[type=password]');
  const start = view.querySelector('.btn--block');

  // Which one is chosen, and what the page says about it.
  assert.equal(none.getAttribute('aria-pressed'), 'true');
  assert.equal(passphrase.getAttribute('aria-pressed'), 'false');
  assert.equal(warning.hidden, false);
  assert.ok(textIn(warning).includes('拍到二维码的人可以读出内容'), squeezed(warning));
  assert.equal(passfield.hidden, true, 'there is no passphrase to type');
  assert.equal(input.type, 'password', 'and the one kept in reserve stays hidden');
  assert.equal(start.disabled, true, 'until there is something to send');

  type(view.querySelector('textarea'), message);
  assert.equal(start.disabled, false, 'and then nothing else is needed: no passphrase, no dialog');
  assert.match(textIn(view.querySelector('.summary')), /^保护方式不加密帧数1/);

  // Asking for a passphrase brings the field back with a fresh one-time code in it, and takes the warning away.
  click(passphrase);
  assert.equal(passphrase.getAttribute('aria-pressed'), 'true');
  assert.equal(none.getAttribute('aria-pressed'), 'false');
  assert.equal(warning.hidden, true);
  assert.equal(passfield.hidden, false);
  assert.match(input.value, GENERATED);
  assert.match(textIn(view.querySelector('.summary')), /^保护方式口令加密帧数1/);

  // Back again: the passphrase goes out of sight and is masked while it is not in use.
  click(view.querySelector('.passfield__row button'));
  assert.equal(input.type, 'text', 'shown, as a generated one is');
  click(none);
  assert.equal(passfield.hidden, true);
  assert.equal(input.type, 'password', 'masked while it is out of sight');
  assert.equal(warning.hidden, false);
  assert.equal(app.settings.protection, 'none');

  // The transfer goes out with nothing to type, and its codes say that they are not encrypted.
  click(start);
  assert.equal(overlay(document), null, 'nothing to confirm: the choice was made in the open');
  const { frames, fingerprint } = await finishSending(device);
  assert.equal(frames.length, 1);
  assert.equal(base45Decode(frames[0].text)[4], KDF_IDS.NONE, 'the frame carries no key');
  assert.equal(textIn(document.querySelector('.stage__title')), '正在发送文本消息');
  assert.equal(document.querySelector('.passrow'), null, 'no passphrase is shown, because there is none');
  const notice = [...document.querySelectorAll('.stage__warn')].find((element) => !element.hidden);
  assert.ok(notice, 'the sending screen says that the transfer is not encrypted');
  assert.ok(textIn(notice).includes('未加密'), squeezed(notice));
  assert.equal(textIn(document.querySelector('.check small')) + textIn(document.querySelector('.check .fingerprint')), `校验码·未加密，请接收端核对${fingerprint}`);
  assert.equal(document.querySelector('.stage__canvas').getAttribute('aria-label'), '未加密的二维码，请用接收端扫描');
  // So anyone can read it: no passphrase is asked for anywhere.
  const reader = new ReceiverSession();
  const item = await reader.ingestText(frames[0].text);
  assert.equal(utf8Decode(item.bytes), message);
  assert.equal(item.encrypted, false);
  assert.equal(fingerprintOf(item.fingerprint.toUpperCase()), fingerprint, 'the check code is the same one, with or without a passphrase');
  reader.dispose();
  click(document.querySelector('.stage__controls .btn--danger'));
  assert.equal(document.querySelector('.stage'), null);
});

test('the protection chosen lasts as long as the page is open, and starts over with a new page', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;
  click(document.querySelector('#main .choice'));
  chooseProtection(document.querySelector('#main .view'), false);
  chooseProtection(document.querySelector('#main .view'), true);
  click(document.querySelector('#main .btn--back'));
  click(document.querySelector('#main .choice'));
  assert.equal(document.querySelector('#main .view .passfield').hidden, false, 'still the passphrase, in this page');
  assert.equal(app.settings.protection, 'passphrase');

  const fresh = openDevice();
  t.after(() => fresh.environment.dispose());
  click(fresh.document.querySelector('#main .choice'));
  assert.equal(fresh.document.querySelector('#main .view .passfield').hidden, true, 'a new page starts with none');
  assert.equal(fresh.app.settings.protection, 'none', 'nothing is kept from one page to the next');
});

test('the header button speaks the other language, and a draft survives the switch', (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { app, document } = device;

  const langButton = document.getElementById('btn-lang');
  assert.equal(squeezed(langButton), 'EN', 'the button names the language it switches to');
  assert.equal(document.documentElement.lang, 'zh-CN');

  // A draft typed on the sending form.
  click(document.querySelector('#main .choice'));
  const area = document.querySelector('#main textarea');
  type(area, 'a draft that must survive a language switch');

  click(langButton);
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(squeezed(document.getElementById('lang-label')), '中文', 'now the other language is named');
  assert.equal(squeezed(document.querySelector('#main h1')), 'Send', 'the view is rebuilt in English');
  assert.equal(document.querySelector('#main textarea').value, 'a draft that must survive a language switch', 'the draft is still there');
  assert.equal(squeezed(document.querySelector('.btn--block')), 'Startthetransfer', 'and so are the words around it');
  assert.equal(document.getElementById('btn-home').title, 'Back to the start (the page does not reload)', 'the header says it too');

  // Back on the start screen, the staging hint speaks English too.
  click(document.querySelector('#main .btn--back'));
  app.staging.add({ kind: 'text', name: '', bytes: encode('kept'), sha256: 'AABBCCDD', encrypted: true });
  assert.ok(squeezed(document.querySelector('.callout--info')).includes('stagingareaholds1'), 'the hint is English');

  click(langButton);
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(squeezed(document.querySelector('#main h1')), '把信息带进隔离的电脑');
  assert.ok(squeezed(document.querySelector('.callout--info')).includes('暂留区里有1项'), 'and Chinese again');
});
