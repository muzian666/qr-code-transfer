import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  HEADER_LEN,
  KDF_ID,
  KDF_IDS,
  TAG_LEN,
  buildFrame,
  buildHeader,
  nonceForIndex,
  plainNonceForIndex,
} from '../web/assets/js/protocol/frame.js';
import { buildIv, deriveIvPrefix, deriveNonceMask, seal, sha256 } from '../web/assets/js/protocol/cipher.js';
import { deriveKeyBytes, importAesKey, passwordBytes } from '../web/assets/js/protocol/kdf.js';
import { KIND, encodeData, encodeManifest, encodeName, manifestPlaintextLength } from '../web/assets/js/protocol/message.js';
import { ReceiverSession, LIMITS, TRANSFER_STATE, MAX_PLAINTEXT_BYTES } from '../web/assets/js/protocol/receiver.js';
import { SenderSession, WeakPassphraseError } from '../web/assets/js/protocol/sender.js';
import { ECC_LEVELS, SIZE_PRESETS, frameCapacity, planTransfer } from '../web/assets/js/qr/capacity.js';
import { base45Decode, base45Encode } from '../web/assets/js/util/base45.js';
import { bytesToHex, randomBytes, utf8Decode, utf8Encode } from '../web/assets/js/util/bytes.js';
import { DEFAULT_SALT, manualFrames } from './helpers/manual-sender.js';

// Test inputs only; these strings are not credentials for anything.
const PASSPHRASE = 'unit-test pass phrase';
const OTHER_PASSPHRASE = 'a different unit-test pass phrase';

const WALLET_TEXT =
  'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh\n0x71C7656EC7ab88b098defB751B7401B5f6d8976F\n尊敬的客户：您的收款地址如下。';

const EVENTS = ['complete', 'progress', 'error', 'passphrase-required', 'passphrase-rejected', 'passphrase-accepted', 'forget', 'notice'];

function listen(receiver) {
  const events = [];
  for (const name of EVENTS) receiver.on(name, (payload) => events.push({ name, payload }));
  return {
    events,
    of(name) {
      return events.filter((e) => e.name === name);
    },
  };
}

async function feed(receiver, session, index) {
  return receiver.ingestText(await session.frameText(index));
}

async function feedAll(receiver, session) {
  const items = [];
  for (let i = 0; i < session.count; i += 1) {
    const item = await feed(receiver, session, i);
    if (item) items.push(item);
  }
  return items;
}

/** Deterministic shuffle, so a failing test can be reproduced. */
function shuffled(list, seed = 12345) {
  const out = list.slice();
  let x = seed >>> 0;
  const next = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

test('a short text is one frame and arrives intact', async () => {
  const bytes = utf8Encode(WALLET_TEXT);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(session.count, 1);
  assert.equal(session.size, bytes.length);

  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const items = await feedAll(receiver, session);

  assert.equal(items.length, 1);
  assert.equal(items[0].kind, KIND.TEXT);
  assert.equal(items[0].name, '');
  assert.equal(items[0].sha256, session.hashHex);
  assert.deepEqual(items[0].bytes, bytes);
  assert.equal(utf8Decode(items[0].bytes), WALLET_TEXT);
  assert.equal(log.of('complete').length, 1);
  assert.equal(log.of('error').length, 0);

  // Reading the same QR code again changes nothing.
  assert.equal(await feed(receiver, session, 0), null);
  assert.equal(log.of('complete').length, 1);
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.COMPLETE);
  assert.equal(receiver.snapshot()[0].progress, 1);
  session.dispose();
  receiver.dispose();
});

test('a long text is split, and frames arrive out of order, repeated, among foreign QR codes', async () => {
  const bytes = randomBytes(9000);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 15, ecc: 'M' });
  assert.ok(session.count > 10 && session.count < 40);
  const texts = [];
  for (let i = 0; i < session.count; i += 1) texts.push(await session.frameText(i));
  assert.equal(new Set(texts.map((t) => t.length)).size, 1, 'all frames have one length');

  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const progress = [];
  receiver.on('progress', ({ transfer }) => progress.push(transfer));

  const order = shuffled(texts.map((_, i) => i));
  let done = null;
  for (const index of order) {
    // Noise the camera might also see.
    await receiver.ingestText('https://example.com/');
    await receiver.ingestText('HELLO WORLD 123');
    if (index % 3 === 0) await receiver.ingestText(texts[index]); // a duplicate before the real one
    const item = await receiver.ingestText(texts[index]);
    if (index % 4 === 0) await receiver.ingestText(texts[index]); // and after it
    if (item) done = item;
    if (!done) {
      const [transfer] = receiver.snapshot();
      const expected = order.slice(0, order.indexOf(index) + 1).filter((i) => i !== 0).length;
      assert.equal(transfer.receivedDataFrames, expected);
    }
  }
  assert.ok(done, 'transfer completes');
  assert.deepEqual(done.bytes, bytes);
  assert.equal(done.sha256, session.hashHex);
  assert.equal(log.of('complete').length, 1);
  assert.equal(log.of('error').length, 0);
  assert.equal(log.of('passphrase-rejected').length, 0);
  assert.equal(progress.at(-1).progress, 1);
  assert.ok(progress.every((t) => t.id === progress[0].id));
  session.dispose();
  receiver.dispose();
});

test('a file keeps its name and its bytes', async () => {
  const bytes = randomBytes(20_000);
  const session = await SenderSession.create({ kind: KIND.FILE, name: '季度报表 2026Q4.xlsx', bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const [item] = await feedAll(receiver, session);
  assert.equal(item.kind, KIND.FILE);
  assert.equal(item.name, '季度报表 2026Q4.xlsx');
  assert.equal(item.size, bytes.length);
  assert.deepEqual(item.bytes, bytes);
  session.dispose();
  receiver.dispose();
});

test('every preset and error-correction level carries the same file', async () => {
  const bytes = randomBytes(5000);
  // The manifest needs room for its 51 fixed bytes, a name and a first chunk. The smallest
  // QR size has none left at the two highest error-correction levels, which the UI reports.
  const incompatible = new Set(['xs-Q', 'xs-H']);
  for (const preset of SIZE_PRESETS) {
    for (const ecc of ECC_LEVELS) {
      const made = SenderSession.create({ kind: KIND.FILE, name: 'report.bin', bytes, passphrase: PASSPHRASE, version: preset.version, ecc });
      if (incompatible.has(`${preset.id}-${ecc}`)) {
        await assert.rejects(made, (e) => e.code === 'FRAME_TOO_SMALL');
        continue;
      }
      const session = await made;
      assert.equal(session.capacity.version, preset.version);
      assert.equal(session.capacity.ecc, ecc);
      assert.equal(session.chunkSize, frameCapacity(preset.version, ecc).plaintextBytes - 61);
      const receiver = new ReceiverSession();
      receiver.setPassphrase(PASSPHRASE);
      const [item] = await feedAll(receiver, session);
      assert.deepEqual(item.bytes, bytes, `v${preset.version}-${ecc}`);
      assert.equal(item.name, 'report.bin');
      session.dispose();
      receiver.dispose();
    }
  }
});

test('a multi-megabyte file transfers frame by frame', async () => {
  const bytes = randomBytes(2 * 1024 * 1024 + 7);
  const session = await SenderSession.create({ kind: KIND.FILE, name: 'big.bin', bytes, passphrase: PASSPHRASE, version: 40, ecc: 'M' });
  assert.ok(session.count > 900 && session.count < 1000);
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const [item] = await feedAll(receiver, session);
  assert.equal(item.size, bytes.length);
  assert.equal(item.sha256, session.hashHex);
  assert.equal(bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', item.bytes))), item.sha256);
  assert.deepEqual(item.bytes.subarray(0, 1000), bytes.subarray(0, 1000));
  assert.deepEqual(item.bytes.subarray(-1000), bytes.subarray(-1000));
  session.dispose();
  receiver.dispose();
});

test('the wrong passphrase is reported and nothing is delivered; the right one then works', async () => {
  const bytes = randomBytes(700);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(session.count, 2);

  const receiver = new ReceiverSession();
  receiver.setPassphrase(OTHER_PASSPHRASE);
  const log = listen(receiver);
  // One pass over a two-frame transfer is two failures: not yet conclusive.
  assert.deepEqual(await feedAll(receiver, session), []);
  assert.equal(log.of('passphrase-rejected').length, 0);
  // The sender loops, so the camera soon reads a third frame that does not open.
  assert.deepEqual(await feedAll(receiver, session), []);
  assert.equal(log.of('passphrase-rejected').length, 1);
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.REJECTED);
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 0);

  // Feeding the frames again with the same wrong passphrase does nothing (no second storm of derivations).
  assert.deepEqual(await feedAll(receiver, session), []);
  assert.equal(log.of('passphrase-rejected').length, 1);

  receiver.setPassphrase(PASSPHRASE);
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(log.of('complete').length, 1);
  session.dispose();
  receiver.dispose();
});

test('a single-frame transfer with the wrong passphrase is reported too', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('short message'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(session.count, 1);
  const receiver = new ReceiverSession();
  receiver.setPassphrase(OTHER_PASSPHRASE);
  const log = listen(receiver);
  // The camera reads the same QR code several times in a row.
  await feed(receiver, session, 0);
  await feed(receiver, session, 0);
  assert.equal(log.of('passphrase-rejected').length, 0, 'two failures are not yet conclusive');
  await feed(receiver, session, 0);
  assert.equal(log.of('passphrase-rejected').length, 1);
  receiver.setPassphrase(PASSPHRASE);
  const item = await feed(receiver, session, 0);
  assert.equal(utf8Decode(item.bytes), 'short message');
  session.dispose();
  receiver.dispose();
});

test('scanning can start before the passphrase is entered', async () => {
  const bytes = randomBytes(3000);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 15, ecc: 'M' });
  const receiver = new ReceiverSession();
  const log = listen(receiver);
  await feed(receiver, session, 1);
  await feed(receiver, session, 2);
  assert.equal(log.of('passphrase-required').length, 1);
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.AWAITING);
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 0);

  receiver.setPassphrase(PASSPHRASE);
  const items = [];
  const order = shuffled(Array.from({ length: session.count }, (_, i) => i), 9);
  for (const index of order) {
    const item = await feed(receiver, session, index);
    if (item) items.push(item);
  }
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].bytes, bytes);
  assert.equal(log.of('passphrase-required').length, 1);
  session.dispose();
  receiver.dispose();
});

