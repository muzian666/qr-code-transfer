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
import { t } from '../i18n.js';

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
    h('canvas', { class: 'stage__canvas', role: 'img', 'aria-label': encrypted ? t('stage.aria.encrypted') : t('stage.aria.plain') }),
    h('canvas', { class: 'stage__canvas', hidden: true }),
  ];
  const pausedCover = h('div', { class: 'stage__paused' }, t('stage.paused'));
  const counter = h('span', { class: 'stage__counter' });
  const nameText = session.kind === KIND.FILE ? utf8Decode(session.nameBytes) || t('kind.unnamed') : t('kind.text');
  const { head, tail } = fingerprintParts(session.hashHex);

  const fullHash = h('p', { class: 'hash stage__hint', hidden: true, style: { textAlign: 'center' } }, formatHash(session.hashHex));
  const densityWarn = h(
    'p',
    { class: 'stage__warn', role: 'status', hidden: true },
    t('stage.densityWarning'),
  );
  const hashToggle = button(t('stage.fullHash'), { size: 'sm', variant: 'ghost', onClick: () => {
    hashRevealed = !hashRevealed;
    fullHash.hidden = !hashRevealed;
    clear(hashToggle);
    hashToggle.append(icon(hashRevealed ? 'eye-off' : 'eye', 16), hashRevealed ? t('stage.hideHash') : t('stage.fullHash'));
  } });
  const passValue = h('span', { class: 'fingerprint' });
  const passToggle = button(t('act.show'), { size: 'sm', variant: 'ghost', onClick: () => {
    passRevealed = !passRevealed;
    renderPass();
  } });
  // Where an encrypted transfer shows its passphrase, an unencrypted one says that it has none.
  const protectionRow = encrypted
    ? h('div', { class: 'passrow' }, h('span', null, t('stage.pass')), passValue, passToggle)
    : h(
        'p',
        { class: 'stage__warn', role: 'status' },
        t('stage.plainWarning'),
      );
  const pauseButton = button(t('stage.pause'), { iconName: 'pause', onClick: () => setPaused(!paused), hidden: count === 1 });
  const fullscreenButton = button(t('stage.fullscreen'), { iconName: 'expand', onClick: () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  } });
  const stopButton = button(t('stage.stop'), { variant: 'danger', iconName: 'stop', onClick: () => stop() });

  const element = h(
    'div',
    { class: 'stage' },
    h(
      'div',
      { class: 'stage__top' },
      h('div', { class: 'stage__title' }, h('small', null, t('stage.sending')), h('span', null, nameText)),
      counter,
    ),
    h('div', { class: 'stage__body' }, h('div', { class: 'stage__qrbox' }, canvases[0], canvases[1], pausedCover)),
    h(
      'div',
      { class: 'stage__foot' },
      densityWarn,
      h('div', { class: 'check' }, h('small', null, session.kind === KIND.FILE ? t('stage.check.file') : encrypted ? t('stage.check.encrypted') : t('stage.check.plain')), h('span', { class: 'fingerprint' }, `${head} ···· ${tail}`)),
      fullHash,
      hashToggle,
      protectionRow,
      h('div', { class: 'stage__controls' }, pauseButton, fullscreenButton, stopButton),
      h('p', { class: 'stage__hint' }, count === 1 ? t('stage.hint.single') : t('stage.hint.cycle')),
    ),
  );

  function renderPass() {
    if (!encrypted) return;
    setText(passValue, passRevealed ? passphraseText : MASK);
    clear(passToggle);
    passToggle.append(icon(passRevealed ? 'eye-off' : 'eye', 16), passRevealed ? t('act.hide') : t('act.show'));
  }

  function renderCounter() {
    setText(counter, count === 1 ? t('stage.counter.single') : t('stage.counter.multi', { index: index + 1, count, round }));
  }

  function renderPaused() {
    pausedCover.hidden = !paused;
    for (const canvas of canvases) canvas.hidden = paused || canvas !== canvases[shown];
    clear(pauseButton);
    pauseButton.append(icon(paused ? 'play' : 'pause', 18), paused ? t('stage.resume') : t('stage.pause'));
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
    app.toast(t('stage.fail.toast'), 'danger');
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
    fullscreenButton.append(icon(fullscreen ? 'close' : 'expand', 18), fullscreen ? t('stage.exitFullscreen') : t('stage.fullscreen'));
  }

  function stop() {
    if (!running) return;
    app.navigate('home');
    app.toast(t('stage.done.toast'), 'ok');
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
