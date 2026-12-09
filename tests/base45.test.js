import assert from 'node:assert/strict';
import { test } from 'node:test';

import { base45Decode, base45Encode, base45EncodedLength, base45MaxBytes } from '../web/assets/js/util/base45.js';
import { randomBytes } from '../web/assets/js/util/bytes.js';

const encoder = new TextEncoder();
const bytes = (s) => encoder.encode(s);

test('RFC 9285 encoding examples', () => {
  assert.equal(base45Encode(bytes('AB')), 'BB8');
  assert.equal(base45Encode(bytes('Hello!!')), '%69 VD92EX0');
  assert.equal(base45Encode(bytes('base-45')), 'UJCLQE7W581');
});

test('RFC 9285 decoding example', () => {
  assert.equal(new TextDecoder().decode(base45Decode('QED8WEX0')), 'ietf!');
});

test('round-trips every byte value and length', () => {
  for (let n = 0; n <= 600; n += 1) {
    const input = randomBytes(n);
    const text = base45Encode(input);
    assert.equal(text.length, base45EncodedLength(n));
    if (n === 0) assert.equal(text, ''); // nothing to decode: base45Decode('') is null
    else assert.deepEqual(base45Decode(text), input);
  }
});

test('covers the full 16-bit range including 0xffff', () => {
  const input = Uint8Array.from([0, 0, 255, 255, 0, 255, 255, 0, 128]);
  assert.deepEqual(base45Decode(base45Encode(input)), input);
});

test('uses only the 45 QR alphanumeric characters', () => {
  const allowed = new Set('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:');
  for (let round = 0; round < 50; round += 1) {
    const text = base45Encode(randomBytes(2260));
    for (const ch of text) assert.ok(allowed.has(ch), `unexpected character ${JSON.stringify(ch)}`);
  }
});

test('a frame that starts with the magic never starts or ends with a space', () => {
  for (let round = 0; round < 2000; round += 1) {
    const text = base45Encode(concat('QTX', randomBytes(1 + randomBytes(1)[0])));
    assert.equal(text.slice(0, 3), 'UCA'); // Base45 of the fixed magic bytes 51 54 58
    assert.notEqual(text[0], ' ');
    assert.notEqual(text[text.length - 1], ' ');
  }
});

test('rejects malformed text instead of reinterpreting it', () => {
  assert.equal(base45Decode(''), null); // empty
  assert.equal(base45Decode('A'), null); // length 1 mod 3
  assert.equal(base45Decode('AAAA'), null); // length 4 mod 3
  assert.equal(base45Decode('aBC'), null); // lowercase is not in the alphabet
  assert.equal(base45Decode('A=C'), null); // '=' is not in the alphabet
  assert.equal(base45Decode('AB\u00e9'), null); // non-ASCII
  assert.equal(base45Decode('\u00e9AB'), null);
  assert.equal(base45Decode(' A'), null); // leading space
  assert.equal(base45Decode('A '), null); // trailing pair: 10 + 36 * 45 > 255
  assert.equal(base45Decode('ZZZ'), null); // 44 + 44 * 45 + 44 * 2025 > 0xffff
  assert.equal(base45Decode('::'), null); // 44 + 44 * 45 > 255
  assert.equal(base45Decode('https://example.com'), null);
});

test('length helpers agree with the encoder', () => {
  for (let chars = 3; chars <= 3400; chars += 1) {
    const n = base45MaxBytes(chars);
    assert.ok(base45EncodedLength(n) <= chars, `${n} bytes do not fit in ${chars} chars`);
    assert.ok(base45EncodedLength(n + 1) > chars, `${n + 1} bytes should not fit in ${chars} chars`);
  }
});

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    if (typeof p === 'string') out.set(bytes(p), o);
    else out.set(p, o);
    o += p.length;
  }
  return out;
}