test('tampered frames are refused and the untouched transfer still completes', async () => {
  const bytes = randomBytes(4000);
  const session = await SenderSession.create({ kind: KIND.FILE, name: 'ledger.csv', bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.ok(session.count >= 6);
  const text = await session.frameText(3);
  const raw = base45Decode(text);
  const tampered = (mutate) => {
    const copy = raw.slice();
    mutate(copy);
    return base45Encode(copy);
  };
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const original = () => receiver.snapshot()[0];
  const received = () => original()?.receivedDataFrames ?? 0;

  // One authentic frame first, so that the passphrase is known to be the right one.
  await feed(receiver, session, 0);

  // Ciphertext: authenticated.
  await receiver.ingestText(tampered((f) => { f[HEADER_LEN] ^= 0x01; }));
  await receiver.ingestText(tampered((f) => { f[HEADER_LEN + 40] ^= 0xff; }));
  // The tag at the end of the frame: authenticated too. Nothing in a frame is left unchecked.
  await receiver.ingestText(tampered((f) => { f[raw.length - TAG_LEN] ^= 0x01; }));
  await receiver.ingestText(tampered((f) => { f[raw.length - 1] ^= 0xff; }));
  assert.equal(received(), 0);
  // Header: authenticated as additional data.
  for (const offset of [21, 22, 23, 24]) {
    await receiver.ingestText(tampered((f) => { f[offset] ^= 0x01; })); // nonce
  }
  assert.equal(received(), 0);

  // Frames that are not ours at all, or are damaged, only produce notices, or nothing.
  // The same code, with the bytes that name the protocol version and the key derivation changed.
  // (Version 2 being the current one, the probe for "newer" is 3.)
  await receiver.ingestText('https://example.com/');
  await receiver.ingestText(tampered((f) => { f[3] = 0x03; }));
  await receiver.ingestText(tampered((f) => { f[4] = 0x7f; }));
  await receiver.ingestText(text.slice(0, text.length - 40)); // cut short
  await receiver.ingestText('UCAW50' + text.slice(6).replace(/A/g, 'B'));
  assert.equal(received(), 0);
  assert.equal(log.of('complete').length, 0);
  assert.equal(log.of('error').length, 0);
  // One authentic frame was enough to trust the passphrase: garbage is ignored, not blamed on it.
  assert.equal(log.of('passphrase-rejected').length, 0);
  assert.equal(original().state, TRANSFER_STATE.ACTIVE);
  assert.deepEqual(
    [...new Set(log.of('notice').map((e) => e.payload.code))].sort(),
    ['unsupported-kdf', 'unsupported-version'],
  );

  // The real frames complete the transfer.
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(item.name, 'ledger.csv');
  assert.equal(log.of('complete').length, 1);
  assert.equal(log.of('error').length, 0);
  session.dispose();
  receiver.dispose();
});

test('no byte of a frame can be changed without the frame being refused', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: randomBytes(300), passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  assert.equal(session.count, 3);
  const raw = base45Decode(await session.frameText(1));
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  // An authentic frame first: the passphrase is right, and nothing below may then be blamed on it.
  await feed(receiver, session, 0);

  for (let offset = HEADER_LEN; offset < raw.length; offset += 1) {
    const copy = raw.slice();
    copy[offset] ^= 0x80;
    assert.equal(await receiver.ingestText(base45Encode(copy)), null, `offset ${offset}`);
  }
  for (let offset of [21, 22, 23, 24]) {
    const copy = raw.slice();
    copy[offset] ^= 0x01;
    await receiver.ingestText(base45Encode(copy));
  }
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 0);
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.ACTIVE);
  assert.equal(log.of('passphrase-rejected').length, 0);
  assert.equal(log.of('error').length, 0);

  // A changed salt is not a damaged frame but another transfer, which simply never completes.
  const other = raw.slice();
  other[5] ^= 0x01;
  await receiver.ingestText(base45Encode(other));
  assert.equal(receiver.snapshot().length, 2);
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 0);

  const [item] = await feedAll(receiver, session);
  assert.equal(item.sha256, session.hashHex);
  assert.equal(log.of('complete').length, 1);
  session.dispose();
  receiver.dispose();
});

test('frames from an independent implementation are accepted', async () => {
  const bytes = randomBytes(3000);
  const { frames, hashHex } = await manualFrames({ kind: KIND.FILE, name: 'manual.bin', bytes, passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const items = [];
  for (const index of shuffled(frames.map((_, i) => i), 77)) {
    const item = await receiver.ingestText(frames[index]);
    if (item) items.push(item);
  }
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].bytes, bytes);
  assert.equal(items[0].sha256, hashHex);
  assert.equal(items[0].name, 'manual.bin');
  assert.equal(log.of('error').length, 0);
  receiver.dispose();
});

test('a forged transfer fails the final integrity check', async () => {
  const bytes = randomBytes(2500);

  // Wrong hash in the manifest: every frame is authentic, the whole is not.
  {
    const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, hashBytes: randomBytes(32) });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    const items = [];
    for (const frame of frames) {
      const item = await receiver.ingestText(frame);
      if (item) items.push(item);
    }
    assert.deepEqual(items, []);
    assert.equal(log.of('complete').length, 0);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['hash-mismatch']);
    assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.FAILED);
    // A failed transfer stays failed; its frames are ignored from now on.
    assert.equal(await receiver.ingestText(frames[0]), null);
    assert.equal(log.of('error').length, 1);
    receiver.dispose();
  }

  // A chunk altered behind the manifest's back.
  {
    const plan = planTransfer(bytes.length, frameCapacity(20, 'M'), 0);
    const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, corruptChunkAt: plan.count - 1 });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    for (const frame of frames) await receiver.ingestText(frame);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['hash-mismatch']);
    receiver.dispose();
  }

  // A manifest that lies about the size.
  {
    const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, declaredSize: bytes.length + 1 });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    for (const frame of frames) await receiver.ingestText(frame);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['size-mismatch']);
    receiver.dispose();
  }

  // A manifest that declares more than the receive limit.
  {
    const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, declaredSize: MAX_PLAINTEXT_BYTES + 1 });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    for (const frame of frames) await receiver.ingestText(frame);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['too-large']);
    receiver.dispose();
  }

  // Padding that is not zero: every frame is authentic, but none is the one valid encoding of its content.
  {
    const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, padFill: 0xff });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    for (const frame of frames) await receiver.ingestText(frame);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['malformed']);
    assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.FAILED);
    receiver.dispose();
  }
});

test('a frame that is encrypted a second time comes out byte for byte the same', async () => {
  // A transfer loops until the receiver has it, and the sender keeps only a few frames in its
  // cache. So every frame of a longer transfer goes out under the same nonce again and again,
  // which AES-GCM only survives if the plaintext never changes.
  const bytes = randomBytes(1500);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  assert.ok(session.count > 8, 'more frames than the sender keeps in its cache');
  const firstCycle = [];
  for (let i = 0; i < session.count; i += 1) firstCycle.push(await session.frameText(i));
  assert.equal(new Set(firstCycle).size, session.count, 'every frame is a QR code of its own');

  const byNonce = new Map();
  for (let cycle = 0; cycle < 3; cycle += 1) {
    for (let i = 0; i < session.count; i += 1) {
      const text = await session.frameText(i);
      assert.equal(text, firstCycle[i], `cycle ${cycle}, frame ${i}`);
      const nonce = bytesToHex(base45Decode(text).subarray(21, 25));
      assert.equal(byNonce.get(nonce) ?? text, text, 'one nonce, one ciphertext');
      byNonce.set(nonce, text);
    }
  }
  assert.equal(byNonce.size, session.count, 'and every frame has a nonce of its own');
  session.dispose();
});

