/**
 * Ways of driving the page the way a user does: clicks, typed input, dropped
 * files, and a camera that shows what is on a sending screen.
 *
 * Each device is one page environment. A transfer between two devices is made
 * on the first, read off the pixels its screen really drew, and only then
 * shown to the camera of the second.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { after } from 'node:test';

import { App } from '../../web/assets/js/ui/app.js';
import { createDecoder } from '../../web/assets/js/qr/decode.js';
import { buildMatrix } from '../../web/assets/js/qr/matrix.js';
import { drawMatrix } from '../../web/assets/js/qr/render.js';
import { setLang } from '../../web/assets/js/ui/i18n.js';
import { createCameraStream, createCanvas, installStandIns, parseHtml, StandInEvent } from './stand-ins.js';

// jsQR ships as a browser bundle that registers itself on the `self` global.
globalThis.self = globalThis;
await import('../../web/vendor/jsQR.js');

export const PAGE = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8');

/** How fast the codes change on the sending screen in tests. The page's default is 700 ms, far too slow to wait for. */
export const FRAME_INTERVAL_MS = 15;

/** The shape of a generated one-time passphrase. */
export const GENERATED = /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/;

/** Characters of the check code typed at each end, as the page asks for. */
export const CHECK_CHARS = 8;

// ----- a device -----------------------------------------------------------------

/** The pages a test file has open, each with the function that closes it. */
const openPages = new Set();

// A page a test forgot to close would keep its timers, and the worker would never finish: they are
// closed here instead, and the lapse is reported rather than hidden.
after(() => {
  const left = [...openPages];
  for (const close of left) close();
  openPages.clear();
  if (left.length > 0) {
    throw new Error(`${left.length} page(s) were opened by a test and never closed: dispose() the environment, on the failing path too`);
  }
});

/** A fresh device: the real page document, with the application started on it. */
export function openDevice({ insecure = false } = {}) {
  const environment = installStandIns();
  // The tests are written against the Chinese words of the interface.
  setLang('zh');
  // A page loaded over plain HTTP from another machine is not a secure context.
  environment.window.isSecureContext = !insecure;
  parseHtml(PAGE, environment.document);
  const { document } = environment;
  const app = new App({
    main: document.getElementById('main'),
    layerRoot: document.getElementById('layer-root'),
    toastRoot: document.getElementById('toast-root'),
    topbar: document.getElementById('topbar'),
    statusline: document.getElementById('statusline'),
  });
  app.start();
  // The page stops with its environment, as it does on pagehide: a camera or a transfer it has
  // running must not outlive the globals it runs on, nor schedule anything after they are gone.
  const dispose = environment.dispose;
  const close = () => {
    openPages.delete(close);
    dispose();
  };
  environment.onDispose(() => app._destroy());
  environment.dispose = close;
  openPages.add(close);
  return { app, document, window: environment.window, environment };
}

// ----- input --------------------------------------------------------------------

export const squeeze = (text) => text.replace(/\s+/g, '');

export function squeezed(element) {
  return squeeze(element.textContent);
}

/** The text of an element that may not be there yet. */
export function textIn(element) {
  return squeeze(element?.textContent ?? '');
}

export function buttonNamed(root, text) {
  const button = findButton(root, text);
  assert.ok(button, `there is no button named "${text}"`);
  return button;
}

/** The first button under `root` whose label contains `text`, or null. */
export function findButton(root, text) {
  return root.querySelectorAll('button').find((element) => squeezed(element).includes(text)) ?? null;
}

/** The overlay that is open right now: a drawer or a dialog. */
export function overlay(document) {
  return document.querySelector('#layer-root [role=dialog]');
}

export function click(element) {
  assert.ok(element, 'the control exists');
  assert.equal(element.disabled, false, 'the control is enabled');
  element.click();
}

