/**
 * Receive: scan QR codes with the camera (or from images), open the frames with
 * the passphrase when they are encrypted, and hand the result to the staging
 * area after the user has compared the check code with the sending screen: a
 * file always, and a text when the setting asks for it. Otherwise a text can
 * be shown as soon as it arrives, and the comparison is offered all the same.
 *
 * A transfer without a passphrase needs none here: its frames are read as they
 * are. What arrives that way is marked as unencrypted, on this page and on the
 * item, because nothing shows where it came from.
 *
 * The camera is on only while there is something to receive: once everything
 * being received has arrived it is let go, and it stays off until the user
 * starts it again. A transfer that failed, or could not be kept, leaves it on,
 * because its codes have to be shown once more.
 *
 * The page holds only what is on it. A transfer that has not arrived lives
 * here and nowhere else: when the page is left, its keys and its decrypted
 * chunks are forgotten, and until then they count as work that a wipe or a
 * reload would destroy.
 */

import { KDF_IDS } from '../../protocol/frame.js';
import { KIND } from '../../protocol/message.js';
import { TRANSFER_STATE } from '../../protocol/receiver.js';
import { CameraError, CameraScanner } from '../../qr/camera.js';
import { decodeImageFiles } from '../../qr/images.js';
import { wipe } from '../../util/bytes.js';
import { button, clear, h, icon, setHidden, setText } from '../dom.js';
import { t } from '../i18n.js';
import { createItemCard } from '../item-card.js';
import { createPassphraseField } from '../passphrase-field.js';
import { playTone } from '../sound.js';

/** The codes' advisory remarks, as keys of the string table. */
const NOTICE_KEYS = {
  'unsupported-version': 'notice.unsupportedVersion',
  'unsupported-kdf': 'notice.unsupportedKdf',
  busy: 'notice.busy',
  'derivation-throttled': 'notice.derivationThrottled',
  'malformed-frame': 'notice.malformedFrame',
};

/** The reasons a transfer can be dropped, as keys of the string table. */
const ERROR_KEYS = {
  'key-derivation-failed': 'receive.error.derivationFailed',
  malformed: 'receive.error.malformed',
  inconsistent: 'receive.error.inconsistent',
  'too-large': 'receive.error.tooLarge',
  'size-mismatch': 'receive.error.sizeMismatch',
  'hash-mismatch': 'receive.error.hashMismatch',
};

/** Why a picture was not read, as keys of the string table. */
const SKIPPED_KEYS = {
  'too-large': 'receive.images.skipped.too-large',
  unsupported: 'receive.images.skipped.unsupported',
  unreadable: 'receive.images.skipped.unreadable',
};

const NOTICE_INTERVAL_MS = 8000;
/** How often the images of one choice are offered, as the camera would show them again. */
const IMAGE_ATTEMPTS = 3;

function cameraSupported() {
  return Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
}

