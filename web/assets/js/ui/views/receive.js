/**
 * Receive: scan QR codes with the camera (or from images), open the frames with
 * the passphrase when they are encrypted, and hand the result to the staging
 * area after the user has compared the checksum with the sending screen.
 *
 * A transfer without a passphrase needs none here: its frames are read as they
 * are. What arrives that way is marked as unencrypted, on this page and on the
 * item, because nothing shows where it came from.
 */

import { KDF_IDS } from '../../protocol/frame.js';
import { KIND } from '../../protocol/message.js';
import { TRANSFER_STATE } from '../../protocol/receiver.js';
import { CameraError, CameraScanner } from '../../qr/camera.js';
import { decodeImageFiles } from '../../qr/images.js';
import { wipe } from '../../util/bytes.js';
import { button, clear, h, icon, setHidden, setText } from '../dom.js';
import { createItemCard } from '../item-card.js';
import { createPassphraseField } from '../passphrase-field.js';
import { playTone } from '../sound.js';

const NOTICE_TEXT = {
  'unsupported-version': '扫到的二维码来自更新版本的隔网传码，请升级本机的程序。',
  'unsupported-kdf': '扫到的二维码来自更新版本的隔网传码，或用了本机不支持的保护方式。请升级本机的程序。',
  busy: '同时在接收的传输太多，已忽略新的二维码。',
  'derivation-throttled': '识别到过多不同的二维码，已暂停新的解密尝试，请稍候再试。',
  'malformed-frame': '扫到一个不成形的未加密二维码，已忽略。它不影响正在接收的传输。',
};

