/**
 * The human checksum check. The user reads the fingerprint on the sending
 * screen and types its first and last four characters here. Until they match,
 * this component never shows the received hash, so the comparison has to be
 * made against the other screen and not against this one.
 */

import { button, clear, h, icon, setText } from './dom.js';
import { fingerprintParts } from './format.js';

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
  const head = makePart(`verify-head-${verifySeq}`, `前 ${PART_LENGTH} 位`);
  const tail = makePart(`verify-tail-${verifySeq}`, `后 ${PART_LENGTH} 位`);

  const status = h('p', { class: 'verify__status', role: 'alert' });
  const confirmButton = button('确认', { size: 'sm', variant: 'primary', disabled: true });

  const element = h(
    'div',
    { class: 'verify' },
    h(
      'p',
      { class: 'field__hint' },
      required
        ? '在发送端屏幕上找到「校验码」，输入它的前 4 位和后 4 位。核对通过后才能下载。'
        : '可选：与发送端屏幕上的「校验码」比对，确认内容一致。',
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
    status.append(icon('check', 18), ' 校验一致：内容与发送端显示的校验码相符。');
    head.input.disabled = true;
    tail.input.disabled = true;
    confirmButton.hidden = true;
    onVerified?.();
  };

  const showMismatch = () => {
    status.className = 'verify__status verify__status--bad';
    setText(
      status,
      '校验不一致。请回到发送端核对校验码后重新输入；核对通过之前不会提供下载。',
    );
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
