/**
 * Live camera scanning.
 *
 *   const scanner = await CameraScanner.start({ video, onText });
 *   ...
 *   scanner.stop();
 *
 * Frames are read one at a time: each decode finishes before the next starts,
 * so a slow machine degrades the frame rate instead of piling up work.
 */

import { createDecoder } from './decode.js';

const MESSAGES = {
  unsupported: '当前浏览器或访问方式不支持调用摄像头。',
  insecure: '页面需要通过 localhost 或 HTTPS 访问，浏览器才允许使用摄像头。',
  'not-found': '未检测到摄像头设备。',
  'not-allowed': '摄像头权限被拒绝，请在浏览器地址栏的权限设置中允许访问。',
  'not-readable': '摄像头无法读取，可能被其他程序占用。',
  'over-constrained': '没有符合要求的摄像头。',
  unknown: '无法打开摄像头。',
};

export class CameraError extends Error {
  constructor(code) {
    super(MESSAGES[code] ?? MESSAGES.unknown);
    this.name = 'CameraError';
    this.code = code;
  }
}

function classify(error) {
  if (!window.isSecureContext) return new CameraError('insecure');
  switch (error && error.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return new CameraError('not-allowed');
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return new CameraError('not-found');
    case 'NotReadableError':
    case 'TrackStartError':
      return new CameraError('not-readable');
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return new CameraError('over-constrained');
    default:
      return new CameraError('unknown');
  }
}

export class CameraScanner {
  static async start(options) {
    const scanner = new CameraScanner(options);
    await scanner._start();
    return scanner;
  }

  constructor({ video, onText, onEnd, maxWidth = 960, intervalMs = 80 }) {
    this._video = video;
    this._onText = onText;
    this._onEnd = onEnd ?? (() => {});
    this._maxWidth = maxWidth;
    this._intervalMs = intervalMs;
    this._decoder = createDecoder();
    this._stream = null;
    this._timer = null;
    this._stopped = false;
  }

  /** 'native' or 'jsqr', once known. */
  get engine() {
    return this._decoder.engine;
  }

  async _start() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new CameraError(window.isSecureContext ? 'unsupported' : 'insecure');
    }
    const preferred = {
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
    };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(preferred);
    } catch (error) {
      const failure = classify(error);
      if (failure.code !== 'over-constrained') throw failure;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } catch (fallbackError) {
        throw classify(fallbackError);
      }
    }
    if (this._stopped) {
      // stop() was called while the permission prompt was open.
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    this._stream = stream;
    const video = this._video;
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    try {
      await video.play();
    } catch {
      // Autoplay of a muted camera stream can only fail if the page is hidden; frames resume later.
    }
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => this._end(), { once: true });
    }
    this._schedule();
  }

  _schedule() {
    this._timer = setTimeout(() => this._tick(), this._intervalMs);
  }

  async _tick() {
    if (this._stopped) return;
    // readyState 2 = enough data to paint the current frame
    if (this._video.readyState >= 2 && this._video.videoWidth > 0) {
      try {
        const texts = await this._decoder.scan(this._video, { maxWidth: this._maxWidth });
        if (!this._stopped) for (const text of texts) this._onText(text);
      } catch {
        // A single failed read is normal (camera starting, frame switching). Try again on the next tick.
      }
    }
    if (!this._stopped) this._schedule();
  }

  _end() {
    if (this._stopped) return;
    this.stop();
    this._onEnd();
  }

  stop() {
    this._stopped = true;
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
    if (this._stream) for (const track of this._stream.getTracks()) track.stop();
    this._stream = null;
    this._video.srcObject = null;
  }
}