test('a whole frame, built from the specification with OpenSSL alone, is accepted', async () => {
  // The vectors of docs/SECURITY.md, rebuilt here step by step from the written rules with
  // nothing of this application but the receiver: the key comes from kdf.test.js.
  const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const key = Buffer.from('14a6498a6a0a0067a67aa586a81a5f5292dd9e4df45159eaef2d3c286d12ee43', 'hex');
  const content = Buffer.from('interop test vector', 'utf8');

  const ivPrefix = createHash('sha256').update(Buffer.concat([Buffer.from('QRT frame iv v1'), salt])).digest().subarray(0, 8);
  assert.equal(ivPrefix.toString('hex'), '284af1915dc7278f');

  const maskCipher = createCipheriv('aes-256-gcm', key, Buffer.concat([Buffer.from(ivPrefix.map((b) => b ^ 0xff)), Buffer.alloc(4)]));
  maskCipher.setAAD(Buffer.from('QRT frame nonce mask v1'));
  maskCipher.final();
  const mask = maskCipher.getAuthTag().readUInt32BE(0);
  assert.equal(mask >>> 0, 0xf90c85ed);

  const mix32 = (x) => {
    x ^= x >>> 16;
    x = Math.imul(x, 0x21f0aaad);
    x ^= x >>> 15;
    x = Math.imul(x, 0x735a2d97);
    x ^= x >>> 15;
    return x >>> 0;
  };

  // The plaintext of the manifest frame, in a version 10 / M frame of 207 bytes.
  const plain = Buffer.alloc(207 - 25 - 16);
  plain.writeUInt16BE(1, 2); // one frame
  plain[5] = 1; // text
  plain.writeBigUInt64BE(BigInt(content.length), 7);
  plain[15] = 1; // SHA-256
  plain[16] = 32;
  createHash('sha256').update(content).digest().copy(plain, 17);
  plain.writeUInt16BE(content.length, 49);
  content.copy(plain, 51);

  /** The frame of protocol version `version`: magic, version, KDF, salt, the nonce of frame 0, then the sealed plaintext. */
  const build = (version) => {
    const header = Buffer.concat([Buffer.from([0x51, 0x54, 0x58, version, 0x02]), salt, Buffer.alloc(4)]);
    header.writeUInt32BE(mix32(mask), 21);
    const cipher = createCipheriv('aes-256-gcm', key, Buffer.concat([ivPrefix, header.subarray(21)]));
    cipher.setAAD(header);
    return Buffer.concat([header, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  };

  // Version 1, which every version before the check code covered the manifest sent.
  const frame = build(1);
  assert.equal(
    bytesToHex(new Uint8Array(frame)),
    '5154580102000102030405060708090a0b0c0d0e0f6a61e4b89a409bf707b0de55e4ae4ac6e6568cd023f0e63086eb8fff5cde5debc29aff091c31a0db82693ebd55f0b2a25ee8c8a09e5d0c6657cd9afded53c7015954bd533d666df48c0660f5a8c0a5541bb56e93af330175516d0b7432cf608f6bc48414d5403b0cae4f59e5421286d6b8ee9430f4465856c4a0d29114d943433828b1dbeebe264c13711be4c78fa0daf623e64017261498f44ae2e8d31c020ab6371841a9438df7795e0b99ff9510daf3e673e1a57e7b545f9f',
    'the frame the specification describes',
  );
  assert.equal(createHash('sha256').update(frame).digest('hex'), '70c6af50412984e9e8573433f17122777933165f50e79152f23e9c914502ccd2');

  // The other test sender builds the same frame when asked for version 1, and the receiver takes it:
  // as an older sender's transfer, whose check code is the plain content hash.
  const old = await manualFrames({ bytes: new Uint8Array(content), passphrase: PASSPHRASE, version: 10, ecc: 'M', protocolVersion: 1 });
  assert.equal(old.frames[0], base45Encode(new Uint8Array(frame)));
  const contentHash = '893172dfdcad692fac4bece098717fc451d4da2e054b694bc8e64f0c67361336';
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const item = await receiver.ingestText(old.frames[0]);
  assert.equal(utf8Decode(item.bytes), 'interop test vector');
  assert.equal(item.sha256, contentHash);
  assert.equal(item.legacyCheck, true, 'a version 1 sender showed nothing but the content hash');
  assert.equal(item.fingerprint, contentHash, 'so that is what the receiver asks to be compared');

  // Version 2, the current one: the same frame with one byte changed, which is inside the
  // authenticated data and so changes the tag and every ciphertext byte after the first block.
  const current = build(2);
  assert.equal(
    bytesToHex(new Uint8Array(current)),
    '5154580202000102030405060708090a0b0c0d0e0f6a61e4b89a409bf707b0de55e4ae4ac6e6568cd023f0e63086eb8fff5cde5debc29aff091c31a0db82693ebd55f0b2a25ee8c8a09e5d0c6657cd9afded53c7015954bd533d666df48c0660f5a8c0a5541bb56e93af330175516d0b7432cf608f6bc48414d5403b0cae4f59e5421286d6b8ee9430f4465856c4a0d29114d943433828b1dbeebe264c13711be4c78fa0daf623e64017261498f44ae2e8d31c020ab6371841a9438df7795e2916fe2d60de4378784d3555c4087eb0',
    'the frame the specification describes',
  );
  assert.equal(createHash('sha256').update(current).digest('hex'), '2fd21638473e798aba4a1f6dafadeb6e70d7d8ffeb23641372d0ea9618f47b93');
  const made = await manualFrames({ bytes: new Uint8Array(content), passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  assert.equal(made.frames[0], base45Encode(new Uint8Array(current)), 'the test sender and OpenSSL agree on version 2');
  const real = await SenderSession.create({ kind: KIND.TEXT, bytes: new Uint8Array(content), passphrase: PASSPHRASE, version: 10, ecc: 'M', saltHex: DEFAULT_SALT });
  assert.equal(base45Decode(await real.frameText(0))[3], 0x02, 'and so does the real sender');
  real.dispose();
  const now = new ReceiverSession();
  now.setPassphrase(PASSPHRASE);
  const received = await now.ingestText(made.frames[0]);
  assert.equal(received.sha256, contentHash, 'the content hash is the content hash, whichever version carried it');
  assert.equal(received.legacyCheck, false);
  assert.equal(received.fingerprint, 'f702bd830a60c09dcc29fc6b6631e9d13724114e575af49433269ea55dfe9a23', 'the check code covers the type and the length as well');
  assert.notEqual(received.fingerprint, contentHash);
  receiver.dispose();
  now.dispose();
});

test('a received item can be relayed unchanged under a new passphrase', async () => {
  const bytes = randomBytes(12_000);
  const first = await SenderSession.create({ kind: KIND.FILE, name: 'address-book.json', bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const phone = new ReceiverSession();
  phone.setPassphrase(PASSPHRASE);
  const [received] = await feedAll(phone, first);

  const relay = await SenderSession.create({ kind: received.kind, name: received.name, bytes: received.bytes, passphrase: OTHER_PASSPHRASE, version: 15, ecc: 'M' });
  assert.notEqual(relay.hashHex, undefined);
  assert.equal(relay.hashHex, received.sha256, 'the content hash is preserved across hops');

  const desk = new ReceiverSession();
  desk.setPassphrase(OTHER_PASSPHRASE);
  const [final] = await feedAll(desk, relay);
  assert.deepEqual(final.bytes, bytes);
  assert.equal(final.name, 'address-book.json');
  assert.equal(final.sha256, first.hashHex);
  first.dispose();
  relay.dispose();
  phone.dispose();
  desk.dispose();
});

test('two transfers received back to back in one session', async () => {
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const a = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('first message'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const b = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('second message'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const [first] = await feedAll(receiver, a);
  const [second] = await feedAll(receiver, b);
  assert.equal(utf8Decode(first.bytes), 'first message');
  assert.equal(utf8Decode(second.bytes), 'second message');
  assert.equal(log.of('complete').length, 2);
  assert.equal(receiver.snapshot().filter((t) => t.state === TRANSFER_STATE.COMPLETE).length, 2);
  a.dispose();
  b.dispose();
  receiver.dispose();
});

test('a full table makes room for a new transfer, unless every place is held by one that has begun', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('x'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const raw = base45Decode(await session.frameText(0));
  const forged = () => {
    const copy = raw.slice();
    copy.set(randomBytes(16), 5);
    return base45Encode(copy);
  };

  // No passphrase: every transfer waits, and none has proved anything.
  const receiver = new ReceiverSession();
  const log = listen(receiver);
  for (let i = 0; i < LIMITS.maxTransfers; i += 1) await receiver.ingestText(forged());
  assert.equal(receiver.snapshot().length, LIMITS.maxTransfers);
  assert.equal(log.of('passphrase-required').length >= 1, true);
  // A seventh is not turned away as "busy": the oldest of those that proved nothing gives way.
  const first = receiver.snapshot()[0].id;
  await receiver.ingestText(forged());
  assert.deepEqual(log.of('notice'), []);
  assert.equal(receiver.snapshot().length, LIMITS.maxTransfers);
  assert.notEqual(receiver.snapshot()[0].id, first);
  assert.equal(log.of('forget').length, 1, 'and the page is told that one was forgotten');
  session.dispose();
  receiver.dispose();

  // Once every place is held by a transfer that has begun, there is no room to make.
  const busy = new ReceiverSession({ limits: { maxTransfers: 2 } });
  busy.setPassphrase(PASSPHRASE);
  const busyLog = listen(busy);
  const a = await SenderSession.create({ kind: KIND.TEXT, bytes: randomBytes(700), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const b = await SenderSession.create({ kind: KIND.TEXT, bytes: randomBytes(700), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  await feed(busy, a, 0);
  await feed(busy, b, 0);
  assert.ok(busy.snapshot().every((t) => t.authenticated));
  await busy.ingestText(forged());
  assert.deepEqual(busyLog.of('notice').map((e) => e.payload.code), ['busy']);
  assert.equal(busy.snapshot().length, 2);
  assert.equal(busy.snapshot()[0].receivedDataFrames, 0, 'and neither of them was touched');
  a.dispose();
  b.dispose();
  busy.dispose();
});

test('forged frames under a transfer\'s own salt are reported once and do not keep its real frames out', async () => {
  // Whoever photographs the sender's screen knows the salt, which is printed in every frame,
  // and can show frames that carry it without being able to open them.
  const bytes = randomBytes(700);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const real = base45Decode(await session.frameText(0));
  const forged = (i) => {
    const copy = real.slice();
    copy[HEADER_LEN + i] ^= 0x5a;
    return base45Encode(copy);
  };
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const slots = [];
  const take = receiver._takeDerivationSlot.bind(receiver);
  receiver._takeDerivationSlot = () => {
    slots.push(1);
    return take();
  };

  // Three of them before any real frame: the passphrase is reported wrong, and only once.
  for (let i = 0; i < LIMITS.rejectionThreshold; i += 1) assert.equal(await receiver.ingestText(forged(i)), null);
  assert.equal(log.of('passphrase-rejected').length, 1);
  assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.REJECTED);

  // The key is kept, so nothing is derived again and the passphrase need not be typed again:
  // the first real frame opens, the report is withdrawn, and the transfer arrives.
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(log.of('passphrase-accepted').length, 1, 'the wrong report is taken back');
  assert.equal(log.of('passphrase-rejected').length, 1, 'and not made again');
  assert.equal(slots.length, 1, 'one derivation for the whole of it');
  assert.equal(log.of('error').length, 0);
  session.dispose();
  receiver.dispose();
});

test('keys are derived one at a time, whichever transfers ask', async () => {
  let inFlight = 0;
  let peak = 0;
  const kdf = async (password, salt) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await sleep(20);
    inFlight -= 1;
    return deriveKeyBytes(password, salt);
  };
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('x'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const raw = base45Decode(await session.frameText(0));
  const receiver = new ReceiverSession({ kdf });
  receiver.setPassphrase(OTHER_PASSPHRASE); // wrong, so that nothing is delivered and every derivation is plain work
  const forged = () => {
    const copy = raw.slice();
    copy.set(randomBytes(16), 5);
    return base45Encode(copy);
  };
  // Six salts seen at once, with a passphrase typed: six derivations wanted, one at a time.
  await Promise.all(Array.from({ length: LIMITS.maxTransfers }, () => receiver.ingestText(forged())));
  assert.equal(receiver.snapshot().length, LIMITS.maxTransfers, 'all six were seen to');
  assert.equal(peak, 1, 'never two blocks of 64 MiB at once');
  session.dispose();
  receiver.dispose();
});

test('a frame of the other passphrase form never costs a transfer its working key', async () => {
  const bytes = randomBytes(1500);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  const frame = await session.frameText(0);
  /** The real frame with its key derivation number changed: it cannot open under any passphrase, but it asks for the other key. */
  const flipped = (async () => {
    const copy = base45Decode(frame);
    copy[4] = KDF_IDS.ARGON2ID_V1;
    return base45Encode(copy);
  })();
  /** The real frame, damaged: the key is derived for it, and it does not open. */
  const damaged = (async () => {
    const copy = base45Decode(frame);
    copy[HEADER_LEN] ^= 0x5a;
    return base45Encode(copy);
  })();

  // A budget of one, used up on the transfer's own key (by a frame that then failed, so the
  // transfer has that key and has not yet been locked into its form). The other form asks
  // for a key and is refused before anything of the transfer is touched.
  const tight = new ReceiverSession({ limits: { maxDerivationsPerMinute: 1 } });
  tight.setPassphrase(PASSPHRASE);
  const tightLog = listen(tight);
  assert.equal(await tight.ingestText(await damaged), null);
  assert.deepEqual([...[...tight._transfers.values()][0].keys.keys()], [KDF_IDS.ARGON2ID_V2], 'the key for its own form is there');
  assert.equal(await tight.ingestText(await flipped), null);
  assert.deepEqual([...[...tight._transfers.values()][0].keys.keys()], [KDF_IDS.ARGON2ID_V2], 'and still the only one');
  assert.deepEqual(tightLog.of('notice').map((e) => e.payload.code), ['derivation-throttled']);
  // The real frame opens with the key that was derived once, and the transfer arrives.
  const [item] = await feedAll(tight, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(tightLog.of('error').length, 0);
  assert.equal(tightLog.of('passphrase-rejected').length, 0);
  tight.dispose();

  // Once a transfer has begun, a frame of the other form is not even read.
  const locked = new ReceiverSession();
  locked.setPassphrase(PASSPHRASE);
  const lockedLog = listen(locked);
  await feed(locked, session, 0);
  for (let i = 0; i < 5; i += 1) assert.equal(await locked.ingestText(await flipped), null);
  assert.deepEqual([...[...locked._transfers.values()][0].keys.keys()], [KDF_IDS.ARGON2ID_V2], 'no second key was ever made');
  assert.deepEqual(lockedLog.of('notice'), []);
  assert.equal(lockedLog.of('passphrase-rejected').length, 0);
  assert.equal((await feedAll(locked, session))[0].bytes.length, bytes.length);
  locked.dispose();
  session.dispose();
});

test('a transfer that lies about its length ends as a failed one, never as a stuck one', async () => {
  const room = frameCapacity(20, 'M').plaintextBytes;
  const capacity = frameCapacity(20, 'M');
  const salt = randomBytes(16);
  const key = await importAesKey(await deriveKeyBytes(passwordBytes(PASSPHRASE), salt), 'encrypt');
  const ivPrefix = await deriveIvPrefix(salt);
  const nonceMask = await deriveNonceMask(key, ivPrefix);
  /** Frames made with the right key, saying whatever the test likes: a sender that knows the passphrase, and means no good. */
  const sealed = async (plaintexts) => {
    const frames = [];
    for (const [index, plain] of plaintexts.entries()) {
      const nonce = nonceForIndex(index, nonceMask);
      const header = buildHeader(salt, nonce);
      frames.push(base45Encode(buildFrame(header, await seal(key, buildIv(ivPrefix, nonce), header, plain), capacity.frameBytes)));
    }
    return frames;
  };
  const manifestOf = (size, lead) => encodeManifest({ count: 2, kind: KIND.TEXT, nameBytes: new Uint8Array(0), size, hash: randomBytes(32), lead, plaintextLength: room });
  const dataOf = (length) => encodeData({ index: 1, count: 2, chunk: randomBytes(length), plaintextLength: room });

  for (const [label, manifest, data] of [
    ['chunks longer than the manifest says', manifestOf(1, new Uint8Array(1)), dataOf(2)],
    ['chunks shorter than the manifest says', manifestOf(5, new Uint8Array(1)), dataOf(2)],
  ]) {
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    const frames = await sealed([manifest, data]);
    // Neither frame throws at the page, and the transfer is over afterwards.
    assert.equal(await receiver.ingestText(frames[0]), null, label);
    assert.equal(await receiver.ingestText(frames[1]), null, label);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), ['size-mismatch'], label);
    assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.FAILED, label);
    assert.deepEqual(log.of('complete'), [], label);
    assert.equal(await receiver.ingestText(frames[0]), null, `${label}: a failed transfer stays failed`);
    assert.equal(log.of('error').length, 1);
    // The table is not stuck: the next transfer is received as usual.
    const good = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('after the bad one'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
    const [item] = await feedAll(receiver, good);
    assert.equal(utf8Decode(item.bytes), 'after the bad one', label);
    good.dispose();
    receiver.dispose();
  }
});

test('lock() forgets what has not arrived, keys and chunks with it, and keeps what has', async () => {
  const bytes = randomBytes(3000);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 15, ecc: 'M' });
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  await feed(receiver, session, 2);
  const transfer = [...receiver._transfers.values()][0];
  const chunk = [...transfer.chunks.values()][0];
  assert.ok(chunk.some((b) => b !== 0));
  assert.equal(transfer.keys.size, 1);
  assert.equal(receiver.pending().length, 1);

  // Leaving the receiving page: the transfer is gone, its chunk zeroed, its key let go.
  receiver.lock();
  assert.deepEqual(receiver.pending(), []);
  assert.deepEqual(receiver.snapshot(), []);
  assert.deepEqual([...chunk], new Array(chunk.length).fill(0), 'the decrypted chunk is zeroed');
  assert.equal(transfer.keys.size, 0);
  assert.equal(transfer.dropped, true);
  assert.equal(log.of('forget').length, 1);
  assert.equal(log.of('complete').length, 0);

  // Whatever comes now is a transfer that starts from nothing, not the rest of the old one.
  receiver.setPassphrase(PASSPHRASE);
  await feed(receiver, session, 3);
  assert.equal(receiver.snapshot().length, 1);
  assert.equal(receiver.snapshot()[0].hasManifest, false);
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 1, 'only the frame that came after the lock');
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);

  // What has arrived stays: its frames, shown again, are recognised and not delivered twice.
  receiver.lock();
  assert.equal(receiver.snapshot().length, 1);
  assert.equal(await feed(receiver, session, 0), null);
  assert.equal(log.of('complete').length, 1);
  session.dispose();
  receiver.dispose();
});

test('a transfer that no frame comes for is forgotten, the sooner the less it has proved', async () => {
  let now = 1_000_000;
  const receiver = new ReceiverSession({ now: () => now });
  const log = listen(receiver);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('x'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const raw = base45Decode(await session.frameText(0));
  /** Another frame of the same forged transfer: the salt stays, a byte of the body changes so that it is not the same QR text twice. */
  const salt = randomBytes(16);
  const forged = (i) => {
    const copy = raw.slice();
    copy.set(salt, 5);
    copy[HEADER_LEN] ^= i;
    return base45Encode(copy);
  };

  // Waiting for a passphrase, it has proved nothing: two minutes and it is gone.
  await receiver.ingestText(forged(1));
  assert.equal(receiver.pending().length, 1);
  now += LIMITS.unprovenIdleMs - 1;
  await receiver.ingestText(forged(2));
  assert.equal(receiver.pending().length, 1, 'a frame of it keeps it alive');
  now += LIMITS.unprovenIdleMs - 1;
  assert.equal(receiver.pending().length, 1, 'counted from that frame');
  now += 2;
  assert.equal(receiver.pending().length, 0, 'two minutes without one');
  assert.equal(log.of('forget').length, 1);

  // One that has begun, with a key and chunks to its name, lasts a quarter of an hour.
  now += 1000;
  const long = await SenderSession.create({ kind: KIND.TEXT, bytes: randomBytes(700), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  receiver.setPassphrase(PASSPHRASE);
  await feed(receiver, long, 1);
  assert.equal(receiver.pending().length, 1);
  now += LIMITS.transferIdleMs - 1;
  assert.equal(receiver.pending().length, 1);
  now += 2;
  assert.equal(receiver.pending().length, 0, 'fifteen minutes without one');
  assert.equal(log.of('forget').length, 2);
  session.dispose();
  long.dispose();
  receiver.dispose();
});

test('the check code covers the name, the type and the length, so none of them can be changed behind it', async () => {
  const bytes = randomBytes(3000);
  const name = '工资单.pdf';
  const session = await SenderSession.create({ kind: KIND.FILE, name, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const [item] = await feedAll(receiver, session);
  assert.equal(item.fingerprint, session.checkHex, 'the receiver asks for the code the sender shows');
  assert.equal(item.sha256, session.hashHex, 'and keeps the content hash of its own');
  assert.equal(item.legacyCheck, false);
  receiver.dispose();

  // The same content as a text, under another name, or with another byte to it: the same
  // content hash, and another check code. Each would fail the comparison with the sender.
  const same = { bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' };
  const asText = await SenderSession.create({ ...same, kind: KIND.TEXT });
  const renamed = await SenderSession.create({ ...same, kind: KIND.FILE, name: '发票.pdf' });
  const longer = await SenderSession.create({ ...same, kind: KIND.FILE, name, bytes: randomBytes(3001) });
  for (const other of [asText, renamed, longer]) {
    assert.equal(other.checkHex === session.checkHex, false);
    assert.equal(other.checkHex.length, 64);
  }
  assert.notEqual(renamed.checkHex, asText.checkHex);
  assert.equal(longer.hashHex === session.hashHex, false);

  // The same file sent again, with or without a passphrase, at another QR size, is the same
  // transfer as far as the check code is concerned: a relay shows what the first hop showed.
  const relayed = await SenderSession.create({ kind: KIND.FILE, name: utf8Decode(session.nameBytes), bytes, passphrase: OTHER_PASSPHRASE, version: 15, ecc: 'M' });
  const clear = await SenderSession.create({ kind: KIND.FILE, name, bytes, version: 20, ecc: 'M', allowUnencrypted: true });
  assert.equal(relayed.checkHex, session.checkHex);
  assert.equal(clear.checkHex, session.checkHex);
  const reader = new ReceiverSession();
  const [plain] = await feedAll(reader, clear);
  assert.equal(plain.fingerprint, session.checkHex, 'an unencrypted transfer is asked for the same code');
  assert.equal(plain.encrypted, false);
  for (const other of [session, asText, renamed, longer, relayed, clear]) other.dispose();
  reader.dispose();
});

test('stray QR codes cannot trigger endless key derivations', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('x'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const raw = base45Decode(await session.frameText(0));
  // Room for more transfers than the derivation budget, so the budget is what gives in first.
  const receiver = new ReceiverSession({ limits: { maxTransfers: LIMITS.maxDerivationsPerMinute + 4 } });
  receiver.setPassphrase(OTHER_PASSPHRASE); // wrong, so every derivation ends in rejection
  const log = listen(receiver);
  for (let i = 0; i < LIMITS.maxDerivationsPerMinute + 2; i += 1) {
    const copy = raw.slice();
    copy.set(randomBytes(16), 5);
    for (let attempt = 0; attempt < LIMITS.rejectionThreshold; attempt += 1) await receiver.ingestText(base45Encode(copy));
  }
  const notices = log.of('notice').map((e) => e.payload.code);
  assert.ok(notices.includes('derivation-throttled'), notices.join(','));
  assert.equal(log.of('passphrase-rejected').length, LIMITS.maxDerivationsPerMinute, 'only the budgeted derivations ran');
  assert.equal(log.of('complete').length, 0);
  session.dispose();
  receiver.dispose();
});

test('dispose wipes buffered chunks and ignores further input', async () => {
  const bytes = randomBytes(3000);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 15, ecc: 'M' });
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  await feed(receiver, session, 2);
  const transfer = [...receiver._transfers.values()][0];
  assert.ok(transfer.chunks.size > 0);
  const chunk = [...transfer.chunks.values()][0];
  assert.ok(chunk.some((b) => b !== 0));
  receiver.dispose();
  assert.equal(transfer.chunks.size, 0);
  assert.deepEqual([...chunk], new Array(chunk.length).fill(0), 'chunk memory is zeroed');
  assert.equal(await feed(receiver, session, 0), null);
  assert.equal(receiver.snapshot().length, 0);
  session.dispose();
});

test('sender refuses invalid input', async () => {
  const bytes = utf8Encode('hello');
  await assert.rejects(SenderSession.create({ kind: 3, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' }), TypeError);
  await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes: new Uint8Array(0), passphrase: PASSPHRASE, version: 20, ecc: 'M' }), TypeError);
  await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: '', version: 20, ecc: 'M' }), TypeError);
  await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes: 'not bytes', passphrase: PASSPHRASE, version: 20, ecc: 'M' }), TypeError);
  await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 41, ecc: 'M' }), RangeError);
  await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'X' }), RangeError);
  // More content than 65535 frames of the smallest preset can carry.
  await assert.rejects(
    SenderSession.create({ kind: KIND.FILE, name: 'huge.bin', bytes: new Uint8Array(12_000_000), passphrase: PASSPHRASE, version: 10, ecc: 'M' }),
    (e) => e.code === 'TOO_LARGE',
  );
});

