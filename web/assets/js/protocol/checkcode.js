/**
 * The check code: the number a person compares between the two screens.
 *
 * The receiver never shows a code of its own. The sender's screen shows this
 * one, and the receiver types its first and last characters. It is made from
 * everything a transfer claims to be, so that a transfer with another name,
 * another type or another length cannot pass as the one on the sender's
 * screen, however its content was chosen:
 *
 *   hash       = SHA-256(content)
 *   check code = SHA-256("QRT check code v2" ‖ type ‖ length ‖ name length ‖ name ‖ hash)
 *
 * The type is one byte (1 text, 2 file), the length eight bytes, the name
 * length two bytes and the name exactly as it travels in the manifest frame,
 * all big-endian. A text has no name.
 *
 * Eight characters at each end are asked for, 64 bits. Finding a different
 * content with the same two ends takes about 2⁶⁴ attempts, out of reach of
 * any machine in the time a transfer takes; four characters took seconds.
 *
 * Transfers of protocol version 1 have no such code: their sending screen
 * showed the content hash itself, and a receiver shows exactly that for
 * them, and nothing more.
 */

import { sha256 } from './cipher.js';
import { KIND } from './message.js';
import { bytesToHex, concatBytes } from '../util/bytes.js';

const LABEL = new TextEncoder().encode('QRT check code v2');

/** Characters at each end that a person types. */
export const CHECK_CODE_CHARS = 8;

/**
 * The check code of a transfer, as uppercase hex.
 * @param {{ kind: number, nameBytes: Uint8Array, size: number, contentHash: Uint8Array }} fields
 *   `nameBytes` is the name as it travels in the manifest; it is ignored for a text
 * @returns {Promise<string>}
 */
export async function checkCodeHex({ kind, nameBytes, size, contentHash }) {
  if (kind !== KIND.TEXT && kind !== KIND.FILE) throw new RangeError('bad content kind');
  if (!Number.isSafeInteger(size) || size < 0) throw new RangeError('bad content size');
  if (contentHash.length !== 32) throw new RangeError('bad content hash');
  const name = kind === KIND.FILE ? nameBytes : new Uint8Array(0);
  const head = new Uint8Array(11);
  const view = new DataView(head.buffer);
  head[0] = kind;
  view.setUint32(1, Math.floor(size / 4294967296));
  view.setUint32(5, size % 4294967296);
  view.setUint16(9, name.length);
  return bytesToHex(new Uint8Array(await sha256(concatBytes(LABEL, head, name, contentHash))));
}
