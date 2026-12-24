/**
 * A second, deliberately simple implementation of the sender, built directly
 * on the protocol primitives. The tests use it to check that ReceiverSession
 * interoperates with more than SenderSession, and to forge transfers that a
 * real sender would never produce.
 */

import { buildIv, deriveIvPrefix, deriveNonceMask, seal, sha256 } from '../../web/assets/js/protocol/cipher.js';
import { KDF_ID, KDF_IDS, PROTOCOL_VERSION, buildFrame, buildHeader, encodeFrameText, nonceForIndex, plainNonceForIndex } from '../../web/assets/js/protocol/frame.js';
import { deriveKeyBytes, importAesKey, passwordBytes } from '../../web/assets/js/protocol/kdf.js';
import { KIND, dataPlaintextLength, encodeData, encodeManifest, encodeName, manifestPlaintextLength } from '../../web/assets/js/protocol/message.js';
import { frameCapacity, planTransfer } from '../../web/assets/js/qr/capacity.js';
import { bytesToHex, hexToBytes, randomBytes } from '../../web/assets/js/util/bytes.js';

const DEFAULT_SALT = '000102030405060708090a0b0c0d0e0f';

export async function manualFrames({
  kind = KIND.TEXT,
  name = '',
  bytes,
  passphrase = null,
  version = 20,
  ecc = 'M',
  saltHex = DEFAULT_SALT,
  // Forging options:
  hashBytes, // replaces the real content hash
  declaredSize, // replaces the real content size
  corruptChunkAt, // index of a data frame whose chunk is altered after hashing
  padFill, // byte the padding is filled with, where a real sender puts zeros
  // KDF_IDS.ARGON2ID_V1 makes the frames the way the first version of the page did;
  // KDF_IDS.NONE makes them unencrypted, as a sender without a passphrase does.
  kdfId = KDF_ID,
  // 1 makes the frames the way every version before the check code covered the manifest did.
  protocolVersion = PROTOCOL_VERSION,
}) {
  const unencrypted = kdfId === KDF_IDS.NONE;
  const capacity = frameCapacity(version, ecc, { encrypted: !unencrypted });
  const salt = hexToBytes(saltHex);
  const nameBytes = kind === KIND.FILE ? encodeName(name, 200) : new Uint8Array(0);
  const plan = planTransfer(bytes.length, capacity, nameBytes.length);
  const rawKey = unencrypted ? null : await deriveKeyBytes(passwordBytes(passphrase, kdfId), salt);
  const key = unencrypted ? null : await importAesKey(rawKey, 'encrypt');
  const ivPrefix = unencrypted ? null : await deriveIvPrefix(salt);
  const nonceMask = unencrypted ? null : await deriveNonceMask(key, ivPrefix);
  const hash = hashBytes ?? (await sha256(bytes));

  const frames = [];
  for (let index = 0; index < plan.count; index += 1) {
    let plain;
    let fieldsEnd;
    if (index === 0) {
      plain = encodeManifest({
        count: plan.count,
        kind,
        nameBytes,
        size: declaredSize ?? bytes.length,
        hash,
        lead: bytes.subarray(0, plan.chunkSize),
        plaintextLength: capacity.plaintextBytes,
      });
      fieldsEnd = manifestPlaintextLength(nameBytes.length, plan.chunkSize);
    } else {
      const start = index * plan.chunkSize;
      const chunk = bytes.slice(start, Math.min(bytes.length, start + plan.chunkSize));
      if (corruptChunkAt === index) chunk[0] ^= 0xff;
      plain = encodeData({ index, count: plan.count, chunk, plaintextLength: capacity.plaintextBytes });
      fieldsEnd = dataPlaintextLength(chunk.length);
    }
    if (padFill !== undefined) plain.fill(padFill, fieldsEnd);
    const nonce = unencrypted ? plainNonceForIndex(index) : nonceForIndex(index, nonceMask);
    const header = buildHeader(salt, nonce, kdfId, protocolVersion);
    if (unencrypted) {
      frames.push(encodeFrameText(buildFrame(header, plain, capacity.frameBytes)));
    } else {
      const cipher = await seal(key, buildIv(ivPrefix, nonce), header, plain);
      frames.push(encodeFrameText(buildFrame(header, cipher, capacity.frameBytes)));
    }
  }
  return { frames, saltHex, hashHex: bytesToHex(hash), plan, nonceMask, capacity };
}

export { DEFAULT_SALT, KIND, randomBytes };