/** @param {import('../app.js').App} app */
export function createReceiveView(app) {
  const receiver = app.receiver;
  const camera = cameraSupported();
  const cleanups = [];
  const cards = new Map();
  const noticeAt = new Map();
  let scanner = null;
  let statusState = null;
  let hadPassphrase = false;
  let disposed = false;
  /** The image choice being read, cancelled when the page is left. */
  let imageJob = null;
  /** The passphrase was reported wrong and has not been cleared since. */
  let rejecting = false;

  // --- controls ------------------------------------------------------------

  const passphrase = createPassphraseField({
    hint: camera ? t('receive.passHint.camera') : t('receive.passHint.noCamera'),
    // The receiver acts on a committed value only, so a half-typed passphrase is never tried.
    onCommit: applyPassphrase,
  });

  const video = h('video', { muted: true, autoplay: true, playsinline: true, 'aria-hidden': 'true' });
  const scanBox = h(
    'div',
    { class: 'scan', hidden: true },
    video,
    h(
      'div',
      { class: 'scan__frame' },
      h('span', { class: 'scan__corner scan__corner--tl' }),
      h('span', { class: 'scan__corner scan__corner--tr' }),
      h('span', { class: 'scan__corner scan__corner--bl' }),
      h('span', { class: 'scan__corner scan__corner--br' }),
    ),
    h('div', { class: 'scan__hint' }, t('receive.scanHint')),
  );

  const startButton = button(t('receive.startScan'), { variant: 'primary', size: 'lg', iconName: 'scan', onClick: () => void startScanning() });
  const stopButton = button(t('receive.stopScan'), { iconName: 'stop', onClick: () => stopScanning(), hidden: true });
  const imageInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  const imageButton = button(t('receive.fromImages'), { iconName: 'image', onClick: () => imageInput.click() });
  const engineLabel = h('span', { class: 'field__hint' });
  const status = h('div', { class: 'stack stack--tight' });
  const progressTitle = h('strong');
  const progressCount = h('span', { class: 'mono' });
  const progressBar = h('div', { class: 'progress__bar' });
  const progressBox = h(
    'div',
    { class: 'progress', hidden: true },
    h('div', { class: 'progress__head' }, progressTitle, progressCount),
    h('div', { class: 'progress__track' }, progressBar),
  );
  const results = h('div', { class: 'results' });

  const element = h(
    'div',
    { class: 'view' },
    h(
      'div',
      { class: 'view__head' },
      button(t('act.back'), { variant: 'ghost', class: 'btn--back', iconName: 'arrow-left', onClick: () => app.navigate('home') }),
      h('h1', { text: t('receive.title') }),
    ),
    h(
      'section',
      { class: 'card stack' },
      passphrase.element,
      h('div', { class: 'btn-row' }, startButton, imageButton, stopButton),
      engineLabel,
      imageInput,
      scanBox,
      status,
      progressBox,
    ),
    results,
  );

  // --- status and progress -------------------------------------------------

  function renderStatus() {
    clear(status);
    if (!statusState) return;
    const iconName = statusState.kind === 'ok' ? 'check' : statusState.kind === 'info' ? 'info' : 'alert';
    status.append(
      h(
        'div',
        { class: `callout callout--${statusState.kind}`, role: statusState.kind === 'danger' ? 'alert' : 'status' },
        icon(iconName, 18),
        h('span', { text: statusState.text }),
      ),
    );
  }

  function setStatus(kind, text) {
    statusState = kind ? { kind, text } : null;
    renderStatus();
  }

  /** Shows the transfer seen most recently, out of those still being received, and says whether there is any. */
  function renderProgress() {
    const pending = receiver.pending();
    app.setViewDirty(pending.length > 0);
    let transfer = null;
    for (const candidate of pending) {
      if (!transfer || candidate.lastSeenAt > transfer.lastSeenAt) transfer = candidate;
    }
    if (!transfer) {
      setHidden(progressBox, true);
      return;
    }
    setHidden(progressBox, false);
    // Until the first frame arrives nothing says whether this is a text or a file.
    const label = !transfer.hasManifest ? t('kind.newTransfer') : transfer.kind === KIND.FILE ? transfer.name || t('kind.file') : t('kind.text');
    let title = label;
    // A transfer that is not encrypted waits for no passphrase, whatever state it is in.
    if (transfer.kdfId !== KDF_IDS.NONE) {
      if (transfer.state === TRANSFER_STATE.DERIVING) title = t('receive.progress.deriving', { label });
      else if (transfer.state === TRANSFER_STATE.AWAITING) title = t('receive.progress.awaiting', { label });
      else if (transfer.state === TRANSFER_STATE.REJECTED) title = t('receive.progress.rejected', { label });
    }
    setText(progressTitle, title);
    setText(
      progressCount,
      transfer.hasManifest
        ? t('receive.progress.count', { got: transfer.receivedDataFrames, total: transfer.totalDataFrames })
        : t('receive.progress.waiting', { got: transfer.receivedDataFrames }),
    );
    progressBar.style.width = `${Math.round(transfer.progress * 100)}%`;
  }

  function onItem(item) {
    let entry;
    try {
      entry = app.staging.add({
        kind: item.kind,
        name: item.name,
        bytes: item.bytes,
        sha256: item.sha256,
        fingerprint: item.fingerprint,
        legacyCheck: item.legacyCheck,
        verified: false,
        encrypted: item.encrypted,
      });
    } catch {
      wipe(item.bytes);
      setStatus('danger', t('receive.stagingFull'));
      renderProgress();
      return;
    }
    const card = createItemCard(app, entry.id);
    cards.set(entry.id, card);
    results.prepend(card.element);
    // What arrived without a passphrase could have been put there by anyone who
    // could show a code to the camera. The check code is the only thing that ties
    // it to the sending screen, so it is asked for; a text that can be shown at
    // once is asked for all the same.
    const isFile = entry.kind === KIND.FILE;
    const shown = isFile || app.settings.checkTexts ? '' : '.open';
    const arrived = !entry.encrypted
      ? isFile
        ? t('receive.done.plain.file')
        : t(`receive.done.plain.text${shown}`)
      : isFile
        ? t('receive.done.encrypted.file')
        : t(`receive.done.encrypted.text${shown}`);
    // With nothing left to receive the camera has done its work: it is let go
    // here, and stays off until the user starts it again.
    const cameraOff = releaseCamera();
    setStatus(entry.encrypted ? 'ok' : 'warn', cameraOff ? `${arrived} ${t('receive.camera.released')}` : arrived);
    if (app.settings.sound) playTone('success');
    renderProgress();
  }

  /** Whether a text waits for its check code is a setting: the cards already on the page catch up with it. */
  function onSettingsClosed() {
    for (const card of cards.values()) card.refresh();
  }

  /** A card goes as soon as its item is deleted or cleared elsewhere: what it held has been zeroed by then. */
  function syncCards() {
    for (const [id, card] of cards) {
      if (app.staging.get(id)) {
        card.refresh();
        continue;
      }
      card.remove();
      cards.delete(id);
    }
  }

  function onNotice(code) {
    const key = NOTICE_KEYS[code];
    if (!key) return;
    const text = t(key);
    const now = Date.now();
    if (now - (noticeAt.get(code) ?? 0) < NOTICE_INTERVAL_MS) return;
    noticeAt.set(code, now);
    setStatus('warn', text);
  }

  // --- passphrase ------------------------------------------------------------

  /**
   * Called with the committed passphrase, on Enter or when the field loses
   * focus. The page works with the canonical form; the receiver also gets the
   * text as it was typed, for frames that an older sender derived from that.
   * @param {string} value the canonical form; empty when nothing is left of the input
   * @param {string} raw the text as it was typed
   */
  function applyPassphrase(value, raw) {
    app.receivePassphrase = value || null;
    // Symbols on their own are no passphrase, whatever an older sender made of them.
    receiver.setPassphrase(value ? raw : null);
    passphrase.clearError();
    rejecting = false;
    if (value) {
      hadPassphrase = true;
      passphrase.setNote(t('receive.pass.confirmed'));
    }
  }

  passphrase.onChange(() => passphrase.clearError());

  /**
   * The first version of the page derived its key from the passphrase exactly
   * as it was typed, so for its transfers case and symbols do matter.
   * @param {{ transferId: string }} payload
   */
  function onPassphraseRejected({ transferId }) {
    rejecting = true;
    const legacy = receiver.snapshot().some((transfer) => transfer.id === transferId && transfer.kdfId === KDF_IDS.ARGON2ID_V1);
    passphrase.showError(legacy ? t('receive.pass.wrong.legacy') : t('receive.pass.wrong'));
    setStatus(
      'danger',
      legacy
        ? t('receive.pass.wrong.legacy.status')
        : t('receive.pass.wrong.status'),
    );
    if (app.settings.sound) playTone('error');
  }

  /** The frames that did not open were forged, not under another passphrase: the transfer is going on after all. */
  function onPassphraseAccepted() {
    if (!rejecting) return;
    rejecting = false;
    passphrase.clearError();
    if (app.receivePassphrase) passphrase.setNote(t('receive.pass.confirmed'));
    setStatus('ok', t('receive.pass.recovered'));
  }

  // --- receiver events -------------------------------------------------------

  cleanups.push(
    receiver.on('passphrase-required', () => {
      passphrase.setNote(hadPassphrase ? t('receive.pass.required.new') : t('receive.pass.required.first'));
      if (document.activeElement !== passphrase.input) passphrase.focus();
    }),
  );

  cleanups.push(receiver.on('passphrase-rejected', onPassphraseRejected));

  cleanups.push(receiver.on('passphrase-accepted', onPassphraseAccepted));

  cleanups.push(receiver.on('progress', renderProgress));

  cleanups.push(receiver.on('forget', renderProgress));

  cleanups.push(receiver.on('complete', ({ item }) => onItem(item)));

  cleanups.push(
    receiver.on('error', ({ code }) => {
      if (app.settings.sound) playTone('error');
      setStatus('danger', ERROR_KEYS[code] ? t(ERROR_KEYS[code]) : t('receive.error.generic'));
      renderProgress();
    }),
  );

  cleanups.push(receiver.on('notice', ({ code }) => onNotice(code)));

  const offStaging = app.staging.subscribe(syncCards);

  // --- scanning ---------------------------------------------------------------

  function renderEngine(scanning) {
    if (!scanning) {
      setText(engineLabel, '');
      return;
    }
    void app.decoder.ready().then((engine) => {
      if (disposed) return;
      setText(engineLabel, t('receive.engine', { engine: engine === 'native' ? t('receive.engine.native') : t('receive.engine.bundled') }));
    });
  }

  function renderButtons() {
    setHidden(startButton, scanner !== null);
    setHidden(stopButton, scanner === null);
  }

  function onText(text) {
    // Fire and forget: the next camera frame must not wait for decryption.
    receiver.ingestText(text).catch(() => {});
  }

  async function startScanning() {
    if (scanner || disposed) return;
    startButton.disabled = true;
    clear(startButton);
    startButton.append(icon('scan', 18), t('receive.openingCamera'));
    setStatus(null);
    try {
      const started = await CameraScanner.start({ video, onText, onEnd: onCameraEnd });
      // The view was left while the camera was still starting: it must not stay on.
      if (disposed) {
        started.stop();
        return;
      }
      scanner = started;
    } catch (error) {
      if (disposed) return;
      if (app.settings.sound) playTone('error');
      setStatus('danger', error instanceof CameraError ? t(`camera.${error.code}`) : t('receive.camera.failed'));
    }
    setHidden(scanBox, scanner === null);
    clear(startButton);
    startButton.append(icon('scan', 18), t('receive.startScan'));
    startButton.disabled = false;
    renderButtons();
    renderEngine(scanner !== null);
    if (scanner) app.setBusy(true);
  }

  function stopScanning() {
    if (!scanner) return;
    scanner.stop();
    scanner = null;
    setHidden(scanBox, true);
    renderButtons();
    renderEngine(false);
    app.setBusy(false);
  }

  /**
   * Lets the camera go once nothing is left to receive, and says whether it
   * was on. While another transfer is still on its way the codes keep being
   * read: it is let go when the last of them has arrived.
   */
  function releaseCamera() {
    if (!scanner || receiver.pending().length > 0) return false;
    stopScanning();
    return true;
  }

  function onCameraEnd() {
    scanner = null;
    setHidden(scanBox, true);
    renderButtons();
    renderEngine(false);
    app.setBusy(false);
    setStatus('warn', t('receive.camera.disconnected'));
  }

  /** What became of the pictures of one choice, when not all of them could be read. */
  function reportImages(result) {
    const parts = [];
    if (result.ignored > 0) parts.push(t('receive.images.ignored', { n: result.ignored }));
    for (const [reason, count] of Object.entries(result.skipped)) {
      if (SKIPPED_KEYS[reason]) parts.push(t(SKIPPED_KEYS[reason], { n: count }));
    }
    if (parts.length > 0) setStatus('warn', parts.join(' '));
    else if (result.texts.length === 0) setStatus('warn', t('receive.noImages'));
  }

  // The buttons above carry their click handlers; only the hidden file input needs one.
  imageInput.addEventListener('change', async () => {
    const files = [...(imageInput.files ?? [])];
    imageInput.value = '';
    if (files.length === 0 || imageJob || disposed) return;
    const job = { cancelled: false };
    imageJob = job;
    imageButton.disabled = true;
    setStatus(null);
    try {
      const result = await decodeImageFiles(files, { signal: job });
      // Each image is offered a few times, as the camera would, so a wrong
      // passphrase on a single frame still reaches the rejection threshold.
      for (let attempt = 0; attempt < IMAGE_ATTEMPTS && !job.cancelled; attempt += 1) {
        for (const text of result.texts) {
          // The page was left: nothing more is fed, to a receiver that is being emptied.
          if (job.cancelled || disposed) return;
          await receiver.ingestText(text);
        }
      }
      if (!disposed) reportImages(result);
    } finally {
      if (imageJob === job) imageJob = null;
      imageButton.disabled = false;
    }
  });

  if (!camera) {
    setHidden(startButton, true);
    setStatus('warn', t('receive.noCamera'));
  }
  const offMask = app.addMask(() => passphrase.mask());
  renderProgress();

  return {
    element,
    onSettingsClosed,
    unmount() {
      disposed = true;
      // A read in progress finishes its current picture and stops there.
      if (imageJob) imageJob.cancelled = true;
      stopScanning();
      offMask();
      offStaging();
      for (const off of cleanups.splice(0)) off();
      for (const card of cards.values()) card.release();
      cards.clear();
      passphrase.clear();
      app.receivePassphrase = null;
      // Leaving this page ends every transfer that has not arrived: its keys
      // and its decrypted chunks go with it, and so does the passphrase. What
      // arrived is in the staging area and stays. After a wipe the page says
      // so itself, and there is nothing to add.
      const pending = receiver.pending().length;
      receiver.lock();
      if (pending > 0 && app.view !== null) app.toast(t('receive.left.pending', { n: pending }), 'warn');
    },
  };
}