test('sender refuses a weak passphrase unless the interface has confirmed it', async () => {
  const bytes = utf8Encode('hello');
  const weak = ['password', '12345678', 'aaaaaaaa', 'abcdefgh', 'qwerty12', 'abc', '1234'];
  for (const pw of weak) {
    await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: pw, version: 20, ecc: 'M' }), WeakPassphraseError, pw);
  }
  // Confirmed: the transfer goes out and arrives like any other.
  for (const pw of weak) {
    const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: pw, version: 20, ecc: 'M', allowWeakPassphrase: true });
    const receiver = new ReceiverSession();
    receiver.setPassphrase(pw);
    const log = listen(receiver);
    const [item] = await feedAll(receiver, session);
    assert.equal(utf8Decode(item.bytes), 'hello', pw);
    assert.equal(log.of('error').length, 0, pw);
    session.dispose();
    receiver.dispose();
  }
  // Nothing at all is never a passphrase, whatever the interface says.
  for (const empty of ['', '   ', '----', null, undefined]) {
    await assert.rejects(SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: empty, version: 20, ecc: 'M', allowWeakPassphrase: true }), TypeError);
  }
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(session.count, 1);
  session.dispose();
});

test('the passphrase can be typed in any case, with or without symbols, on either side', async () => {
  const bytes = utf8Encode('0x71C7656EC7ab88b098defB751B5f6d8976F');
  // Policy test inputs, not credentials for anything: how it was set, and how it was typed at the other end.
  for (const [set, typed] of [
    ['MPFX-EKB3-VBW5-5HJX', 'mpfx ekb3 vbw5 5hjx'],
    ['mpfxekb3vbw55hjx', 'MPFX-EKB3-VBW5-5HJX'],
    ['TradeDesk-2026-qx', 'TRADE DESK 2026 QX'],
    ['ＴｒａｄｅＤｅｓｋ２０２６ＱＸ', 'trade.desk.2026.qx'],
  ]) {
    const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: set, version: 15, ecc: 'M' });
    assert.equal(base45Decode(await session.frameText(0))[4], KDF_ID, 'the frame says which form the passphrase is in');
    const receiver = new ReceiverSession();
    receiver.setPassphrase(typed);
    const log = listen(receiver);
    const [item] = await feedAll(receiver, session);
    assert.equal(utf8Decode(item.bytes), utf8Decode(bytes), `${set} / ${typed}`);
    assert.equal(log.of('passphrase-rejected').length, 0, `${set} / ${typed}`);
    session.dispose();
    receiver.dispose();
  }
});

