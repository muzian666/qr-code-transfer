/**
 * SenderSession: turns text or a file into the frames of a transfer, encrypted
 * with a passphrase or left in the clear.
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
 *
 * No passphrase at all is an unencrypted transfer: the frames carry the
 * plaintext, and anyone who photographs the code can read it. It is refused
 * unless `allowUnencrypted` is set, so that no caller can send in the clear
 * without having decided to.
 *
 * The session also holds the check code the sending screen shows (see
 * checkcode.js): it is made from the name, the type, the length and the hash
 * of the content, none of which depends on the passphrase, so it is the same
 * whether the transfer is encrypted or not.
 */

import { checkCodeHex } from './checkcode.js';
import { deriveIvPrefix, deriveNonceMask, buildIv, seal, sha256 } from './cipher.js';
import { buildFrame, buildHeader, encodeFrameText, nonceForIndex, plainNonceForIndex, PROTOCOL_VERSION, SALT_LEN, KDF_ID, KDF_IDS } from './frame.js';
import { deriveKeyBytes, importAesKey, passwordBytes } from './kdf.js';
import { encodeData, encodeManifest, encodeName, KIND, manifestPlaintextLength } from './message.js';
import { estimateStrength } from './passphrase.js';
import { frameCapacity, planTransfer, MIN_CHUNK_BYTES } from '../qr/capacity.js';
import { bytesToHex, randomBytes, utf8Decode, wipe } from '../util/bytes.js';

const CACHE_ENTRIES = 8;

/** The passphrase is one of the common ones, or too short to stand up to guessing. */
export class WeakPassphraseError extends Error {
  constructor() {
    super('passphrase is too weak');
    this.name = 'WeakPassphraseError';
  }
}

export class SenderSession {
  /**
   * @param {{ kind: number, name?: string, bytes: Uint8Array, passphrase?: string | null, version: number, ecc: string, allowWeakPassphrase?: boolean, allowUnencrypted?: boolean }} fields
   */
  static async create({ kind, name, bytes, passphrase = null, version, ecc, allowWeakPassphrase = false, allowUnencrypted = false }) {
    if (kind !== KIND.TEXT && kind !== KIND.FILE) throw new TypeError('bad content kind');
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new TypeError('content is empty');
    // No passphrase at all means no encryption. That is a decision too, and it is enforced here.
    const encrypted = passphrase !== undefined && passphrase !== null;
    if (!encrypted && !allowUnencrypted) throw new TypeError('passphrase is required');
    let password = null;
    if (encrypted) {
      if (typeof passphrase !== 'string') throw new TypeError('passphrase is required');
      // One function turns the typed passphrase into what the KDF derives from, here and on the receiving side.
      password = passwordBytes(passphrase);
      if (!password) throw new TypeError('passphrase is required');
      // The interface warns about a weak passphrase and asks for confirmation.
      // Here that decision is enforced, so that no caller can forget to make it.
      if (!allowWeakPassphrase && !estimateStrength(passphrase).acceptable) throw new WeakPassphraseError();
    }
    const capacity = frameCapacity(version, ecc, { encrypted });
    const nameBytes =
      kind === KIND.FILE
        ? encodeName(name ?? '', capacity.plaintextBytes - manifestPlaintextLength(0, 0) - MIN_CHUNK_BYTES)
        : new Uint8Array(0);
    const plan = planTransfer(bytes.length, capacity, nameBytes.length);

    const salt = randomBytes(SALT_LEN);
    let key = null;
    let ivPrefix = null;
    let nonceMask = null;
    if (encrypted) {
      let rawKey;
      try {
        rawKey = await deriveKeyBytes(password, salt);
      } finally {
        wipe(password);
      }
      key = await importAesKey(rawKey, 'encrypt');
      ivPrefix = await deriveIvPrefix(salt);
      nonceMask = await deriveNonceMask(key, ivPrefix);
    }
    const hash = await sha256(bytes);
    const checkHex = await checkCodeHex({ kind, nameBytes, size: bytes.length, contentHash: hash });
    return new SenderSession({ kind, nameBytes, bytes, plan, capacity, salt, key, ivPrefix, nonceMask, hash, hashHex: bytesToHex(hash), checkHex });
  }

  constructor(fields) {
    this.kind = fields.kind;
    this.nameBytes = fields.nameBytes;
    /** SHA-256 of the content, as lowercase hex: what a relay keeps across hops. */
    this.hashHex = fields.hashHex;
    /** The check code of the sending screen, as lowercase hex. */
    this.checkHex = fields.checkHex;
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

  /** The name as it goes out: sanitised, and cut short where the frame leaves no room. Empty for a text. */
  get name() {
    return this.kind === KIND.FILE && this.nameBytes ? utf8Decode(this.nameBytes) : '';
  }

  /** The protocol version every frame of this session goes out with. */
  get version() {
    return PROTOCOL_VERSION;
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

  /** Whether a passphrase is needed to read this transfer. */
  get encrypted() {
    return this._key !== null;
  }

  /** What protects the frames, as byte 4 of each of them says. */
  get kdfId() {
    return this.encrypted ? KDF_ID : KDF_IDS.NONE;
  }

  /** The wire bytes of one frame. Do not mutate the result. */
  async frameBytes(index) {
    if (this._disposed) throw new Error('session disposed');
    if (!Number.isInteger(index) || index < 0 || index >= this._plan.count) throw new RangeError('frame index out of range');
    if (this._key) {
      const cached = this._cache.get(index);
      if (cached) return cached;
    }

    const { count, chunkSize } = this._plan;
    const bytes = this._bytes;
    // Every frame is padded up to the QR capacity, so that no frame is shorter
    // than another and none betrays its content. For an encrypted frame the
    // padding also has to stay fixed: a cache miss encrypts the frame again
    // under the same nonce, which is sound only for the very same plaintext.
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

    if (!this._key) {
      // Nothing to encrypt: the frame is its header and the plaintext. It is the
      // same every time it is built, so there is nothing to keep in a cache.
      const frame = buildFrame(buildHeader(this._salt, plainNonceForIndex(index), KDF_IDS.NONE), plain, this._capacity.frameBytes);
      wipe(plain);
      return frame;
    }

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
