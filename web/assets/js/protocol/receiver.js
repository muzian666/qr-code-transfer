/**
 * ReceiverSession: reassembles transfers from QR text, in any order.
 *
 *   const receiver = new ReceiverSession();
 *   receiver.on('complete', ({ item }) => { ... });     // item: { kind, name, bytes, size, sha256 }
 *   receiver.on('progress', (transfer) => { ... });      // snapshot, see snapshot()
 *   receiver.setPassphrase(textAsTyped);                 // may be called before or after scanning starts
 *   await receiver.ingestText(qrText);                    // for every QR code the camera reads
 *   receiver.dispose();
 *
 * The passphrase is taken as it was typed, in any case and with or without
 * symbols. Frames carry the KDF id they were made with, and the passphrase is
 * brought into the form that id was defined on: the current one, which
 * ignores case and symbols, or the first one, which used the typed text as it
 * was. So a receiver on this version still reads what the first version sent.
 *
 * Frames are authenticated and decrypted one by one; a frame the passphrase
 * does not open is dropped. Three such failures without a single success mark
 * the transfer as rejected and the passphrase must be re-entered. A transfer
 * is only delivered when its manifest and every data frame have arrived and
 * the SHA-256 of the assembled content matches the manifest.
 *
 * Nothing here touches storage; everything lives in this object and is
 * discarded by dispose().
 */

import { buildIv, deriveIvPrefix, open, sha256 } from './cipher.js';
import { parseFrameText, SUPPORTED_KDF_IDS } from './frame.js';
import { deriveKeyBytes, importAesKey, passwordBytes } from './kdf.js';
import { decodePlaintext, FRAME_TYPE, KIND, ProtocolError, sanitizeName } from './message.js';
import { bytesToHex, constantTimeEqual, wipe } from '../util/bytes.js';

/** @typedef {import('./frame.js').KdfId} KdfId */

export const MAX_PLAINTEXT_BYTES = 64 * 1024 * 1024;

export const LIMITS = Object.freeze({
  /** Transfers tracked at once; completed ones still absorb repeated frames. */
  maxTransfers: 6,
  /** Argon2id is expensive, so stray QR codes cannot trigger endless derivations. */
  maxDerivationsPerMinute: 8,
  /** Consecutive authentication failures, without a success, that mean "wrong passphrase". */
  rejectionThreshold: 3,
  /** Frames already accepted, to skip the same QR code read several times. */
  acceptedFrames: 64,
  /** Minimum interval between two prompts about the same transfer. */
  promptIntervalMs: 1500,
});

export const TRANSFER_STATE = Object.freeze({
  AWAITING: 'awaiting-passphrase',
  DERIVING: 'deriving',
  ACTIVE: 'active',
  REJECTED: 'bad-passphrase',
  ASSEMBLING: 'assembling',
  COMPLETE: 'complete',
  FAILED: 'failed',
});

/**
 * @param {Uint8Array} salt
 * @param {KdfId} kdfId
 * @param {number} now
 */
function newTransfer(salt, kdfId, now) {
  return {
    id: bytesToHex(salt),
    salt,
    /** The form of the passphrase this transfer's key was derived from. */
    kdfId,
    state: TRANSFER_STATE.AWAITING,
    key: null,
    ivPrefix: null,
    /** Passphrase generation the current key was derived with. */
    epoch: -1,
    count: 0,
    manifest: null,
    safeName: '',
    chunks: new Map(),
    receivedData: 0,
    bytesReceived: 0,
    failures: 0,
    successes: 0,
    error: null,
    startedAt: now,
    completedAt: null,
    lastPromptAt: 0,
  };
}

/** Plain description of a transfer for the interface. */
function snapshot(t) {
  const complete = t.state === TRANSFER_STATE.COMPLETE;
  const total = t.count > 0 ? t.count - 1 : null;
  return {
    id: t.id,
    state: t.state,
    /** The form of the passphrase the frames of this transfer are made with (KDF id). */
    kdfId: t.kdfId,
    kind: t.manifest ? t.manifest.kind : null,
    name: t.safeName,
    size: t.manifest ? t.manifest.size : null,
    totalDataFrames: total,
    receivedDataFrames: t.receivedData,
    hasManifest: t.manifest !== null,
    /** Fraction of data frames received; 1 once complete. */
    progress: complete ? 1 : total === null ? 0 : t.receivedData / total,
    error: t.error,
    startedAt: t.startedAt,
    completedAt: t.completedAt,
  };
}

export class ReceiverSession {
  constructor({ maxPlaintextBytes = MAX_PLAINTEXT_BYTES, now = Date.now, limits = {} } = {}) {
    this._maxBytes = maxPlaintextBytes;
    this._now = now;
    this._limits = Object.freeze({ ...LIMITS, ...limits });
    this._handlers = new Map();
    this._transfers = new Map();
    this._accepted = new Set();
    this._derivations = [];
    /** The passphrase as UTF-8 bytes, in the form each KDF id derives from. */
    this._passwords = new Map();
    this._epoch = 0;
    this._disposed = false;
  }