test('frames made by the first version of the page are still received', async () => {
  const bytes = randomBytes(3000);
  // The first version derived its key from the text as it was typed, and its frames say so.
  const { frames } = await manualFrames({ bytes, passphrase: PASSPHRASE, version: 10, ecc: 'M', kdfId: KDF_IDS.ARGON2ID_V1 });
  assert.equal(base45Decode(frames[0])[4], KDF_IDS.ARGON2ID_V1);
  const receiver = new ReceiverSession();
  // The passphrase then has to be typed the way it was on the sending screen.
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  const items = [];
  for (const index of shuffled(frames.map((_, i) => i), 5)) {
    const item = await receiver.ingestText(frames[index]);
    if (item) items.push(item);
  }
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].bytes, bytes);
  assert.equal(log.of('error').length, 0);
  receiver.dispose();

  // Typed in another case, it is a wrong passphrase for those frames, and is reported as one.
  const other = new ReceiverSession();
  other.setPassphrase(PASSPHRASE.toUpperCase());
  const otherLog = listen(other);
  for (let attempt = 0; attempt < LIMITS.rejectionThreshold; attempt += 1) await other.ingestText(frames[0]);
  assert.equal(otherLog.of('passphrase-rejected').length, 1);
  assert.equal(otherLog.of('complete').length, 0);
  other.dispose();

  // A current frame that claims the other id is not the frame it claims to be: the receiver
  // derives again for that id, refuses the frame, and still takes the real one after it.
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: randomBytes(700), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const mixed = new ReceiverSession();
  mixed.setPassphrase(PASSPHRASE);
  const mixedLog = listen(mixed);
  await feed(mixed, session, 0);
  const relabelled = base45Decode(await session.frameText(1));
  relabelled[4] = KDF_IDS.ARGON2ID_V1;
  assert.equal(await mixed.ingestText(base45Encode(relabelled)), null);
  assert.equal(mixed.snapshot()[0].receivedDataFrames, 0);
  const [item] = await feedAll(mixed, session);
  assert.equal(item.sha256, session.hashHex);
  assert.equal(mixedLog.of('error').length, 0);
  session.dispose();
  mixed.dispose();
});

