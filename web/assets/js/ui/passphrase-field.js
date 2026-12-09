/**
 * The passphrase input. On the sending side it offers a generated one-time
 * code and shows how strong the passphrase is; a weak one is a warning, not a
 * refusal. On the receiving side it is a plain field that can be filled in
 * before or after scanning starts.
 *
 * Whatever was typed counts as one passphrase whatever its case and whatever
 * symbols it contains, so `value` is the canonical form (see passphrase.js).
 *
 * The field tells password managers to ignore it, never reveals its value
 * unless asked, and re-masks itself when the window loses focus.
 */

import { estimateStrength, generatePassphrase, normalizePassphrase, SYMBOLS_ONLY_ISSUE } from '../protocol/passphrase.js';
import { button, clear, h, icon, setText } from './dom.js';

let fieldSeq = 0;

export function createPassphraseField({
  label = '口令',
  hint = '',
  generate = false,
  meter = false,
  placeholder = '',
  onEnter,
  onCommit,
} = {}) {
  fieldSeq += 1;
  const inputId = `passfield-${fieldSeq}`;
  let revealed = false;
  /** @type {string | null} what the page has reported about the last attempt */
  let externalError = null;
  /** @type {string | null} a neutral hint that stands in for a complaint */
  let note = null;
  let committed = null;
  /** The text last committed, as it was typed. */
  let committedRaw = '';
  const changeHandlers = [];

  const input = h('input', {
    id: inputId,
    class: 'input input--mono',
    type: 'password',
    name: 'qrt-one-time-code',
    autocomplete: 'off',
    spellcheck: false,
    autocapitalize: 'characters',
    placeholder: placeholder || (generate ? '点击「生成」创建一次性口令' : '输入发送端屏幕上显示的口令'),
    'data-1p-ignore': '',
    'data-lpignore': 'true',
    'data-bwignore': '',
  });

  const eyeButton = button('显示', { size: 'sm' });
  eyeButton.setAttribute('aria-label', '显示或隐藏口令');
  eyeButton.setAttribute('title', '显示 / 隐藏');

  const bars = [1, 2, 3, 4].map(() => h('span', { class: 'strength__bar' }));
  const strengthLabel = h('span', { class: 'strength__text' });
  const strength = h('div', { class: 'strength', 'data-score': '0', hidden: !meter }, h('div', { class: 'strength__bars' }, bars), strengthLabel);

  const issue = h('p', { class: 'field-issue', role: 'alert' });

  const rowChildren = [input, eyeButton];
  if (generate) {
    const generateButton = button('生成', { size: 'sm', iconName: 'refresh' });
    generateButton.setAttribute('title', '生成新的随机一次性口令（约 79 位熵）');
    generateButton.addEventListener('click', () => {
      api.value = generatePassphrase();
      api.reveal();
      input.focus();
    });
    rowChildren.push(generateButton);
  }

  const element = h(
    'div',
    { class: 'passfield' },
    h(
      'div',
      { class: 'passfield__head' },
      h('label', { class: 'field__label', htmlFor: inputId }, label),
      hint && h('span', { class: 'field__hint' }, hint),
    ),
    h('div', { class: 'passfield__row' }, rowChildren),
    strength,
    issue,
  );

  function renderEye() {
    clear(eyeButton);
    eyeButton.append(icon(revealed ? 'eye-off' : 'eye', 16), revealed ? '隐藏' : '显示');
  }

  function toggleReveal() {
    revealed = !revealed;
    input.type = revealed ? 'text' : 'password';
    renderEye();
  }

  function refresh() {
    const value = api.value;
    const strengthInfo = estimateStrength(value);
    const typed = input.value.trim();
    // A weak passphrase is warned about, not refused: the transfer may start
    // once the operator has confirmed that they know the risk.
    const warning = (meter && value && !strengthInfo.acceptable ? strengthInfo.issue : null) ?? (typed && !value ? SYMBOLS_ONLY_ISSUE : null);
    strength.dataset.score = String(value ? strengthInfo.score : 0);
    setText(strengthLabel, value ? `${strengthInfo.label} · 约 ${Math.round(strengthInfo.bits)} 位` : '');
    let message = externalError;
    if (!message && warning) message = warning;
    if (!message && note) message = note;
    input.classList.toggle('input--error', Boolean(externalError));
    issue.classList.toggle('field-issue--warn', !externalError && warning !== null && message === warning);
    setText(issue, message ?? '');
  }

  const api = {
    element,
    input,
    /** The passphrase in its canonical form: upper case, letters and digits only. */
    get value() {
      return normalizePassphrase(input.value);
    },
    /** The text exactly as it was typed. */
    get raw() {
      return input.value;
    },
    set value(code) {
      input.value = code;
      committed = normalizePassphrase(code);
      committedRaw = code;
      externalError = null;
      note = null;
      refresh();
      // A generated or restored value changes nothing by typing, so tell the
      // listeners here, as an input event would have.
      for (const handler of changeHandlers) handler(api.value);
    },
    get strength() {
      return estimateStrength(api.value);
    },
    isEmpty() {
      return api.value.length === 0;
    },
    clear() {
      input.value = '';
      committed = '';
      committedRaw = '';
      externalError = null;
      note = null;
      if (revealed) toggleReveal();
      refresh();
    },
    focus() {
      input.focus();
    },
    showError(message) {
      externalError = message;
      refresh();
      input.focus();
    },
    clearError() {
      externalError = null;
      refresh();
    },
    /** A neutral hint, such as "scanning started without a passphrase". */
    setNote(message) {
      note = message;
      refresh();
    },
    onChange(handler) {
      changeHandlers.push(handler);
    },
    mask() {
      if (revealed) toggleReveal();
    },
    reveal() {
      if (!revealed) toggleReveal();
    },
    isRevealed() {
      return revealed;
    },
  };

  input.addEventListener('input', () => {
    externalError = null;
    note = null;
    refresh();
    for (const handler of changeHandlers) handler(api.value);
  });
  // The value is committed on Enter or when the field loses focus. A receiver
  // acts on a committed value only, so a half-typed passphrase is never tried.
  // It is handed over with the text as it was typed, which the first version
  // of the protocol derived its keys from (see ReceiverSession). That is also
  // why a passphrase that was only retyped in another case is committed again.
  const commit = () => {
    const value = api.value;
    if (value === committed && input.value === committedRaw) return;
    committed = value;
    committedRaw = input.value;
    onCommit?.(value, input.value);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      if (onEnter) onEnter();
    }
  });
  input.addEventListener('change', commit);
  eyeButton.addEventListener('click', () => {
    toggleReveal();
    input.focus();
  });

  renderEye();
  refresh();
  return api;
}