/** Whether the page would ask before being left. */
export function asksBeforeLeaving(window) {
  const event = new StandInEvent('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** What the corner of the screen is saying just now. */
export function toasts(document) {
  return [...document.querySelectorAll('.toast')].map((toast) => squeezed(toast));
}

export function type(input, text) {
  input.focus();
  input.value = text;
  input.dispatchEvent(new StandInEvent('input', { bubbles: true }));
}

export function press(element, key) {
  element.dispatchEvent(new StandInEvent('keydown', { key, code: key === ' ' ? 'Space' : key, bubbles: true, cancelable: true }));
}

/** The space bar, pressed while no control has the focus. */
export function space(document) {
  press(document.body, ' ');
}

export function blur(window) {
  window.dispatchEvent(new StandInEvent('blur'));
}

export async function waitFor(read, label, timeoutMs = 15_000) {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await sleep(3);
  }
}

export const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex').toUpperCase();

/** `ABCD1234 ···· WXYZ5678`, as both screens show a check code. */
export function fingerprintOf(hex) {
  return `${hex.slice(0, CHECK_CHARS)}····${hex.slice(-CHECK_CHARS)}`;
}

/** The two halves of a check code as a sending screen shows it, to be typed on the receiving one. */
export function checkParts(screenCode) {
  const [head, tail] = screenCode.split('····');
  return { head, tail };
}

// ----- the sending screen ------------------------------------------------------------

/** A cheap identity of what a canvas shows right now. */
export function signature(canvas) {
  const { data } = canvas._bitmap();
  let text = '';
  for (let i = 0; i < 24; i += 1) text += `${data[(i * 6779) % data.length]},`;
  return text;
}

function snapshot(canvas) {
  const copy = createCanvas();
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext('2d').drawImage(canvas, 0, 0, copy.width, copy.height);
  return copy;
}

/**
 * Watches the sending screen until the planned number of different codes has
 * been seen, and returns each with the frame text it decodes to.
 *
 * Every frame the screen draws is kept as it was drawn, so that none is missed
 * between two looks at the screen. Looking by the clock is a lottery: the
 * reader and the screen run at about the same pace, and on a busy machine the
 * last few frames can stay unseen for a long time.
 */
export async function readTheScreen(document) {
  const decoder = createDecoder();
  const counter = squeezed(document.querySelector('.stage__counter'));
  const planned = counter.startsWith('共') ? 1 : Number(counter.split('/')[1].match(/\d+/)[0]);
  const frames = new Map();
  const drawn = [];
  const contexts = [];
  for (const canvas of document.querySelectorAll('.stage__canvas')) {
    const context = canvas.getContext('2d');
    if (!('kept' in context)) {
      const drawImage = context.drawImage;
      context.kept = null;
      context.drawImage = function (...args) {
        drawImage.apply(this, args);
        if (this.kept !== null) this.kept.push(snapshot(canvas));
      };
    }
    context.kept = drawn;
    contexts.push(context);
  }
  try {
    await waitFor(
      async () => {
        while (drawn.length > 0) {
          const canvas = drawn.shift();
          const [text] = await decoder.scan(canvas, { maxWidth: 2000 });
          if (text && !frames.has(text)) frames.set(text, canvas);
        }
        return frames.size === planned;
      },
      `${planned} codes on the sending screen`,
    ).catch((error) => {
      throw new Error(`${error.message} (seen ${frames.size})`);
    });
  } finally {
    for (const context of contexts) context.kept = null;
  }
  return { planned, frames: [...frames].map(([text, canvas]) => ({ text, canvas })) };
}

/** Waits for the sending screen and reads everything it shows. `fingerprint` is the check code as the screen shows it, `checkCode` the whole of it. */
export async function finishSending(device) {
  const { document } = device;
  await waitFor(() => document.querySelector('.stage') && squeezed(document.querySelector('.stage__counter')), 'the sending screen');
  const { planned, frames } = await readTheScreen(document);
  // The whole check code is on the screen on request; it is read that way and hidden again.
  const toggle = document.querySelector('.stage__foot .btn--ghost');
  click(toggle);
  const checkCode = squeezed(document.querySelector('.stage .hash'));
  click(toggle);
  return {
    frames,
    planned,
    checkCode,
    fingerprint: squeezed(document.querySelector('.check .fingerprint')),
    screen: {
      title: squeezed(document.querySelector('.stage__title')),
      note: squeezed(document.querySelector('.check small')),
      counter: squeezed(document.querySelector('.stage__counter')),
    },
  };
}

/** Types the two halves of a check code as a sending screen shows it, and leaves the confirming to the caller. */
export function enterCheckFrom(card, screenCode) {
  const { head, tail } = checkParts(screenCode);
  type(card.querySelector('input[aria-label="前 8 位"]'), head);
  type(card.querySelector('input[aria-label="后 8 位"]'), tail);
}

/** Compares the check code of `card` with the one `screenCode` shows on the sending screen, as the receiver should. */
export function verifyWith(card, screenCode) {
  if (!card.querySelector('.verify')) click(buttonNamed(card, '核对校验码'));
  enterCheckFrom(card, screenCode);
  click(buttonNamed(card, '确认'));
}

/**
 * Chooses on the sending view how the transfer is protected: with a
 * passphrase, or not encrypted at all, which is what the page starts with.
 */
export function chooseProtection(view, encrypted) {
  click(buttonNamed(view, encrypted ? '口令加密' : '不加密'));
}

/** The sending device: types a message and starts showing its codes. */
export async function sendText(device, text, { encrypted = true } = {}) {
  const { app, document } = device;
  app.settings.intervalMs = FRAME_INTERVAL_MS;
  click(buttonNamed(document.querySelector('#main'), '发送把文本'));
  const view = document.querySelector('#main .view');
  type(view.querySelector('textarea'), text);
  chooseProtection(view, encrypted);
  const passphrase = encrypted ? view.querySelector('input[type=password]').value : null;
  if (encrypted) assert.match(passphrase, GENERATED, 'a generated one-time passphrase');
  const planned = Number(squeezed(view.querySelector('.summary')).match(/帧数(\d+)/)[1]);
  click(buttonNamed(view, '开始传输'));
  return { passphrase, encrypted, planned, ...(await finishSending(device)) };
}

/** The sending device: starts showing the codes of what was composed. */
export async function startRelay(device, { encrypted = true } = {}) {
  device.app.settings.intervalMs = FRAME_INTERVAL_MS;
  const view = device.document.querySelector('#main .view');
  chooseProtection(view, encrypted);
  const passphrase = encrypted ? view.querySelector('input[type=password]').value : null;
  if (encrypted) assert.match(passphrase, GENERATED, 'a new generated one-time passphrase');
  click(buttonNamed(view, '开始传输'));
  return { passphrase, encrypted, ...(await finishSending(device)) };
}

/** The sending device: drops a file and starts showing its codes. */
export async function sendFile(device, file, { encrypted = true } = {}) {
  const { app, document } = device;
  app.settings.intervalMs = FRAME_INTERVAL_MS;
  click(buttonNamed(document.querySelector('#main'), '发送把文本'));
  const view = document.querySelector('#main .view');
  click(buttonNamed(view, '文件'));
  view.querySelector('.dropzone').dispatchEvent(new StandInEvent('drop', { bubbles: true, cancelable: true, dataTransfer: { files: [file] } }));
  await waitFor(() => textIn(view.querySelector('.file-summary')).includes(squeeze(file.name)), 'the picked file to be shown');
  chooseProtection(view, encrypted);
  const passphrase = encrypted ? view.querySelector('input[type=password]').value : null;
  if (encrypted) assert.match(passphrase, GENERATED, 'a generated one-time passphrase');
  const planned = Number(squeezed(view.querySelector('.summary')).match(/帧数(\d+)/)[1]);
  click(buttonNamed(view, '开始传输'));
  return { passphrase, encrypted, planned, ...(await finishSending(device)) };
}

/** A canvas that shows any QR code at all, as another application might. */
export function codeCanvas(text, cssSize = 315) {
  const canvas = createCanvas();
  drawMatrix(canvas, buildMatrix(text, 'M'), cssSize);
  return canvas;
}

// ----- the receiving device ------------------------------------------------------------

export function openReceive(device) {
  const { document } = device;
  click(buttonNamed(document.querySelector('#main'), '接收用摄像头'));
  return document.querySelector('#main .view');
}

function passphraseInput(document) {
  return document.querySelector('#main input[type=password]');
}

/** Types the passphrase and confirms it with Enter, as the page asks. */
export function confirmPassphrase(document, passphrase) {
  const input = passphraseInput(document);
  type(input, passphrase);
  press(input, 'Enter');
}

/** What the receive view is telling the user. */
export function notices(document) {
  return [...document.querySelectorAll('#main .callout')].map((callout) => squeezed(callout));
}

/**
 * Points the camera at the given codes and starts scanning. The camera shows
 * one code per look and moves on with every look the page takes, so that each
 * code is seen once a round and none is missed between two looks. The order is
 * the reverse of the sending order: what arrives first is never the first
 * frame sent, and some arrive before the passphrase is typed.
 */
export async function scanCodes(device, frames) {
  const { document, environment } = device;
  const stream = createCameraStream();
  const frame = createCanvas();
  frame.width = stream.width;
  frame.height = stream.height;
  const context = frame.getContext('2d');
  let shown = 0;
  const paint = (code) => {
    context.fillStyle = '#262a30';
    context.fillRect(0, 0, frame.width, frame.height);
    if (code) context.drawImage(code, 162, 82, 315, 315);
  };
  paint(frames[0].canvas);
  // What the page gets each time it looks at the camera.
  stream.frame = {
    _bitmap() {
      paint(frames[shown].canvas);
      shown = (shown + frames.length - 1) % frames.length;
      return frame._bitmap();
    },
  };
  const requests = [];
  environment.getUserMedia = async (constraints) => {
    requests.push(constraints);
    return stream;
  };
  click(buttonNamed(document.querySelector('#main'), '开始扫描'));
  await waitFor(() => buttonNamed(document.querySelector('#main'), '停止扫描').hidden === false, 'the camera to start');
  assert.deepEqual(
    requests,
    [{ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } }],
    'one request, for the back camera only, and never for a microphone',
  );
  return stream;
}

