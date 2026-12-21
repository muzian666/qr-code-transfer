/**
 * Shared passphrase ("口令"): normalisation, generation and strength estimate.
 *
 * The passphrase is the only secret in the system. Everything else in a QR
 * code is public, so an attacker who photographs the screen is limited to
 * guessing passphrases offline against Argon2id. The interface warns about a
 * passphrase that would not survive that, and asks for confirmation before
 * sending under one, but it does not refuse it: the operator decides. The
 * default is a freshly generated one-time code for every transfer, so a
 * captured frame is worthless for any other transfer.
 *
 * The strength estimate is a heuristic. It cannot recognise a dictionary word
 * or a name, so the interface always offers the random generator.
 */

import { fillRandom } from '../util/bytes.js';

/**
 * Below this many letters and digits, and under this estimated entropy, the
 * interface asks for confirmation before a transfer starts. With Argon2id at
 * roughly a fifth of a second per guess, 48 bits is thousands of core-years,
 * and the generator's one-time code (79 bits) is far above it.
 */
export const MIN_LENGTH = 8;
export const MIN_BITS = 48;

/**
 * What the interface says about an input that has no letter and no digit in
 * it: a key of the string table, which the interface translates. The other
 * complaints below take the same shape, with parameters for the numbers.
 */
export const SYMBOLS_ONLY_ISSUE = Object.freeze({ key: 'pass.symbolsOnly' });

/** 31 symbols that are hard to misread or mistype: no 0, 1, I, L, O. */
const GENERATED_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GENERATED_GROUPS = 4;
const GENERATED_GROUP_LENGTH = 4;
// With or without the dashes, since both are the same passphrase.
const GENERATED_PATTERN = /^[A-HJ-NP-Z2-9]{4}(?:-?[A-HJ-NP-Z2-9]{4}){3}$/;
// Rejection sampling keeps each symbol equally likely.
const GENERATED_REJECT_FROM = 256 - (256 % GENERATED_ALPHABET.length);

/**
 * Deny-list of the most commonly chosen passphrases. These are values the
 * application WARNS about; none of them is a credential for anything.
 */
const COMMON_PASSPHRASES = (
  '123456 password 12345678 qwerty 123456789 12345 1234 111111 1234567 dragon 123123 baseball abc123 ' +
  'football monkey letmein 696969 shadow master 666666 qwertyuiop 123321 mustang 1234567890 michael 654321 ' +
  'superman 1qaz2wsx 7777777 121212 000000 qazwsx 123qwe killer trustno1 jordan jennifer zxcvbnm asdfgh ' +
  'hunter buster soccer harley batman andrew tigger sunshine iloveyou 2000 charlie robert thomas hockey ' +
  'ranger daniel starwars 112233 george computer michelle jessica pepper 1111 zxcvbn 555555 11111111 ' +
  '131313 freedom 777777 maggie 159753 aaaaaa ginger princess joshua cheese amanda summer love ashley ' +
  '6969 nicole chelsea matthew access yankees 987654321 dallas austin thunder taylor matrix welcome admin ' +
  'login passw0rd password1 secret changeme letmein1 qwerty123 welcome1 1q2w3e4r zaq12wsx abcd1234 abcdef ' +
  '123abc 123123123 9876543210 password123 pass123 pass1234 qwerty12345 admin123 root123 test123 ' +
  'a123456 aa123456 123456a qq123456 abc123456 123456abc a123456789 qwe123 1qazxsw2 1q2w3e 123456789a ' +
  '12345678a aa123456789 5201314 1314520 woaini1314 woaini520 7758521 110120 119110 123698745 147258369 ' +
  '159357 753951 135790 246810 11223344 a1234567 q123456 123123123321 123321123 520520 5211314 ' +
  'iloveyou1 forever loveyou babygirl princess1 beautiful flower flowers hottie loveme angel1 '
).split(' ');

function isCommon(passphrase) {
  return COMMON_PASSPHRASES.includes(passphrase.toLowerCase());
}

/**
 * Canonical form used on both ends before UTF-8 encoding: NFKC, upper case,
 * then every character that is not a letter or a digit is dropped. So a
 * one-time code can be typed in either case, with or without its dashes, and
 * the full-width letters and digits a Chinese IME can produce match too.
 *
 * Case and symbols therefore carry no secrecy: a passphrase has exactly one
 * canonical form, and its strength is estimated on that.
 * @param {string} input
 * @returns {string}
 */