test('a transfer with no passphrase needs none to be read, and is only sent when asked for', async () => {
  const bytes = utf8Encode(WALLET_TEXT);
  const base = { kind: KIND.TEXT, bytes, version: 20, ecc: 'M' };
  // Not asked for: a missing passphrase is an error, as it always was.
  await assert.rejects(SenderSession.create({ ...base }), TypeError);
  await assert.rejects(SenderSession.create({ ...base, passphrase: null }), TypeError);
  await assert.rejects(SenderSession.create({ ...base, allowWeakPassphrase: true }), TypeError);

  const session = await SenderSession.create({ ...base, allowUnencrypted: true });
  assert.equal(session.encrypted, false);
  assert.equal(session.kdfId, KDF_IDS.NONE);
  const raw = base45Decode(await session.frameText(0));
  assert.equal(raw[4], KDF_IDS.NONE, 'the frame says that it is not encrypted');
  assert.equal(raw.length, frameCapacity(20, 'M').frameBytes);
  assert.deepEqual([...raw.subarray(21, 25)], [0, 0, 0, 0], 'the nonce is the frame index, in the clear');
  // The content is there for anyone to read: after the manifest's fixed 51 bytes, as plain UTF-8.
  assert.equal(utf8Decode(raw.subarray(HEADER_LEN + 51, HEADER_LEN + 51 + bytes.length)), WALLET_TEXT);
  assert.ok(!raw.subarray(HEADER_LEN + 51 + bytes.length).some(Boolean), 'and zero padding follows it');

  // Read by a receiver with no passphrase at all, and by one holding some other passphrase.
  for (const typed of [null, OTHER_PASSPHRASE]) {
    const receiver = new ReceiverSession();
    if (typed) receiver.setPassphrase(typed);
    const log = listen(receiver);
    const [item] = await feedAll(receiver, session);
    assert.deepEqual(item.bytes, bytes);
    assert.equal(item.encrypted, false, 'the receiver is told that nothing protected it');
    assert.equal(item.sha256, session.hashHex);
    assert.deepEqual(log.of('passphrase-required'), []);
    assert.deepEqual(log.of('passphrase-rejected'), []);
    assert.deepEqual(log.of('error'), []);
    assert.equal(receiver.snapshot()[0].authenticated, false);
    receiver.dispose();
  }
  session.dispose();

  // An encrypted transfer is still reported as one.
  const locked = await SenderSession.create({ ...base, passphrase: PASSPHRASE });
  assert.equal(locked.encrypted, true);
  assert.equal(locked.kdfId, KDF_ID);
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const [item] = await feedAll(receiver, locked);
  assert.equal(item.encrypted, true);
  assert.equal(receiver.snapshot()[0].authenticated, true);
  locked.dispose();
  receiver.dispose();
});

test('without a tag to carry, every frame holds that much more, and every QR setting carries the same file', async () => {
  const bytes = randomBytes(5000);
  const name = 'report.bin';
  const encrypted = await SenderSession.create({ kind: KIND.FILE, name, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const clear = await SenderSession.create({ kind: KIND.FILE, name, bytes, version: 20, ecc: 'M', allowUnencrypted: true });
  const manifestRoom = manifestPlaintextLength(encodeName(name, 200).length, 0);
  assert.equal(encrypted.chunkSize, frameCapacity(20, 'M').plaintextBytes - manifestRoom);
  assert.equal(clear.chunkSize, encrypted.chunkSize + TAG_LEN);
  assert.ok(clear.count <= encrypted.count);
  // Built again, as it is on every loop of the sending screen, a frame is the same bytes.
  assert.deepEqual(await clear.frameBytes(0), await clear.frameBytes(0));
  assert.equal((await clear.frameText(0)).length, (await encrypted.frameText(0)).length, 'the same code, either way');

  // The manifest needs room for its fixed bytes, a name and a first chunk. With a key behind it the
  // smallest QR size has none left at the two highest error-correction levels; without one it
  // gains the higher of the two (the name is cut short to make room), and only H stays too small.
  const incompatible = new Set(['xs-H']);
  for (const preset of SIZE_PRESETS) {
    for (const ecc of ECC_LEVELS) {
      const made = SenderSession.create({ kind: KIND.FILE, name, bytes, version: preset.version, ecc, allowUnencrypted: true });
      if (incompatible.has(`${preset.id}-${ecc}`)) {
        await assert.rejects(made, (e) => e.code === 'FRAME_TOO_SMALL');
        continue;
      }
      const session = await made;
      assert.equal(session.chunkSize, frameCapacity(preset.version, ecc, { encrypted: false }).plaintextBytes - manifestPlaintextLength(session.nameBytes.length, 0));
      const receiver = new ReceiverSession();
      const log = listen(receiver);
      const [item] = await feedAll(receiver, session);
      assert.deepEqual(item.bytes, bytes, `v${preset.version}-${ecc}`);
      assert.equal(item.name, utf8Decode(session.nameBytes));
      assert.equal(item.encrypted, false);
      assert.deepEqual(log.of('error'), []);
      session.dispose();
      receiver.dispose();
    }
  }
  encrypted.dispose();
  clear.dispose();
});

test('an unencrypted frame that does not hold together is dropped, and spoils nothing', async () => {
  const bytes = randomBytes(3000);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, version: 20, ecc: 'M', allowUnencrypted: true });
  const frameBytes = frameCapacity(20, 'M').frameBytes;
  const room = frameCapacity(20, 'M', { encrypted: false }).plaintextBytes;
  const salt = base45Decode(await session.frameText(0)).subarray(5, 21);
  const forge = (salt, plain, index) =>
    base45Encode(buildFrame(buildHeader(salt, plainNonceForIndex(index), KDF_IDS.NONE), plain, frameBytes));
  const strayManifest = encodeManifest({ count: 1, kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: MAX_PLAINTEXT_BYTES + 1, hash: randomBytes(32), lead: new Uint8Array(8), plaintextLength: room });
  const misplaced = encodeManifest({ count: 2, kind: KIND.TEXT, nameBytes: new Uint8Array(0), size: 8, hash: randomBytes(32), lead: new Uint8Array(8), plaintextLength: room });
  misplaced[0] = 1; // a manifest that claims to be frame 1
  const padded = encodeData({ index: 1, count: session.count, chunk: randomBytes(100), plaintextLength: room });
  padded[room - 1] = 1; // padding that is not zero
  const oversized = encodeData({ index: 1, count: session.count, chunk: randomBytes(100), plaintextLength: room });
  oversized[5] = 0xff; // a chunk longer than the frame
  oversized[6] = 0xff;
  const forged = [
    forge(salt, randomBytes(room), 1), // noise where the plaintext should be
    forge(salt, encodeData({ index: 1, count: session.count + 1, chunk: randomBytes(100), plaintextLength: room }), 1), // another frame count
    forge(salt, strayManifest, 0), // more than the receiver will hold
    forge(salt, misplaced, 1),
    forge(salt, padded, 1),
    forge(salt, oversized, 1),
  ];

  const receiver = new ReceiverSession();
  const log = listen(receiver);
  // Half of the real transfer is in. Each forged frame leaves it exactly as it was.
  await feed(receiver, session, 0);
  const before = receiver.snapshot()[0];
  for (const text of forged) {
    assert.equal(await receiver.ingestText(text), null);
    const now = receiver.snapshot()[0];
    assert.equal(now.state, before.state);
    assert.equal(now.receivedDataFrames, before.receivedDataFrames);
  }
  assert.equal(log.of('notice').filter((e) => e.payload.code === 'malformed-frame').length, forged.length, 'each one is reported');
  assert.deepEqual(log.of('error'), [], 'and none of them is a failed transfer');

  // The same manifest under a salt of its own opens a transfer that is still open to the real thing.
  const straySalt = randomBytes(16);
  assert.equal(await receiver.ingestText(forge(straySalt, strayManifest, 0)), null);
  assert.equal(receiver.snapshot().length, 2);
  assert.ok(receiver.snapshot().every((t) => t.state !== TRANSFER_STATE.FAILED));
  assert.deepEqual(log.of('error'), []);

  // The real frames still complete the real transfer.
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(item.encrypted, false);
  session.dispose();
  receiver.dispose();
});

