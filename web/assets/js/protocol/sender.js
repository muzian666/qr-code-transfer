/**
 * SenderSession: turns text or a file into the encrypted frames of a transfer.
 *
 * Usage:
 *   const session = await SenderSession.create({ kind, name, bytes, passphrase, version, ecc });
 *   for (let i = 0; i < session.count; i += 1) showQr(await session.frameText(i));
 *   session.dispose();
 *
 * The passphrase may be typed in any form: case and symbols are ignored, here
 * as on the receiving side. It is used once to derive the key and then
 * dropped; the session keeps only a non-extractable CryptoKey and a 4-byte
 * nonce mask derived from it.
 *
 * A weak passphrase is refused unless `allowWeakPassphrase` is set, which the
 * interface does only after the operator has confirmed that they know the risk.
 */

import { deriveIvPrefix, deriveNonceMask, buildIv, seal, sha256 } from './cipher.js';
import { buildFrame, buildHeader, encodeFrameText, nonceForIndex, SALT_LEN } from './frame.js';
import { deriveKeyBytes, importAesKey, passwordBytes } from './kdf.js';
import { encodeData, encodeManifest, encodeName, KIND, manifestPlaintextLength } from './message.js';
import { estimateStrength } from './passphrase.js';
import { frameCapacity, planTransfer, MIN_CHUNK_BYTES } from '../qr/capacity.js';
import { bytesToHex, randomBytes, wipe } from '../util/bytes.js';

const CACHE_ENTRIES = 8;

/** The passphrase is one of the common ones, or too short to stand up to guessing. */
export class WeakPassphraseError extends Error {
  constructor() {
    super('passphrase is too weak');
    this.name = 'WeakPassphraseError';
  }
}

export class SenderSession {
  static async create({ kind, name, bytes, passphrase, version, ecc, allowWeakPassphrase = false }) {
    if (kind !== KIND.TEXT && kind !== KIND.FILE) throw new TypeError('bad content kind');
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new TypeError('content is empty');
    if (typeof passphrase !== 'string') throw new TypeError('passphrase is required');
    // One function turns the typed passphrase into what the KDF derives from, here and on the receiving side.
    const password = passwordBytes(passphrase);
    if (!password) throw new TypeError('passphrase is required');
    // The interface warns about a weak passphrase and asks for confirmation.
    // Here that decision is enforced, so that no caller can forget to make it.
    if (!allowWeakPassphrase && !estimateStrength(passphrase).acceptable) throw new WeakPassphraseError();
    const capacity = frameCapacity(version, ecc);
    const nameBytes =
      kind === KIND.FILE
        ? encodeName(name ?? '', capacity.plaintextBytes - manifestPlaintextLength(0, 0) - MIN_CHUNK_BYTES)
        : new Uint8Array(0);
    const plan = planTransfer(bytes.length, capacity, nameBytes.length);

    const salt = randomBytes(SALT_LEN);
    let rawKey;
    try {
      rawKey = await deriveKeyBytes(password, salt);
    } finally {
      wipe(password);
    }
    const key = await importAesKey(rawKey, 'encrypt');
    const ivPrefix = await deriveIvPrefix(salt);
    const nonceMask = await deriveNonceMask(key, ivPrefix);
    const hash = await sha256(bytes);
    return new SenderSession({ kind, nameBytes, bytes, plan, capacity, salt, key, ivPrefix, nonceMask, hash, hashHex: bytesToHex(hash) });
  }

  constructor(fields) {
    this.kind = fields.kind;
    this.nameBytes = fields.nameBytes;
    this.hashHex = fields.hashHex;
    this._bytes = fields.bytes;
    this._plan = fields.plan;
    this._capacity = fields.capacity;
    this._salt = fields.salt;
    this._key = fields.key;
    this._ivPrefix = fields.ivPrefix;
    this._nonceMask = fields.nonceMask;
    this._hash = fields.hash;
    this._cache = new Map();
    this._disposed = false;
  }

  /** Total number of frames (QR codes) in the transfer. */
  get count() {
    return this._plan.count;
  }

  get chunkSize() {
    return this._plan.chunkSize;
  }

  /** Content size in bytes. */
  get size() {
    return this._bytes.length;
  }

  get capacity() {
    return this._capacity;
  }

  /** The wire bytes of one frame. Do not mutate the result. */
  async frameBytes(index) {
    if (this._disposed) throw new Error('session disposed');
    if (!Number.isInteger(index) || index < 0 || index >= this._plan.count) throw new RangeError('frame index out of range');
    const cached = this._cache.get(index);
    if (cached) return cached;

    const { count, chunkSize } = this._plan;
    const bytes = this._bytes;
    // Every frame is padded up to the QR capacity before it is encrypted, so
    // that no frame is shorter than another and none betrays its content. The
    // padding is fixed and has to stay fixed: a cache miss encrypts the frame
    // again under the same nonce, which is sound only for the very same plaintext.
    const plaintextLength = this._capacity.plaintextBytes;
    const plain =
      index === 0
        ? encodeManifest({
            count,
            kind: this.kind,
            nameBytes: this.nameBytes,
            size: bytes.length,
            hash: this._hash,
            lead: bytes.subarray(0, chunkSize),
            plaintextLength,
          })
        : encodeData({
            index,
            count,
            chunk: bytes.subarray(index * chunkSize, Math.min(bytes.length, (index + 1) * chunkSize)),
            plaintextLength,
          });

    const nonce = nonceForIndex(index, this._nonceMask);
    const header = buildHeader(this._salt, nonce);
    const cipher = await seal(this._key, buildIv(this._ivPrefix, nonce), header, plain);
    wipe(plain);
    const frame = buildFrame(header, cipher, this._capacity.frameBytes);

    this._cache.set(index, frame);
    if (this._cache.size > CACHE_ENTRIES) {
      const oldest = this._cache.keys().next().value;
      this._cache.delete(oldest);
    }
    return frame;
  }

  /** The frame as the text to put in a QR code. */
  async frameText(index) {
    return encodeFrameText(await this.frameBytes(index));
  }

  dispose() {
    this._cache.clear();
    this._disposed = true;
    this._key = null;
    this._bytes = null;
    this._hash = null;
    this._salt = null;
    this._ivPrefix = null;
    wipe(this._nonceMask);
    this._nonceMask = null;
    this.nameBytes = null;
  }
}
