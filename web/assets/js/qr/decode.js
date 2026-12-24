/**
 * Decoding QR text from a video element, an image or a canvas.
 *
 * Two engines: the browser's native BarcodeDetector when it exists (fast,
 * usually more robust), and the vendored pure-JavaScript jsQR otherwise.
 * Firefox on the Linux desktop has no BarcodeDetector, which is exactly the
 * situation on many controlled machines, so the fallback is not optional.
 *
 * jsQR runs on the page's own thread and cannot be interrupted, so the time
 * it may take is bounded by what it is given. Its worst case is not a big
 * picture but a patterned one: fine stripes or a checkerboard, which it
 * mistakes for thousands of finder candidates. A picture is therefore read
 * first at a modest width, and read wider only when that first read was
 * quick and found nothing: a picture that took long to say nothing is not
 * read again at four times the pixels.
 *
 * Only QR codes are ever interpreted, and only as text. What the text means
 * is decided later, by the protocol layer.
 */

const decodeTable = (() => {
  let table = null;
  return () => {
    if (table) return table;
    table = globalThis.jsQR;
    if (typeof table !== 'function') throw new Error('jsQR is not loaded');
    return table;
  };
})();

let nativePromise = null;

/** Resolves to a BarcodeDetector for QR codes, or null when unavailable. */
export function nativeDetector() {
  if (!nativePromise) {
    nativePromise = (async () => {
      const BarcodeDetector = globalThis.BarcodeDetector;
      if (typeof BarcodeDetector !== 'function') return null;
      try {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        if (typeof BarcodeDetector.getSupportedFormats === 'function') {
          const formats = await BarcodeDetector.getSupportedFormats();
          if (!formats.includes('qr_code')) return null;
        }
        return detector;
      } catch {
        return null;
      }
    })();
  }
  return nativePromise;
}

/** The width every picture is read at first, and the width the camera is read at. */
export const FIRST_PASS_WIDTH = 960;
/** A read of the built-in decoder that took this long says the picture is one it chokes on. */
export const SLOW_DECODE_MS = 500;

/** Creates a work canvas on demand and keeps it for reuse. */
function createWorkCanvas() {
  let canvas = null;
  return () => {
    if (!canvas) canvas = document.createElement('canvas');
    return canvas;
  };
}

export function createDecoder() {
  const detector = nativeDetector();
  const getWorkCanvas = createWorkCanvas();
  let engine = null;

  /** Reads the source once at a width of at most `maxWidth`. Returns what was found and how long it took. */
  function withJsQROnce(source, maxWidth) {
    const width = source.videoWidth || source.naturalWidth || source.width;
    const height = source.videoHeight || source.naturalHeight || source.height;
    if (!width || !height) return { texts: [], ms: 0 };
    const ratio = Math.min(1, maxWidth / width, (maxWidth * 1.5) / height);
    const targetWidth = Math.max(1, Math.round(width * ratio));
    const targetHeight = Math.max(1, Math.round(height * ratio));
    const canvas = getWorkCanvas();
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(source, 0, 0, targetWidth, targetHeight);
    const { data } = context.getImageData(0, 0, targetWidth, targetHeight);
    const started = performance.now();
    const result = decodeTable()(data, targetWidth, targetHeight, { inversionAttempts: 'dontInvert' });
    const texts = result && typeof result.data === 'string' && result.data ? [result.data] : [];
    return { texts, ms: performance.now() - started };
  }

  function withJsQR(source, maxWidth) {
    const first = withJsQROnce(source, Math.min(maxWidth, FIRST_PASS_WIDTH));
    if (first.texts.length > 0 || maxWidth <= FIRST_PASS_WIDTH) return first.texts;
    if (first.ms > SLOW_DECODE_MS) return [];
    return withJsQROnce(source, maxWidth).texts;
  }

  return {
    /** 'native' once the native detector is confirmed, else 'jsqr'. */
    get engine() {
      return engine;
    },

    /** Resolves once the engine is known. */
    async ready() {
      if (!engine) engine = (await detector) ? 'native' : 'jsqr';
      return engine;
    },

    /** Returns every QR text found in the source. */
    async scan(source, { maxWidth = FIRST_PASS_WIDTH } = {}) {
      const native = await detector;
      if (native) {
        try {
          const codes = await native.detect(source);
          return codes
            .map((code) => code.rawValue)
            .filter((text) => typeof text === 'string' && text.length > 0);
        } catch {
          return [];
        }
      }
      try {
        return withJsQR(source, maxWidth);
      } catch {
        return [];
      }
    },
  };
}