/**
 * Opens the receive view, confirms the passphrase and starts the camera on the codes.
 * Without a passphrase the camera starts on its own: a transfer that was not
 * encrypted needs none.
 */
export async function startCamera(device, { passphrase = null, frames }) {
  openReceive(device);
  if (passphrase !== null) confirmPassphrase(device.document, passphrase);
  return scanCodes(device, frames);
}

/** The first item the receiving device has to show, once it has arrived. */
export async function receivedItem(document) {
  return waitFor(() => document.querySelector('#main .item'), 'the item to arrive');
}

export function receivedItems(document) {
  return [...document.querySelectorAll('#main .item')];
}

export function stopCamera(document) {
  click(buttonNamed(document.querySelector('#main'), '停止扫描'));
}

/** A button of the page header, by the id the page document gives it. */
export function headerButton(document, id) {
  return click(document.getElementById(id));
}

/**
 * Turns, through the settings dialog, the setting that makes a text wait for
 * its check code as a file does. Returns the switch as the dialog shows it.
 */
export function setTextCheck(document, on) {
  headerButton(document, 'btn-settings');
  const dialog = document.querySelector('#layer-root .dialog');
  const toggle = [...dialog.querySelectorAll('[role=switch]')].at(-1);
  if ((toggle.getAttribute('aria-checked') === 'true') !== on) click(toggle);
  click(buttonNamed(dialog, '完成'));
  return toggle;
}
