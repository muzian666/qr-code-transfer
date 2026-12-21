/**
 * The page document, the shell and the sending side, driven the way a user
 * drives them. The receiving side is in receive.test.js.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { ReceiverSession } from '../web/assets/js/protocol/receiver.js';
import { KDF_IDS } from '../web/assets/js/protocol/frame.js';
import { base45Decode } from '../web/assets/js/util/base45.js';
import { utf8Decode } from '../web/assets/js/util/bytes.js';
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

  const { passphrase, frames, fingerprint, screen } = await sendText(device, message);
  assert.equal(frames.length, 1, 'a short message fits in one code');
  const digest = sha256Hex(bytes);
  assert.equal(fingerprint, fingerprintOf(digest));
  assert.equal(screen.title, '正在发送文本消息');
  assert.equal(screen.note, '校验码·接收端可选核对');
  assert.equal(screen.counter, '共1帧');

  // The passphrase is hidden until asked for, and hidden again when the window loses focus.
  const shown = document.querySelector('.passrow .fingerprint');
  assert.ok(!squeezed(shown).includes(passphrase), 'the passphrase is masked');
  click(document.querySelector('.passrow button'));
  assert.equal(squeezed(shown), passphrase);
  blur(window);
  assert.ok(!squeezed(shown).includes(passphrase), 'masked again on blur');
  // The full hash is hidden as well: the check is made against the other screen.
  assert.ok(document.querySelector('.stage .hash').hidden);
  click(document.querySelector('.stage__foot .btn--ghost'));
  assert.equal(squeezed(document.querySelector('.stage .hash')), digest);
  assert.ok(document.querySelector('.stage__paused').hidden, 'nothing pauses a single frame');
  assert.ok(document.querySelector('.stage__controls button').hidden, 'so there is no pause control');
  assert.ok(document.querySelector('.stage__warn').hidden, 'and the screen has enough pixels');

  assert.equal(app.busy, true, 'an idle wipe must not interrupt a transfer');
  assert.equal(app.hasWork(), true, 'leaving the page now would lose the transfer');

  // An independent reader makes sure the code on the screen really carries the message.
  const reader = new ReceiverSession();
  reader.setPassphrase(passphrase);
  assert.deepEqual((await reader.ingestText(frames[0].text)).bytes, bytes);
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

test('a file can be dropped, named, sized and sent', async (t) => {
  const device = openDevice();
  t.after(() => device.environment.dispose());
  const { document } = device;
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
  const digest = sha256Hex(bytes);
  assert.ok(squeezed(summary).includes(fingerprintOf(digest)), 'the checksum is shown with the file');
  assert.equal(view.querySelector('input[type=file]').isConnected, true, 'the hidden picker sits in the page');
  // Switching to text and back keeps the file.
  click(textTab);
  assert.ok(view.querySelector('textarea'));
  click(fileTab);
  assert.ok(textIn(view.querySelector('.file-summary')).includes('钱包地址备份.txt'), 'the file is still picked');

  click(view.querySelector('.btn--block'));
  const { frames, fingerprint, screen } = await finishSending(device);
  assert.equal(frames.length, 6);
  assert.equal(screen.title, '正在发送钱包地址备份.txt');
  assert.equal(screen.note, '校验码·接收端需核对');
  assert.equal(fingerprint, fingerprintOf(digest));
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
  const { frames } = await finishSending(device);
  assert.equal(frames.length, 1);
  assert.equal(base45Decode(frames[0].text)[4], KDF_IDS.NONE, 'the frame carries no key');
  assert.equal(textIn(document.querySelector('.stage__title')), '正在发送文本消息');
  assert.equal(document.querySelector('.passrow'), null, 'no passphrase is shown, because there is none');
  const notice = [...document.querySelectorAll('.stage__warn')].find((element) => !element.hidden);
  assert.ok(notice, 'the sending screen says that the transfer is not encrypted');
  assert.ok(textIn(notice).includes('未加密'), squeezed(notice));
  assert.equal(textIn(document.querySelector('.check')), `校验码·未加密，请接收端核对${fingerprintOf(sha256Hex(encode(message)))}`);
  assert.equal(document.querySelector('.stage__canvas').getAttribute('aria-label'), '未加密的二维码，请用接收端扫描');
  // So anyone can read it: no passphrase is asked for anywhere.
  const reader = new ReceiverSession();
  const item = await reader.ingestText(frames[0].text);
  assert.equal(utf8Decode(item.bytes), message);
  assert.equal(item.encrypted, false);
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