test('an authenticated frame fixes the kind of its transfer', async () => {
  const bytes = randomBytes(1500);
  const frameBytes = frameCapacity(20, 'M').frameBytes;
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const salt = base45Decode(await session.frameText(0)).subarray(5, 21);

  // An encrypted transfer in progress: one of its frames relabelled as unencrypted is left alone,
  // not read as plaintext.
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  await feed(receiver, session, 0);
  assert.equal(receiver.snapshot()[0].authenticated, true);
  const relabelled = base45Decode(await session.frameText(1));
  relabelled[4] = KDF_IDS.NONE;
  assert.equal(await receiver.ingestText(base45Encode(relabelled)), null);
  assert.equal(receiver.snapshot()[0].receivedDataFrames, 0, 'nothing of it was taken');
  assert.deepEqual(log.of('notice'), [], 'it was not even read');
  const [item] = await feedAll(receiver, session);
  assert.deepEqual(item.bytes, bytes);
  assert.equal(item.encrypted, true);
  assert.deepEqual(log.of('error'), []);
  receiver.dispose();

  // Unencrypted data shown under the salt of an encrypted transfer, before that transfer's first
  // frame: taken at face value for the moment, and forgotten the moment the real frame opens.
  const early = new ReceiverSession();
  early.setPassphrase(PASSPHRASE);
  const earlyLog = listen(early);
  const room = frameCapacity(20, 'M', { encrypted: false }).plaintextBytes;
  const forged = base45Encode(
    buildFrame(
      buildHeader(salt, plainNonceForIndex(1), KDF_IDS.NONE),
      encodeData({ index: 1, count: session.count, chunk: randomBytes(100), plaintextLength: room }),
      frameBytes,
    ),
  );
  assert.equal(await early.ingestText(forged), null);
  assert.equal(early.snapshot()[0].receivedDataFrames, 1);
  const [real] = await feedAll(early, session);
  assert.deepEqual(real.bytes, bytes, 'the authenticated frames take the transfer over');
  assert.equal(real.encrypted, true);
  assert.deepEqual(earlyLog.of('error'), []);
  assert.deepEqual(earlyLog.of('passphrase-rejected'), []);
  early.dispose();

  // Encrypted frames shown under the salt of an unencrypted transfer cannot hold it up.
  const plain = await SenderSession.create({ kind: KIND.TEXT, bytes, version: 20, ecc: 'M', allowUnencrypted: true });
  const plainHeader = base45Decode(await plain.frameText(0));
  const open = new ReceiverSession();
  open.setPassphrase(OTHER_PASSPHRASE);
  const openLog = listen(open);
  for (let attempt = 0; attempt < LIMITS.rejectionThreshold; attempt += 1) {
    const noise = base45Encode(
      buildFrame(
        buildHeader(plainHeader.subarray(5, 21), plainHeader.subarray(21, 25), KDF_IDS.ARGON2ID_V2),
        randomBytes(frameBytes - HEADER_LEN),
        frameBytes,
      ),
    );
    assert.equal(await open.ingestText(noise), null);
  }
  assert.equal(openLog.of('passphrase-rejected').length, 1, 'said once, as for any wrong passphrase');
  const [still] = await feedAll(open, plain);
  assert.deepEqual(still.bytes, bytes);
  assert.equal(still.encrypted, false);
  assert.deepEqual(openLog.of('error'), []);
  plain.dispose();
  open.dispose();
  session.dispose();
});

