/**
 * Decoding QR text from a video element, an image or a canvas.
 *
 * Two engines: the browser's native BarcodeDetector when it exists (fast,
 * usually more robust), and the vendored pure-JavaScript jsQR otherwise.
 * Firefox on the Linux desktop has no BarcodeDetector, which is exactly the
 * situation on many controlled machines, so the fallback is not optional.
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

  async function withJsQR(source, maxWidth) {
    const width = source.videoWidth || source.naturalWidth || source.width;
    const height = source.videoHeight || source.naturalHeight || source.height;
    if (!width || !height) return [];
    const ratio = Math.min(1, maxWidth / width, (maxWidth * 1.5) / height);
    const targetWidth = Math.max(1, Math.round(width * ratio));
    const targetHeight = Math.max(1, Math.round(height * ratio));
    const canvas = getWorkCanvas();
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(source, 0, 0, targetWidth, targetHeight);
    const { data } = context.getImageData(0, 0, targetWidth, targetHeight);
    const result = decodeTable()(data, targetWidth, targetHeight, { inversionAttempts: 'dontInvert' });
    return result && typeof result.data === 'string' && result.data ? [result.data] : [];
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
    async scan(source, { maxWidth = 960 } = {}) {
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
        return await withJsQR(source, maxWidth);
      } catch {
        return [];
      }
    },
  };
}