  /**
   * Events: 'complete' { item }, 'progress' { transfer }, 'error' { transferId, code },
   * 'passphrase-required' { transferId }, 'passphrase-rejected' { transferId },
   * 'notice' { code }.
   * Returns a function that removes the handler.
   */
  on(event, handler) {
    if (!this._handlers.has(event)) this._handlers.set(event, new Set());
    this._handlers.get(event).add(handler);
    return () => this._handlers.get(event)?.delete(handler);
  }

  _emit(event, payload) {
    for (const handler of this._handlers.get(event) ?? []) {
      try {
        handler(payload);
      } catch (error) {
        // A listener bug must not stop the receive pipeline.
        console.error(error);
      }
    }
  }

  /**
   * The passphrase as it was typed, or null to clear it. Safe to call at any time.
   * @param {string | null | undefined} passphrase
   */
  setPassphrase(passphrase) {
    if (this._disposed) return;
    this._wipePasswords();
    if (typeof passphrase === 'string') {
      for (const kdfId of SUPPORTED_KDF_IDS) {
        const password = passwordBytes(passphrase, kdfId);
        if (password) this._passwords.set(kdfId, password);
      }
    }
    this._epoch += 1;
  }

  _wipePasswords() {
    for (const password of this._passwords.values()) wipe(password);
    this._passwords.clear();
  }

  /** Snapshots of the tracked transfers, oldest first. */
  snapshot() {
    return [...this._transfers.values()].map(snapshot);
  }

  /** Feeds one decoded QR text into the session. */
  async ingestText(text) {
    if (this._disposed || typeof text !== 'string') return null;
    // Only frames that were accepted are skipped. A frame the passphrase did
    // not open must be retried, or a wrong passphrase would never be reported.
    if (this._accepted.has(text)) return null;

    const parsed = parseFrameText(text);
    if (!parsed.ok) {
      if (parsed.reason !== 'foreign') this._notice(parsed.reason);
      return null;
    }
    const { kdfId, salt, nonce, header, cipher } = parsed.frame;
    const id = bytesToHex(salt);
    let transfer = this._transfers.get(id);
    if (!transfer) {
      transfer = this._openTransfer(salt, id, kdfId);
      if (!transfer) {
        this._notice('busy');
        return null;
      }
    }
    if (
      transfer.state === TRANSFER_STATE.COMPLETE ||
      transfer.state === TRANSFER_STATE.FAILED ||
      transfer.state === TRANSFER_STATE.ASSEMBLING
    ) {
      return null;
    }

    // The passphrase takes the form of the frame's KDF id, so a frame made
    // with the other one needs the key derived all over again.
    if (transfer.key && transfer.kdfId !== kdfId) {
      transfer.key = null;
      transfer.ivPrefix = null;
    }

    if (!transfer.key) {
      if (transfer.state === TRANSFER_STATE.DERIVING) return null;
      if (!this._passwords.get(kdfId)) {
        this._prompt(transfer, 'passphrase-required');
        return null;
      }
      // Same wrong passphrase as before: wait until the user enters another one.
      if (transfer.state === TRANSFER_STATE.REJECTED && transfer.epoch === this._epoch) return null;
      if (!this._takeDerivationSlot()) {
        this._notice('derivation-throttled');
        return null;
      }
      transfer.kdfId = kdfId;
      transfer.state = TRANSFER_STATE.DERIVING;
      transfer.epoch = this._epoch;
      transfer.failures = 0;
      transfer.successes = 0;
      this._emit('progress', { transfer: snapshot(transfer) });
      try {
        const rawKey = await deriveKeyBytes(this._passwords.get(kdfId), transfer.salt);
        transfer.key = await importAesKey(rawKey, 'decrypt');
        transfer.ivPrefix = await deriveIvPrefix(transfer.salt);
      } catch {
        return this._fail(transfer, 'key-derivation-failed');
      }
      if (this._disposed) return null;
      transfer.state = TRANSFER_STATE.ACTIVE;
    }

    const plain = await open(transfer.key, buildIv(transfer.ivPrefix, nonce), header, cipher);
    if (this._disposed) return null;
    if (!plain) {
      transfer.failures += 1;
      if (transfer.successes === 0 && transfer.failures >= this._limits.rejectionThreshold) {
        transfer.state = TRANSFER_STATE.REJECTED;
        transfer.key = null;
        transfer.ivPrefix = null;
        this._prompt(transfer, 'passphrase-rejected');
        this._emit('progress', { transfer: snapshot(transfer) });
      }
      return null;
    }
    transfer.failures = 0;
    transfer.successes += 1;

    let decoded;
    try {
      decoded = decodePlaintext(plain);
    } catch (error) {
      if (!(error instanceof ProtocolError)) console.error(error);
      return this._fail(transfer, 'malformed');
    }

    if (transfer.count !== 0 && decoded.count !== transfer.count) return this._fail(transfer, 'inconsistent');
    transfer.count = decoded.count;

    if (decoded.type === FRAME_TYPE.MANIFEST) {
      if (transfer.manifest) return null; // already have it
      const manifest = decoded.manifest;
      if (manifest.size > this._maxBytes) return this._fail(transfer, 'too-large');
      let safeName = '';
      if (manifest.kind === KIND.FILE) {
        try {
          safeName = sanitizeName(manifest.nameBytes);
        } catch {
          return this._fail(transfer, 'malformed');
        }
      }
      transfer.manifest = { kind: manifest.kind, size: manifest.size, hash: manifest.hash };
      transfer.safeName = safeName;
      if (!this._storeChunk(transfer, 0, decoded.lead)) return null;
    } else if (!this._storeChunk(transfer, decoded.index, decoded.chunk)) {
      return null;
    }

    this._accept(text);
    this._emit('progress', { transfer: snapshot(transfer) });
    if (!transfer.manifest || transfer.receivedData < transfer.count - 1) return null;

    transfer.state = TRANSFER_STATE.ASSEMBLING;
    return this._assemble(transfer);
  }

