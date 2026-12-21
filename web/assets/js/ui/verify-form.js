/**
 * The human checksum check. The user reads the fingerprint on the sending
 * screen and types its first and last four characters here. Until they match,
 * this component never shows the received hash, so the comparison has to be
 * made against the other screen and not against this one.
 */

import { button, clear, h, icon, setText } from './dom.js';
import { fingerprintParts } from './format.js';
import { t } from './i18n.js';

const PART_LENGTH = 4;
let verifySeq = 0;

function makePart(id, labelText) {
  const input = h('input', {
    id,
    class: 'input input--mono',
    type: 'text',
    inputmode: 'text',
    autocomplete: 'off',
    spellcheck: false,
    autocapitalize: 'characters',
    maxlength: String(PART_LENGTH),
    'data-1p-ignore': '',
    'data-lpignore': 'true',
    'data-bwignore': '',
    'aria-label': labelText,
  });
  const wrap = h('span', { class: 'verify__part' }, h('label', { htmlFor: id }, labelText), input);
  return { input, wrap };
}

/** Returns { element, focus, isVerified }. */
export function createVerifyForm({ sha256, required = true, onVerified, onMismatch } = {}) {
  const expected = fingerprintParts(sha256, PART_LENGTH);
  let verified = false;

  verifySeq += 1;
  const head = makePart(`verify-head-${verifySeq}`, t('verify.first', { n: PART_LENGTH }));
  const tail = makePart(`verify-tail-${verifySeq}`, t('verify.last', { n: PART_LENGTH }));

  const status = h('p', { class: 'verify__status', role: 'alert' });
  const confirmButton = button(t('act.confirm'), { size: 'sm', variant: 'primary', disabled: true });

  const element = h(
    'div',
    { class: 'verify' },
    h(
      'p',
      { class: 'field__hint' },
      required
        ? t('verify.hint.required')
        : t('verify.hint.optional'),
    ),
    h('div', { class: 'verify__row' }, head.wrap, h('span', { class: 'verify__dots', 'aria-hidden': 'true' }, '····'), tail.wrap, confirmButton),
    status,
  );

  const sanitize = (input) => {
    const cleaned = input.value.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, PART_LENGTH);
    if (input.value !== cleaned) input.value = cleaned;
  };

  const refresh = () => {
    confirmButton.disabled = verified || head.input.value.length !== PART_LENGTH || tail.input.value.length !== PART_LENGTH;
  };

  const showSuccess = () => {
    status.className = 'verify__status verify__status--ok';
    clear(status);
    status.append(icon('check', 18), ` ${t('verify.ok')}`);
    head.input.disabled = true;
    tail.input.disabled = true;
    confirmButton.hidden = true;
    onVerified?.();
  };

  const showMismatch = () => {
    status.className = 'verify__status verify__status--bad';
    setText(status, t('verify.mismatch'));
    head.input.value = '';
    tail.input.value = '';
    refresh();
    head.input.focus();
    onMismatch?.();
  };

  const submit = () => {
    if (confirmButton.disabled) return;
    if (head.input.value === expected.head && tail.input.value === expected.tail) {
      verified = true;
      showSuccess();
    } else {
      showMismatch();
    }
  };

  for (const part of [head, tail]) {
    part.input.addEventListener('input', () => {
      sanitize(part.input);
      refresh();
      if (part === head && head.input.value.length === PART_LENGTH) tail.input.focus();
    });
    part.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (part === head && head.input.value.length === PART_LENGTH) tail.input.focus();
        else submit();
      }
    });
  }
  confirmButton.addEventListener('click', submit);

  return {
    element,
    focus() {
      head.input.focus();
    },
    isVerified() {
      return verified;
    },
  };
}
