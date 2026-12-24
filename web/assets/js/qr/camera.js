/**
 * Live camera scanning.
 *
 *   const scanner = await CameraScanner.start({ video, onText });
 *   ...
 *   scanner.stop();
 *
 * Frames are read one at a time: each decode finishes before the next starts,
 * so a slow machine degrades the frame rate instead of piling up work. A
 * frame that takes long to read, because the camera is looking at a pattern
 * the built-in decoder chokes on, is followed by a pause as long as itself,
 * so that the page keeps its share of the time and can still be stopped.
 */

import { createDecoder, SLOW_DECODE_MS } from './decode.js';

/** The longest pause that follows a slow frame. */
const MAX_PAUSE_MS = 1500;

/**
 * A camera that cannot be used. The `code` names the reason; the interface
 * translates it into words (see the `camera.*` keys of ui/i18n.js).
 */
export class CameraError extends Error {
  constructor(code) {
    super(code);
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

  _schedule(delay = this._intervalMs) {
    this._timer = setTimeout(() => this._tick(), delay);
  }

  async _tick() {
    if (this._stopped) return;
    let spent = 0;
    // readyState 2 = enough data to paint the current frame
    if (this._video.readyState >= 2 && this._video.videoWidth > 0) {
      const started = performance.now();
      try {
        const texts = await this._decoder.scan(this._video, { maxWidth: this._maxWidth });
        if (!this._stopped) for (const text of texts) this._onText(text);
      } catch {
        // A single failed read is normal (camera starting, frame switching). Try again on the next tick.
      }
      spent = performance.now() - started;
    }
    // A frame that took long to read is followed by a pause of the same length, so that the page stays usable meanwhile.
    if (!this._stopped) this._schedule(spent > SLOW_DECODE_MS ? Math.min(spent, MAX_PAUSE_MS) : this._intervalMs);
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