  dispose() {
    this._disposed = true;
    for (const transfer of this._transfers.values()) this._dropChunks(transfer);
    this._transfers.clear();
    this._accepted.clear();
    this._handlers.clear();
    this._wipePasswords();
  }

  _accept(text) {
    this._accepted.add(text);
    if (this._accepted.size > this._limits.acceptedFrames) {
      this._accepted.delete(this._accepted.values().next().value);
    }
  }

  /**
   * @param {Uint8Array} salt
   * @param {string} id
   * @param {KdfId} kdfId
   */
  _openTransfer(salt, id, kdfId) {
    if (this._transfers.size >= this._limits.maxTransfers) {
      const finished = [...this._transfers.values()].filter(
        (t) => t.state === TRANSFER_STATE.COMPLETE || t.state === TRANSFER_STATE.FAILED,
      );
      const oldest = finished.sort((a, b) => a.startedAt - b.startedAt)[0];
      if (!oldest) return null;
      this._dropChunks(oldest);
      oldest.key = null;
      this._transfers.delete(oldest.id);
    }
    const transfer = newTransfer(salt, kdfId, this._now());
    this._transfers.set(id, transfer);
    return transfer;
  }

  _takeDerivationSlot() {
    const now = this._now();
    this._derivations = this._derivations.filter((at) => now - at < 60_000);
    if (this._derivations.length >= this._limits.maxDerivationsPerMinute) return false;
    this._derivations.push(now);
    return true;
  }

  _prompt(transfer, event) {
    const now = this._now();
    if (now - transfer.lastPromptAt < this._limits.promptIntervalMs) return;
    transfer.lastPromptAt = now;
    this._emit(event, { transferId: transfer.id });
  }

  _notice(code) {
    this._emit('notice', { code });
  }

  _storeChunk(transfer, index, chunk) {
    if (transfer.chunks.has(index)) return false;
    if (transfer.bytesReceived + chunk.length > this._maxBytes) {
      this._fail(transfer, 'too-large');
      return false;
    }
    transfer.chunks.set(index, chunk);
    transfer.bytesReceived += chunk.length;
    if (index > 0) transfer.receivedData += 1;
    return true;
  }

  _dropChunks(transfer) {
    for (const chunk of transfer.chunks.values()) wipe(chunk);
    transfer.chunks.clear();
  }

  _fail(transfer, code) {
    this._dropChunks(transfer);
    transfer.state = TRANSFER_STATE.FAILED;
    transfer.key = null;
    transfer.ivPrefix = null;
    transfer.error = code;
    this._emit('error', { transferId: transfer.id, code });
    this._emit('progress', { transfer: snapshot(transfer) });
    return null;
  }

  async _assemble(transfer) {
    const { size, hash } = transfer.manifest;
    const out = new Uint8Array(size);
    let offset = 0;
    for (let i = 0; i < transfer.count; i += 1) {
      const chunk = transfer.chunks.get(i);
      out.set(chunk, offset);
      offset += chunk.length;
    }
    this._dropChunks(transfer);
    if (offset !== size) {
      wipe(out);
      return this._fail(transfer, 'size-mismatch');
    }
    const digest = await sha256(out);
    if (this._disposed) {
      wipe(out);
      return null;
    }
    if (!constantTimeEqual(digest, hash)) {
      wipe(out);
      return this._fail(transfer, 'hash-mismatch');
    }
    const item = {
      kind: transfer.manifest.kind,
      name: transfer.safeName,
      bytes: out,
      size,
      sha256: bytesToHex(digest),
      receivedAt: this._now(),
    };
    transfer.state = TRANSFER_STATE.COMPLETE;
    transfer.completedAt = item.receivedAt;
    transfer.key = null;
    transfer.ivPrefix = null;
    this._emit('progress', { transfer: snapshot(transfer) });
    this._emit('complete', { item });
    return item;
  }
}
