import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MIN_BITS,
  MIN_LENGTH,
  SYMBOLS_ONLY_ISSUE,
  estimateStrength,
  generatePassphrase,
  isGeneratedPassphrase,
  normalizePassphrase,
  normalizePassphraseLegacy,
} from '../web/assets/js/protocol/passphrase.js';
import { setLang, t } from '../web/assets/js/ui/i18n.js';

// The complaints and labels below are asserted in their Chinese words.
setLang('zh');

/** What the interface would show about a passphrase. */
const issueText = (result) => (result.issue ? t(result.issue.key, result.issue.params) : '');

// Values used below are policy test inputs, not credentials for anything.
const GENERATED = /^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/;

test('case, spaces and symbols are ignored, so both ends agree however the passphrase is typed', () => {
  assert.equal(normalizePassphrase('MpFx-EkB3-VbW5-5hjX'), 'MPFXEKB3VBW55HJX');
  assert.equal(normalizePassphrase('mpfx ekb3 vbw5 5hjx'), 'MPFXEKB3VBW55HJX');
  assert.equal(normalizePassphrase('mpfxekb3vbw55hjx'), 'MPFXEKB3VBW55HJX');
  assert.equal(normalizePassphrase('  Ａｂｃ１２３  '), 'ABC123'); // full-width letters and digits
  assert.equal(normalizePassphrase('口令 测试'), '口令测试');
  assert.equal(normalizePassphrase('a_b.c/d\\e'), 'ABCDE');
  assert.equal(normalizePassphrase('trading-floor-9271'), 'TRADINGFLOOR9271');
  // Only letters and digits are kept: emoji, punctuation and whitespace all go.
  assert.equal(normalizePassphrase('⭐交易✔'), '交易');
  assert.equal(normalizePassphrase(''), '');
  assert.equal(normalizePassphrase('  ----  '), '');
  // Whatever is dropped carried no secrecy, so the canonical form is stable.
  assert.equal(normalizePassphrase(normalizePassphrase('MpFx-EkB3-VbW5-5hjx')), 'MPFXEKB3VBW55HJX');
});

test('the first version kept the passphrase as it was typed, and that form is still available', () => {
  assert.equal(normalizePassphraseLegacy('  Ａｂｃ１２３  '), 'Ａｂｃ１２３'.normalize('NFKC'));
  assert.equal(normalizePassphraseLegacy('a  b'), 'a  b'); // inner spaces are kept
  assert.equal(normalizePassphraseLegacy('mpfx-ekb3-vbw5-5hjx'), 'mpfx-ekb3-vbw5-5hjx');
  assert.equal(normalizePassphraseLegacy('   '), '');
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
  assert.equal(isGeneratedPassphrase('ABCD-EFGHJKMN-PQRS'), true); // the same code without one dash
});

test('a generated code is accepted and rated about 79 bits, however it is typed', () => {
  for (const pw of [generatePassphrase(), 'MPFX-EKB3-VBW5-5HJX', 'mpfx ekb3 vbw5 5hjx', 'mpfxekb3vbw55hjx']) {
    const { bits, acceptable, score } = estimateStrength(pw);
    assert.equal(acceptable, true, pw);
    assert.equal(score, 4, pw);
    assert.ok(bits > 79 && bits < 80, `${pw}: ${bits}`);
  }
});

test('sixteen symbols of the generator alphabet are only a one-time code without any structure', () => {
  // All the same, or one block repeated: the shape of a generated code, but among the weakest passphrases there are.
  for (const pw of ['AAAAAAAAAAAAAAAA', 'AAAA-AAAA-AAAA-AAAA', 'ABCDABCDABCDABCD', 'ABCD-ABCD-ABCD-ABCD', 'ABCDEFGHJKMNPQRS']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, `${pw}: ${result.bits} bits`);
    assert.ok(result.bits < MIN_BITS, `${pw}: ${result.bits}`);
  }
});

test('short passphrases are weak, and so is anything made of symbols only', () => {
  assert.match(issueText(estimateStrength('')), /请设置/);
  assert.match(issueText(estimateStrength('   ')), /请设置/);
  for (const pw of ['----', ' ... ', '⭐⭐']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.equal(result.issue, SYMBOLS_ONLY_ISSUE);
    assert.equal(result.bits, 0);
  }
  for (const pw of ['a', 'abcdefg', '1234567', 'A1!', '1234', '12345678']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.match(issueText(result), /偏短|常见/);
  }
  // Seven letters and digits are short; from eight on it is the estimate that decides.
  assert.match(issueText(estimateStrength('k7mqz2l')), /偏短/);
  assert.match(issueText(estimateStrength('k7mqz2lp')), /偏弱/);
  assert.equal(estimateStrength('k7mqz2lpw4').acceptable, true);
});

test('common passphrases are warned about whatever their case', () => {
  for (const pw of ['12345678', '123456789', 'password1', 'Password', 'PASSWORD', 'qwerty123', 'iloveyou1', 'abcd1234', 'admin123', 'welcome1']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.match(issueText(result), /常见/);
  }
});

test('low-entropy structure is weak', () => {
  for (const pw of ['aaaaaaaa', '11111111', '1234567890', 'abcdefgh', 'ABCDEFGH', 'qwertyui', 'asdfghjk', 'abcabcabc', 'abc-abc-abc-', 'zzzzzzzzzzzzzzzz', 'qwertyuiop']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, false, JSON.stringify(pw));
    assert.ok(result.bits < MIN_BITS, `${pw}: ${result.bits}`);
  }
  // One more character of a single class crosses the floor.
  assert.equal(estimateStrength('qwertyuiopa').acceptable, true);
});

test('passphrases of reasonable length are accepted, in any case and with or without symbols', () => {
  for (const pw of ['unit-test pass phrase', 'UNITTESTPASSPHRASE', 'TradeDesk-2026-qx', 'tradedesk 2026 qx', '口令用于单元测试abc', 'trading-floor-9271']) {
    const result = estimateStrength(pw);
    assert.equal(result.acceptable, true, `${pw}: ${result.issue}`);
    assert.ok(result.bits >= MIN_BITS, `${pw}: ${result.bits}`);
  }
  // Case and symbols add nothing, so a passphrase that leaned on them is rated on what is left.
  assert.equal(estimateStrength('k9$mQz2Lpw').acceptable, false);
  assert.match(issueText(estimateStrength('k9$mQz2Lpw')), /偏弱/);
});

test('the estimate does not depend on how the passphrase was typed', () => {
  const forms = ['TradeDesk-2026-qx', 'tradedesk2026qx', 'TRADE DESK 2026 QX', 'Trade-Desk_2026.qx'];
  const estimates = forms.map((pw) => estimateStrength(pw).bits);
  assert.equal(new Set(estimates).size, 1, estimates.join(', '));
});

test('scores and labels are monotonic in strength', () => {
  assert.equal(estimateStrength('').score, 0);
  assert.equal(estimateStrength('12345678').score, 1);
  assert.ok(estimateStrength('abcdefgh12').score <= 2);
  assert.ok(estimateStrength('TradeDesk-2026-qx').score >= 3);
  assert.equal(t(estimateStrength(generatePassphrase()).label), '极强');
});

test('policy constants', () => {
  assert.equal(MIN_LENGTH, 8);
  assert.equal(MIN_BITS, 48);
});