export function normalizePassphrase(input) {
  return input.normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The form the first version of the protocol derived its keys from: NFKC and
 * trim, nothing else. Frames that were made with it are still received.
 * @param {string} input
 * @returns {string}
 */
export function normalizePassphraseLegacy(input) {
  return input.normalize('NFKC').trim();
}

/** A fresh one-time code in the form XXXX-XXXX-XXXX-XXXX (about 79 bits). */
export function generatePassphrase() {
  const buf = new Uint8Array(1);
  let out = '';
  for (let g = 0; g < GENERATED_GROUPS; g += 1) {
    if (g > 0) out += '-';
    for (let i = 0; i < GENERATED_GROUP_LENGTH; i += 1) {
      let b;
      do {
        fillRandom(buf);
        b = buf[0];
      } while (b >= GENERATED_REJECT_FROM);
      out += GENERATED_ALPHABET[b % GENERATED_ALPHABET.length];
    }
  }
  return out;
}

export function isGeneratedPassphrase(passphrase) {
  return GENERATED_PATTERN.test(passphrase);
}

/** Effective length after discounting trivially predictable structure. */
function discountedLength(passphrase) {
  const cps = Array.from(passphrase);
  let discount = 0;

  // Runs of the same character, such as "aaaa", carry far less than one symbol each.
  let run = 1;
  for (let i = 1; i <= cps.length; i += 1) {
    if (i < cps.length && cps[i] === cps[i - 1]) run += 1;
    else {
      if (run >= 3) discount += run - 2;
      run = 1;
    }
  }

  // Ascending or descending runs such as "1234" or "dcba".
  for (const dir of [1, -1]) {
    run = 1;
    for (let i = 1; i <= cps.length; i += 1) {
      const continues = i < cps.length && cps[i].codePointAt(0) - cps[i - 1].codePointAt(0) === dir;
      if (continues) run += 1;
      else {
        if (run >= 4) discount += run - 2;
        run = 1;
      }
    }
  }

  // The whole string being one block repeated, such as "abcabcabc".
  for (let period = 1; period * 2 <= cps.length; period += 1) {
    if (cps.length % period !== 0) continue;
    let repeats = true;
    for (let i = period; i < cps.length && repeats; i += 1) repeats = cps[i] === cps[i % period];
    if (repeats) discount = Math.max(discount, cps.length - period - 1);
  }

  return Math.max(1, cps.length - discount);
}

function estimateBits(passphrase) {
  const length = discountedLength(passphrase);
  // A one-time code has 16 symbols without any structure. A string of 16
  // symbols from the same alphabet that does have structure ("AAAA...", or
  // one block repeated) is something a person typed, and is rated as such.
  if (isGeneratedPassphrase(passphrase) && length === GENERATED_GROUPS * GENERATED_GROUP_LENGTH) {
    return length * Math.log2(GENERATED_ALPHABET.length);
  }
  // The canonical form has no lower case and no symbols, and neither can add
  // secrecy to a passphrase that ignores them.
  let pool = 0;
  if (/[A-Z]/.test(passphrase)) pool += 26;
  if (/[0-9]/.test(passphrase)) pool += 10;
  if (/[^A-Za-z0-9]/u.test(passphrase)) pool += 33;
  return length * Math.log2(Math.max(pool, 2));
}

const LABEL_KEYS = ['pass.label.0', 'pass.label.1', 'pass.label.2', 'pass.label.3', 'pass.label.4'];

/**
 * Estimates the strength of a passphrase, typed in any form.
 * Returns { bits, score (0-4), label, acceptable, issue }.
 * `label` is a key of the string table; `issue` is what the interface shows
 * when the passphrase is weak, as { key, params } for it to translate; the
 * transfer then only waits for the operator's confirmation.
 */
export function estimateStrength(input) {
  const passphrase = normalizePassphrase(input);
  if (!passphrase) {
    return {
      bits: 0,
      score: 0,
      label: LABEL_KEYS[0],
      acceptable: false,
      issue: input.trim() ? SYMBOLS_ONLY_ISSUE : { key: 'pass.empty' },
    };
  }
  const bits = estimateBits(passphrase);
  const score = bits < 36 ? 1 : bits < 60 ? 2 : bits < 75 ? 3 : 4;
  let issue = null;
  if (Array.from(passphrase).length < MIN_LENGTH) {
    issue = { key: 'pass.issue.short', params: { min: MIN_LENGTH } };
  } else if (isCommon(passphrase)) {
    issue = { key: 'pass.issue.common' };
  } else if (bits < MIN_BITS) {
    issue = { key: 'pass.issue.weak', params: { bits: Math.round(bits) } };
  }
  return { bits, score, label: LABEL_KEYS[score], acceptable: issue === null, issue };
}