const ERROR_TEXT = {
  'key-derivation-failed': '解密准备失败，请重新扫描。',
  malformed: '收到的数据格式不正确，已丢弃这次传输。',
  inconsistent: '二维码帧与所属的传输不一致，已丢弃这次传输。',
  'too-large': '内容超过接收上限（64 MB），已放弃。',
  'size-mismatch': '校验失败：内容长度与清单不符，已丢弃。请重新传输。',
  'hash-mismatch': '校验失败：内容与清单不一致，已丢弃。请重新传输。',
};

  const NOTICE_INTERVAL_MS = 8000;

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

  // --- controls ------------------------------------------------------------

  const passphrase = createPassphraseField({
    hint: camera
      ? '未加密的二维码无需口令，直接扫描即可。加密的二维码需要输入发送端的口令：不区分大小写，空格和符号可以省略。可以先开始扫描，识别到后再输入，按回车确认。'
      : '当前访问方式无法调用摄像头，可用「识别二维码图片」。未加密的二维码无需口令；加密的二维码不区分大小写，输入后按回车确认。',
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
    h('div', { class: 'scan__hint' }, '将二维码对准画面中央的方框'),
  );

  const startButton = button('开始扫描', { variant: 'primary', size: 'lg', iconName: 'scan', onClick: () => void startScanning() });
  const stopButton = button('停止扫描', { iconName: 'stop', onClick: () => stopScanning(), hidden: true });
  const imageInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  const imageButton = button('识别二维码图片', { iconName: 'image', onClick: () => imageInput.click() });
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
      button('返回', { variant: 'ghost', class: 'btn--back', iconName: 'arrow-left', onClick: () => app.navigate('home') }),
      h('h1', { text: '接收' }),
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

  function updateDirty() {
    const pending = receiver.snapshot().some((t) => t.state !== TRANSFER_STATE.COMPLETE && t.state !== TRANSFER_STATE.FAILED);
    app.setViewDirty(pending);
  }

  function showProgress(transfer) {
    updateDirty();
    const finished = transfer.state === TRANSFER_STATE.COMPLETE || transfer.state === TRANSFER_STATE.FAILED;
    if (finished) {
      if (!receiver.snapshot().some((t) => t.id !== transfer.id && t.state !== TRANSFER_STATE.COMPLETE && t.state !== TRANSFER_STATE.FAILED)) {
        setHidden(progressBox, true);
      }
      return;
    }
    setHidden(progressBox, false);
    // Until the first frame arrives nothing says whether this is a text or a file.
    const label = !transfer.hasManifest ? '新的传输' : transfer.kind === KIND.FILE ? transfer.name || '文件' : '文本';
    let title = label;
    // A transfer that is not encrypted waits for no passphrase, whatever state it is in.
    if (transfer.kdfId !== KDF_IDS.NONE) {
      if (transfer.state === TRANSFER_STATE.DERIVING) title = `${label} · 正在派生密钥`;
      else if (transfer.state === TRANSFER_STATE.AWAITING) title = `${label} · 等待输入口令`;
      else if (transfer.state === TRANSFER_STATE.REJECTED) title = `${label} · 口令不正确`;
    }
    setText(progressTitle, title);
    setText(
      progressCount,
      transfer.hasManifest ? `${transfer.receivedDataFrames} / ${transfer.totalDataFrames} 段` : `已收到 ${transfer.receivedDataFrames} 段 · 等待首帧`,
    );
    progressBar.style.width = `${Math.round(transfer.progress * 100)}%`;
  }

  function onItem(item) {
    let entry;
    try {
      entry = app.staging.add({ kind: item.kind, name: item.name, bytes: item.bytes, sha256: item.sha256, verified: false, encrypted: item.encrypted });
    } catch {
      wipe(item.bytes);
      setStatus('danger', '暂留区已满，请先打开暂留区清理，再重新接收。');
      return;
    }
    const card = createItemCard(app, entry.id);
    cards.set(entry.id, card);
    results.prepend(card.element);
    setHidden(progressBox, true);
    // What arrived without a passphrase could have been put there by anyone who
    // could show a code to the camera. The checksum is the only thing that ties
    // it to the sending screen, so it is asked for here.
    setStatus(
      entry.encrypted ? 'ok' : 'warn',
      !entry.encrypted
        ? entry.kind === KIND.FILE
          ? '接收完成，但这次传输没有加密：拍到二维码的人都能读到它。请对照发送端核对校验码，通过后再下载。'
          : '接收完成，但这次传输没有加密：内容可能是任何人出示的。请对照发送端核对校验码，再复制或转发。'
        : entry.kind === KIND.FILE
          ? '接收完成。请对照发送端核对校验码，通过后即可下载。'
          : '接收完成。可以复制，或转发给下一台设备。',
    );
    if (app.settings.sound) playTone('success');
    updateDirty();
  }

  function onNotice(code) {
    const text = NOTICE_TEXT[code];
    if (!text) return;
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
    if (value) {
      hadPassphrase = true;
      passphrase.setNote('口令已确认，等待识别二维码。');
    }
  }

  passphrase.onChange(() => passphrase.clearError());

  /**
   * The first version of the page derived its key from the passphrase exactly
   * as it was typed, so for its transfers case and symbols do matter.
   * @param {{ transferId: string }} payload
   */
  function onPassphraseRejected({ transferId }) {
    const legacy = receiver.snapshot().some((t) => t.id === transferId && t.kdfId === KDF_IDS.ARGON2ID_V1);
    passphrase.showError(legacy ? '口令不正确。这次传输来自旧版本，请照发送端屏幕原样输入，然后按回车。' : '口令不正确。请对照发送端重新输入，然后按回车。');
    setStatus(
      'danger',
      legacy
        ? '口令不正确，未能解密。旧版本的传输区分大小写和符号，请与发送端的口令逐字一致。'
        : '口令不正确，未能解密。请对照发送端重新输入；不区分大小写，空格和符号可以省略。',
    );
    if (app.settings.sound) playTone('error');
  }

  // --- receiver events -------------------------------------------------------

  cleanups.push(
    receiver.on('passphrase-required', () => {
      passphrase.setNote(hadPassphrase ? '识别到新的加密传输，请输入它的口令。' : '已识别到加密二维码，请输入口令并按回车。');
      if (document.activeElement !== passphrase.input) passphrase.focus();
    }),
  );

  cleanups.push(receiver.on('passphrase-rejected', onPassphraseRejected));

  cleanups.push(receiver.on('progress', ({ transfer }) => showProgress(transfer)));

  cleanups.push(receiver.on('complete', ({ item }) => onItem(item)));

  cleanups.push(
    receiver.on('error', ({ code }) => {
      if (app.settings.sound) playTone('error');
      setStatus('danger', ERROR_TEXT[code] ?? '接收失败，已丢弃这次传输。请重新传输。');
      setHidden(progressBox, true);
      updateDirty();
    }),
  );

  cleanups.push(receiver.on('notice', ({ code }) => onNotice(code)));

  // --- scanning ---------------------------------------------------------------

  function renderEngine(scanning) {
    if (!scanning) {
      setText(engineLabel, '');
      return;
    }
    void app.decoder.ready().then((engine) => {
      setText(engineLabel, `识别引擎：${engine === 'native' ? '系统原生' : '内置解码器'}`);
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
    startButton.append(icon('scan', 18), '正在打开摄像头…');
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
      setStatus('danger', error instanceof CameraError ? error.message : '无法打开摄像头。');
    }
    setHidden(scanBox, scanner === null);
    clear(startButton);
    startButton.append(icon('scan', 18), '开始扫描');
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

  function onCameraEnd() {
    scanner = null;
    setHidden(scanBox, true);
    renderButtons();
    renderEngine(false);
    app.setBusy(false);
    setStatus('warn', '摄像头已断开。如需继续，请重新开始扫描。');
  }

  // The buttons above carry their click handlers; only the hidden file input needs one.
  imageInput.addEventListener('change', async () => {
    const files = [...(imageInput.files ?? [])];
    imageInput.value = '';
    if (files.length === 0) return;
    imageButton.disabled = true;
    setStatus(null);
    try {
      const texts = await decodeImageFiles(files);
      // Each image is offered a few times, as the camera would, so a wrong
      // passphrase on a single frame still reaches the rejection threshold.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        for (const text of texts) await receiver.ingestText(text);
      }
      if (texts.length === 0) setStatus('warn', '图片里没有识别到二维码。请换一张更清晰的图片。');
    } finally {
      imageButton.disabled = false;
    }
  });

  if (!camera) {
    setHidden(startButton, true);
    setStatus('warn', '当前页面无法调用摄像头。请通过 localhost 或 HTTPS 打开，或改用「识别二维码图片」。');
  }
  const offMask = app.addMask(() => passphrase.mask());

  return {
    element,
    unmount() {
      disposed = true;
      stopScanning();
      // The passphrase is kept only while this view is open. Transfers that
      // were only partly received stay, and continue once it is entered again.
      app.receivePassphrase = null;
      receiver.setPassphrase(null);
      offMask();
      for (const off of cleanups.splice(0)) off();
      for (const card of cards.values()) card.release();
      cards.clear();
      passphrase.clear();
    },
  };
}
