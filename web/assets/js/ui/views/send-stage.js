/**
 * The sending stage: a full-screen QR code that cycles through the frames of
 * a transfer until the user ends it. The channel is one-way, so the sender
 * cannot know when the receiver is done; the receiver confirms on its own
 * screen and the operator stops the loop here.
 */

import { KIND } from '../../protocol/message.js';
import { buildMatrix } from '../../qr/matrix.js';
import { drawMatrix, pixelsPerModule } from '../../qr/render.js';
import { utf8Decode, wipe } from '../../util/bytes.js';
import { button, clear, h, icon, setText } from '../dom.js';
import { fingerprintParts, formatHash } from '../format.js';

const MASK = '••••••••••••';

function qrSize() {
  return Math.max(160, Math.min(window.innerWidth - 32, window.innerHeight - 304, 760));
}

/** @param {import('../app.js').App} app */
export function createSendStageView(app, params) {
  const { session, passphraseText, pinId, bytesToWipe } = params;
  if (pinId) app.staging.pin(pinId);
  const count = session.count;
  // Without a passphrase nothing is encrypted: the codes say so, and so does this screen.
  const encrypted = session.encrypted;
  const intervalMs = app.settings.intervalMs;
  let index = 0;
  let round = 1;
  let running = true;
  let paused = false;
  let timer = null;
  let shown = 0;
  let matrix = null;
  let passRevealed = false;
  let hashRevealed = false;
  let fullscreen = false;

  const canvases = [
    h('canvas', { class: 'stage__canvas', role: 'img', 'aria-label': encrypted ? '加密二维码，请用接收端扫描' : '未加密的二维码，请用接收端扫描' }),
    h('canvas', { class: 'stage__canvas', hidden: true }),
  ];
  const pausedCover = h('div', { class: 'stage__paused' }, '已暂停');
  const counter = h('span', { class: 'stage__counter' });
  const nameText = session.kind === KIND.FILE ? utf8Decode(session.nameBytes) || '未命名文件' : '文本消息';
  const { head, tail } = fingerprintParts(session.hashHex);

  const fullHash = h('p', { class: 'hash stage__hint', hidden: true, style: { textAlign: 'center' } }, formatHash(session.hashHex));
  const densityWarn = h(
    'p',
    { class: 'stage__warn', role: 'status', hidden: true },
    '屏幕像素不足以清晰显示这个尺寸的二维码，接收端可能无法识别。请结束传输，改用较小的二维码尺寸。',
  );
  const hashToggle = button('完整 SHA-256', { size: 'sm', variant: 'ghost', onClick: () => {
    hashRevealed = !hashRevealed;
    fullHash.hidden = !hashRevealed;
    clear(hashToggle);
    hashToggle.append(icon(hashRevealed ? 'eye-off' : 'eye', 16), hashRevealed ? '收起 SHA-256' : '完整 SHA-256');
  } });
  const passValue = h('span', { class: 'fingerprint' });
  const passToggle = button('显示', { size: 'sm', variant: 'ghost', onClick: () => {
    passRevealed = !passRevealed;
    renderPass();
  } });
  // Where an encrypted transfer shows its passphrase, an unencrypted one says that it has none.
  const protectionRow = encrypted
    ? h('div', { class: 'passrow' }, h('span', null, '口令'), passValue, passToggle)
    : h(
        'p',
        { class: 'stage__warn', role: 'status' },
        '未加密：无需口令，接收端直接扫描。拍到二维码的人可以读出内容，也可以伪造内容，请对方核对校验码。',
      );
  const pauseButton = button('暂停', { iconName: 'pause', onClick: () => setPaused(!paused), hidden: count === 1 });
  const fullscreenButton = button('全屏', { iconName: 'expand', onClick: () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  } });
  const stopButton = button('结束传输', { variant: 'danger', iconName: 'stop', onClick: () => stop() });

  const element = h(
    'div',
    { class: 'stage' },
    h(
      'div',
      { class: 'stage__top' },
      h('div', { class: 'stage__title' }, h('small', null, '正在发送'), h('span', null, nameText)),
      counter,
    ),
    h('div', { class: 'stage__body' }, h('div', { class: 'stage__qrbox' }, canvases[0], canvases[1], pausedCover)),
    h(
      'div',
      { class: 'stage__foot' },
      densityWarn,
      h('div', { class: 'check' }, h('small', null, session.kind === KIND.FILE ? '校验码 · 接收端需核对' : encrypted ? '校验码 · 接收端可选核对' : '校验码 · 未加密，请接收端核对'), h('span', { class: 'fingerprint' }, `${head} ···· ${tail}`)),
      fullHash,
      hashToggle,
      protectionRow,
      h('div', { class: 'stage__controls' }, pauseButton, fullscreenButton, stopButton),
      h('p', { class: 'stage__hint' }, count === 1 ? '请用接收端的摄像头扫描这个二维码。' : '二维码会循环显示。接收端提示「接收完成」后，点击「结束传输」。'),
    ),
  );

  function renderPass() {
    if (!encrypted) return;
    setText(passValue, passRevealed ? passphraseText : MASK);
    clear(passToggle);
    passToggle.append(icon(passRevealed ? 'eye-off' : 'eye', 16), passRevealed ? '隐藏' : '显示');
  }

  function renderCounter() {
    setText(counter, count === 1 ? '共 1 帧' : `第 ${index + 1} / ${count} 帧 · 第 ${round} 轮`);
  }

  function renderPaused() {
    pausedCover.hidden = !paused;
    for (const canvas of canvases) canvas.hidden = paused || canvas !== canvases[shown];
    clear(pauseButton);
    pauseButton.append(icon(paused ? 'play' : 'pause', 18), paused ? '继续' : '暂停');
  }

  /** Fewer than two device pixels per module cannot be filmed reliably. */
  function renderDensity() {
    densityWarn.hidden = !matrix || pixelsPerModule(matrix, qrSize()) >= 2;
  }

  async function show(frameIndex) {
    const nextMatrix = buildMatrix(await session.frameText(frameIndex), session.capacity.ecc);
    if (!running) return;
    matrix = nextMatrix;
    index = frameIndex;
    if (!paused) {
      const next = 1 - shown;
      drawMatrix(canvases[next], matrix, qrSize());
      canvases[shown].hidden = true;
      canvases[next].hidden = false;
      shown = next;
    }
    renderDensity();
    renderCounter();
  }

  function schedule() {
    if (!running || paused) return;
    timer = setTimeout(tick, intervalMs);
  }

  async function tick() {
    if (!running || paused) return;
    const next = (index + 1) % count;
    if (next === 0) round += 1;
    try {
      await show(next);
    } catch {
      fail();
      return;
    }
    schedule();
  }

  /** The codes can no longer be shown: stop, rather than freeze on a stale frame. */
  function fail() {
    if (!running) return;
    running = false;
    clearTimeout(timer);
    for (const canvas of canvases) canvas.hidden = true;
    app.toast('二维码无法显示，请结束传输后重试。', 'danger');
  }

  function setPaused(next) {
    if (!running || paused === next || count === 1) return;
    paused = next;
    clearTimeout(timer);
    renderPaused();
    if (!paused) {
      // Resume on the frame the receiver was last shown, so none is skipped.
      show(index).then(schedule, fail);
    }
  }

  function redraw() {
    if (matrix && !paused) drawMatrix(canvases[shown], matrix, qrSize());
    renderDensity();
  }

  function onKey(event) {
    if (event.code !== 'Space' || event.target !== document.body) return;
    event.preventDefault();
    setPaused(!paused);
  }

  function onFullscreenChange() {
    fullscreen = Boolean(document.fullscreenElement);
    clear(fullscreenButton);
    fullscreenButton.append(icon(fullscreen ? 'close' : 'expand', 18), fullscreen ? '退出全屏' : '全屏');
  }

  function stop() {
    if (!running) return;
    app.navigate('home');
    app.toast('传输已结束。如果接收端还没有完成，可以重新发送。', 'ok');
  }

  window.addEventListener('resize', redraw);
  document.addEventListener('keydown', onKey);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  const offMask = app.addMask(() => {
    if (passRevealed) {
      passRevealed = false;
      renderPass();
    }
  });

  app.setBusy(true);
  app.setViewDirty(true);
  renderPass();
  renderPaused();
  show(0).then(schedule, fail);

  return {
    element,
    unmount() {
      running = false;
      clearTimeout(timer);
      window.removeEventListener('resize', redraw);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      offMask();
      if (fullscreen && document.fullscreenElement) document.exitFullscreen?.();
      // Drop the last codes shown: a canvas keeps its pixels until it is resized.
      for (const canvas of canvases) {
        canvas.width = 0;
        canvas.height = 0;
      }
      session.dispose();
      if (bytesToWipe) wipe(bytesToWipe);
      if (pinId) app.staging.unpin(pinId);
      app.setBusy(false);
    },
  };
}