test('a forged unencrypted frame shown before an encrypted transfer\'s first frame does not make it fail', async () => {
  // Whoever photographed the codes knows their salt, and from watching a cycle how many there
  // are, but not which of them is the manifest nor anything inside them. Shown ahead of the
  // transfer's own first frame, a frame in the clear is read for the moment, and nothing it
  // stored is held against the frames that are real.
  const frameBytes = frameCapacity(20, 'M').frameBytes;
  const room = frameCapacity(20, 'M', { encrypted: false }).plaintextBytes;
  const forge = (salt, plain, index) =>
    base45Encode(buildFrame(buildHeader(salt, plainNonceForIndex(index), KDF_IDS.NONE), plain, frameBytes));

  /** The forged frame first, then every real frame once: only the real transfer arrives. */
  const receive = async (session, bytes, forged) => {
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    assert.equal(await receiver.ingestText(forged), null);
    const [taken] = receiver.snapshot();
    assert.equal(taken.authenticated, false);
    assert.ok(taken.hasManifest || taken.receivedDataFrames > 0, 'the forged frame was read, for the moment');
    const items = await feedAll(receiver, session);
    assert.equal(items.length, 1, 'the real frames arrive as if it had never been shown');
    assert.deepEqual(items[0].bytes, bytes);
    assert.equal(items[0].encrypted, true);
    assert.deepEqual(log.of('error'), [], 'and nothing of it is held against them');
    assert.deepEqual(log.of('passphrase-rejected'), []);
    // Over and done with: a plain frame of its salt is paid no attention.
    assert.equal(await receiver.ingestText(forged), null);
    assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.COMPLETE);
    receiver.dispose();
  };

  // A transfer of one frame, met by a forged frame that claims the transfer has two.
  const shortBytes = utf8Encode(WALLET_TEXT);
  const short = await SenderSession.create({ kind: KIND.TEXT, bytes: shortBytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(short.count, 1);
  const shortSalt = base45Decode(await short.frameText(0)).subarray(5, 21);
  await receive(short, shortBytes, forge(shortSalt, encodeData({ index: 1, count: 2, chunk: randomBytes(100), plaintextLength: room }), 1));
  short.dispose();

  // A transfer of several frames, met by a forged manifest that claims the right count: the
  // real manifest, shown right after, must not be taken for one that is already there.
  const longBytes = randomBytes(1500);
  const long = await SenderSession.create({ kind: KIND.TEXT, bytes: longBytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.ok(long.count > 1);
  const longSalt = base45Decode(await long.frameText(0)).subarray(5, 21);
  const standIn = encodeManifest({
    count: long.count,
    kind: KIND.TEXT,
    nameBytes: new Uint8Array(0),
    size: 300,
    hash: randomBytes(32),
    lead: randomBytes(100),
    plaintextLength: room,
  });
  await receive(long, longBytes, forge(longSalt, standIn, 0));
  long.dispose();
});

test('a forged clear transfer that is already over does not keep the real frames out', async () => {
  // One forged frame in the clear is a transfer all by itself. Arrived or failed, it used to be
  // over for its salt for the rest of the session, and every real frame of that salt was ignored.
  const bytes = utf8Encode(WALLET_TEXT);
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes, passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  assert.equal(session.count, 1, 'the real transfer is one frame, as a forged one can be');
  const frameBytes = frameCapacity(20, 'M').frameBytes;
  const room = frameCapacity(20, 'M', { encrypted: false }).plaintextBytes;
  const salt = base45Decode(await session.frameText(0)).subarray(5, 21);
  const standIn = 'forged stand-in content, by whoever photographed the codes';
  const forge = (hash) =>
    base45Encode(
      buildFrame(
        buildHeader(salt, plainNonceForIndex(0), KDF_IDS.NONE),
        encodeManifest({
          count: 1,
          kind: KIND.TEXT,
          nameBytes: new Uint8Array(0),
          size: utf8Encode(standIn).length,
          hash,
          lead: utf8Encode(standIn),
          plaintextLength: room,
        }),
        frameBytes,
      ),
    );
  const arrived = forge(await sha256(utf8Encode(standIn)));
  const failed = forge(randomBytes(32)); // its content does not match the hash it claims

  const receive = async (forged, outcome, failures) => {
    const receiver = new ReceiverSession();
    receiver.setPassphrase(PASSPHRASE);
    const log = listen(receiver);
    const clear = await receiver.ingestText(forged);
    assert.equal(receiver.snapshot()[0].state, outcome);
    assert.deepEqual(log.of('error').map((e) => e.payload.code), failures, 'the forgery is received as what it claims to be, or fails');
    const deliveries = outcome === TRANSFER_STATE.COMPLETE ? 1 : 0;
    assert.equal(log.of('complete').length, deliveries);
    if (clear) {
      assert.equal(clear.encrypted, false);
      assert.equal(utf8Decode(clear.bytes), standIn);
    }
    // The real frame of the same salt takes the transfer over.
    const [real] = await feedAll(receiver, session);
    assert.deepEqual(real.bytes, bytes, 'and the real transfer arrives all the same');
    assert.equal(real.encrypted, true);
    assert.equal(receiver.snapshot()[0].state, TRANSFER_STATE.COMPLETE);
    assert.equal(receiver.snapshot()[0].error, null);
    assert.equal(await receiver.ingestText(forged), null, 'the forged frame is paid no more attention');
    assert.equal(log.of('complete').length, deliveries + 1, 'each transfer is delivered once');
    receiver.dispose();
  };
  await receive(arrived, TRANSFER_STATE.COMPLETE, []);
  await receive(failed, TRANSFER_STATE.FAILED, ['hash-mismatch']);
  session.dispose();
});

test('nothing authenticates an unencrypted frame: the checksum is all there is', async () => {
  const original = utf8Encode('收款地址 bc1qxy2gdyedcjh09qwe');
  const { frames } = await manualFrames({ bytes: original, version: 10, ecc: 'M', kdfId: KDF_IDS.NONE });
  const receiver = new ReceiverSession();
  const log = listen(receiver);
  // One byte of the text changed, with the checksum left as it was: the transfer is refused.
  const changed = base45Decode(frames[0]);
  changed[HEADER_LEN + 51 + 8] ^= 0x01;
  assert.equal(await receiver.ingestText(base45Encode(changed)), null);
  assert.deepEqual(log.of('error').map((e) => e.payload.code), ['hash-mismatch']);
  assert.deepEqual(log.of('complete'), []);
  // Replaced whole, checksum included: it is received as what it claims to be. Nothing can tell
  // a forged frame from a real one, because no secret went into either.
  const forged = await manualFrames({ bytes: utf8Encode('收款地址 bc1qxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'), version: 10, ecc: 'M', kdfId: KDF_IDS.NONE, saltHex: 'ff'.repeat(16) });
  const [item] = [await receiver.ingestText(forged.frames[0])];
  assert.equal(utf8Decode(item.bytes), '收款地址 bc1qxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
  assert.equal(item.encrypted, false);
  receiver.dispose();
});

test('a whole unencrypted frame, built from the specification alone, is received', async () => {
  // The vector of the security documentation: nothing in it but the layout.
  const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const content = Buffer.from('interop test vector', 'utf8');
  const contentHash = '893172dfdcad692fac4bece098717fc451d4da2e054b694bc8e64f0c67361336';

  /** The header (magic, `version`, no key, salt, the nonce of frame 0 which is the index 0) and the manifest's plaintext, padded with zeros. */
  const build = (version) => {
    const header = Buffer.concat([Buffer.from([0x51, 0x54, 0x58, version, 0x00]), salt, Buffer.alloc(4)]);
    const plain = Buffer.alloc(207 - 25);
    plain.writeUInt16BE(1, 2); // one frame
    plain[5] = 1; // text
    plain.writeBigUInt64BE(BigInt(content.length), 7);
    plain[15] = 1; // SHA-256
    plain[16] = 32;
    createHash('sha256').update(content).digest().copy(plain, 17);
    plain.writeUInt16BE(content.length, 49);
    content.copy(plain, 51);
    return Buffer.concat([header, plain]);
  };

  // Pinned: the frame byte for byte, by its checksum, so that another implementation can be held to it.
  const frame = build(1);
  assert.equal(frame.length, 207);
  assert.equal(createHash('sha256').update(frame).digest('hex'), '262e6f2cadd684c7e19cd67956905ea30b9c595cd9416856cb35dfe6577adeee');
  assert.equal(frame.subarray(HEADER_LEN + 51).toString('utf8').replace(/\0+$/, ''), 'interop test vector');
  const current = build(2);
  assert.equal(createHash('sha256').update(current).digest('hex'), '58936e5f51aa3e6f512c3938e3c071f64e86572892aebcf3ccb3d75bc6ab71f5');

  // The other test sender builds the same frames, and a receiver with no passphrase takes them.
  for (const [protocolVersion, expected] of [[1, frame], [2, current]]) {
    const { frames } = await manualFrames({ bytes: new Uint8Array(content), version: 10, ecc: 'M', kdfId: KDF_IDS.NONE, protocolVersion });
    assert.equal(frames[0], base45Encode(new Uint8Array(expected)), `version ${protocolVersion}`);
    const receiver = new ReceiverSession();
    const log = listen(receiver);
    const item = await receiver.ingestText(frames[0]);
    assert.equal(utf8Decode(item.bytes), 'interop test vector');
    assert.equal(item.sha256, contentHash);
    assert.equal(item.encrypted, false);
    assert.equal(item.legacyCheck, protocolVersion === 1);
    assert.equal(item.fingerprint, protocolVersion === 1 ? contentHash : 'f702bd830a60c09dcc29fc6b6631e9d13724114e575af49433269ea55dfe9a23');
    assert.deepEqual(log.of('error'), []);
    receiver.dispose();
  }

  // The same content, encrypted under the same salt: a different frame, with the same content hash.
  const sealed = await manualFrames({ bytes: new Uint8Array(content), passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  assert.equal(sealed.frames.length, 1);
  const sealedRaw = base45Decode(sealed.frames[0]);
  assert.equal(sealedRaw[3], 0x02, 'an encrypted frame goes out as version 2 as well');
  assert.equal(sealedRaw[4], KDF_ID);
  assert.equal(sealedRaw.length, frame.length);
  assert.deepEqual([...sealedRaw.subarray(5, 21)], [...salt]);
  assert.equal(sealed.hashHex, contentHash);
  assert.notDeepEqual(sealedRaw.subarray(HEADER_LEN), current.subarray(HEADER_LEN));
});

test('sender session is single-use after dispose', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('hello'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const text = await session.frameText(0);
  session.dispose();
  await assert.rejects(session.frameText(0), /disposed/);
  await assert.rejects(session.frameText(5), /disposed/);
  assert.ok(text.length > 100);
});

test('receiver rejects what the frame parser flags as a different protocol', async () => {
  const session = await SenderSession.create({ kind: KIND.TEXT, bytes: utf8Encode('hello'), passphrase: PASSPHRASE, version: 20, ecc: 'M' });
  const raw = base45Decode(await session.frameText(0));
  const receiver = new ReceiverSession();
  receiver.setPassphrase(PASSPHRASE);
  const log = listen(receiver);
  for (const [offset, value] of [[3, 0x03], [4, 0x03]]) {
    const copy = raw.slice();
    copy[offset] = value;
    await receiver.ingestText(base45Encode(copy));
  }
  assert.deepEqual(log.of('notice').map((e) => e.payload.code), ['unsupported-version', 'unsupported-kdf']);
  assert.equal(receiver.snapshot().length, 0);
  session.dispose();
  receiver.dispose();
});

test('the clear part of a frame leaks nothing about the content', async () => {
  const secret = 'interop-check 秘密内容';
  const { frames, saltHex } = await manualFrames({ kind: KIND.FILE, name: '秘密文件.bin', bytes: utf8Encode(secret), passphrase: PASSPHRASE, version: 10, ecc: 'M' });
  assert.equal(saltHex, DEFAULT_SALT);
  assert.equal(frames.length, 1);
  const raw = base45Decode(frames[0]);
  assert.deepEqual([...raw.subarray(0, 3)], [0x51, 0x54, 0x58]);
  assert.equal(raw.length, frameCapacity(10, 'M').frameBytes);
  // Everything after the 25-byte header should look like noise.
  const body = raw.subarray(HEADER_LEN);
  const counts = new Map();
  for (const b of body) counts.set(b, (counts.get(b) ?? 0) + 1);
  const distinct = [...counts.keys()];
  assert.ok(distinct.length > body.length / 4, `only ${distinct.length} distinct byte values in ${body.length} bytes`);
  const latin = new TextDecoder('latin1').decode(raw);
  for (const needle of ['interop', 'check', '.bin', 'secret']) assert.ok(!latin.includes(needle), needle);
  assert.ok(!frames[0].includes('BIN'), 'the file name is not visible in the QR text');
});

test('the frames do not show the size of the content or the position of a frame', async () => {
  const capacity = frameCapacity(20, 'M');
  const options = { kind: KIND.TEXT, passphrase: PASSPHRASE, version: 20, ecc: 'M', saltHex: DEFAULT_SALT };
  const room = capacity.plaintextBytes - 51; // what one frame leaves for the content

  // One byte, or a frame that is almost full: the QR code is filled exactly the same way,
  // and with the same salt the clear part of both frames is identical.
  const tiny = await manualFrames({ ...options, bytes: new Uint8Array(1) });
  const nearlyFull = await manualFrames({ ...options, bytes: randomBytes(room) });
  assert.equal(tiny.frames.length, 1);
  assert.equal(nearlyFull.frames.length, 1);
  assert.equal(base45Decode(tiny.frames[0]).length, base45Decode(nearlyFull.frames[0]).length);
  assert.deepEqual(base45Decode(tiny.frames[0]).subarray(0, HEADER_LEN), base45Decode(nearlyFull.frames[0]).subarray(0, HEADER_LEN));

  // Several frames: all as long as the QR code, the last one too, which holds a short chunk.
  const many = await manualFrames({ ...options, bytes: randomBytes(room + 300) });
  assert.equal(many.frames.length, 2);
  assert.equal(base45Decode(many.frames[1]).length, base45Decode(many.frames[0]).length);

  // The nonce is not the frame index: the sender uses the transfer's mask to scramble it,
  // and neighbouring frames end up far apart.
  const nonceWord = (frame) => {
    const nonce = base45Decode(frame).subarray(21, 25);
    return new DataView(nonce.buffer, nonce.byteOffset, nonce.byteLength).getUint32(0);
  };
  many.frames.forEach((frame, i) => assert.deepEqual(base45Decode(frame).subarray(21, 25), nonceForIndex(i, many.nonceMask)));
  const first = nonceWord(many.frames[0]);
  const second = nonceWord(many.frames[1]);
  assert.notDeepEqual([first, second], [0, 1]);
  assert.ok(Math.abs(first - second) > 0x1000000, `frames 0 and 1 have nonces ${first} and ${second}`);
  // Another transfer has another salt, and with it another mask: its first frame is numbered elsewhere.
  const elsewhere = await manualFrames({ ...options, saltHex: 'ff'.repeat(16), bytes: new Uint8Array(1) });
  assert.notEqual(nonceWord(elsewhere.frames[0]), first);
});
