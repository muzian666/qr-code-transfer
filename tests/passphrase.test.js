import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MIN_BITS,
  MIN_LENGTH,
  estimateStrength,
  generatePassphrase,
  isGeneratedPassphrase,
  normalizePassphrase,
} from '../web/assets/js/protocol/passphrase.js';

// Values used below are policy test inputs, not credentials for anything.
const GENERATED = /^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3}$/;

test('normalisation folds full-width input and trims, so both ends agree', () => {
  assert.equal(normalizePassphrase('  Ａｂｃ１２３  '), 'Abc123');
  assert.equal(normalizePassphrase('abc123\u3000'), 'abc123'); // full-width space
  assert.equal(normalizePassphrase('a  b'), 'a  b'); // inner spaces are kept
  assert.equal(normalizePassphrase('口令 测试'), '口令 测试');
  assert.equal(normalizePassphrase(''), '');
});

test('the generator produces well-formed one-time codes', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i += 1) {
    const pw = generatePassphrase();
    assert.match(pw, GENERATED);
    assert.equal(pw.length, 19);
    assert.equal(isGeneratedPassphrase(pw), true);
    assert.ok(!/[01ILO]/.test(pw), 'no symbols that are easy to misread');
    seen.add(pw);
  }
  assert.equal(seen.size, 300, 'no collisions in 300 draws');
  assert.equal(isGeneratedPassphrase('ABCD-EFGH-JKMN-PQRS-T'), false); // four groups only
});

test('a generated code is accepted and rated about 79 bits', () => {
  const { bits, acceptable, score } = estimateStrength(generatePassphrase());
  assert.equal(acceptable, true);
  assert.equal(score, 4);
  assert.ok(bits > 79 && bits < 80);
});

test('empty and short passphrases are refused', () => {
  assert.match(estimateStrength('').issue, /请设置/);
  for (const pw of ['a', 'abcdefg', '1234567', 'A1!']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.match(result.issue, /至少/);
  }
});

test('common passphrases are refused whatever their length', () => {
  for (const pw of ['12345678', '123456789', 'password1', 'Password', 'qwerty123', 'iloveyou1', 'abcd1234', 'admin123', 'welcome1']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.match(result.issue, /常见/);
  }
});

test('low-entropy structure is refused', () => {
  for (const pw of ['aaaaaaaa', '11111111', '1234567890', 'abcdefgh', 'ABCDEFGH', 'qwertyui', 'asdfghjk', 'abcabcabc', 'abc-abc-abc-', 'zzzzzzzzzzzzzzzz', 'qwertyuiop']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.ok(result.bits < MIN_BITS, `${pw}: ${result.bits}`);
  }
  // One more character of a single class crosses the floor.
  assert.equal(estimateStrength('qwertyuiopa').acceptable, true);
});

test('mixed passphrases of reasonable length are accepted', () => {
  for (const pw of ['unit-test pass phrase', 'TradeDesk-2026-qx', '口令用于单元测试abc', 'k9$mQz2Lpw', 'trading-floor-9271']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, true, `${pw}: ${result.issue}`);
    assert.ok(result.bits >= MIN_BITS);
  }
});

test('scores and labels are monotonic in strength', () => {
  assert.equal(estimateStrength('').score, 0);
  assert.equal(estimateStrength('12345678').score, 1);
  assert.ok(estimateStrength('abcdefgh12').score <= 2);
  assert.ok(estimateStrength('TradeDesk-2026-qx').score >= 3);
  assert.equal(estimateStrength(generatePassphrase()).label, '极强');
});

test('policy constants', () => {
  assert.equal(MIN_LENGTH, 8);
  assert.equal(MIN_BITS, 48);
});
