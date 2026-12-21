/**
 * A received text, masked by default. While masked, the plaintext is not in
 * the DOM at all: it is decoded only when the user asks to see it, and the
 * textarea is emptied again when it is hidden or the window loses focus.
 */

import { utf8Decode } from '../util/bytes.js';
import { copyText } from './clipboard.js';
import { button, clear, h, icon } from './dom.js';
import { t } from './i18n.js';

const MASK = '••••••••••••••••';

/** Returns { element, mask, toggle, isRevealed }. */
export function createTextSecret({ bytes, onCopied, onDecodeError } = {}) {
  let revealed = false;
  const body = h('div');
  const toggleButton = button(t('act.show'), { size: 'sm', iconName: 'eye' });
  const copyButton = button(t('secret.copy'), { size: 'sm', variant: 'primary', iconName: 'copy' });

  const actions = h('div', { class: 'item__actions' }, toggleButton, copyButton);

  const element = h('div', { class: 'secret' }, body, actions);

  function decode() {
    try {
      return utf8Decode(bytes);
    } catch {
      return null;
    }
  }

  function render() {
    clear(body);
    clear(toggleButton);
    if (revealed) {
      const text = decode();
      if (text === null) {
        body.append(h('p', { class: 'field-issue' }, t('secret.invalid')));
        onDecodeError?.();
      } else {
        const area = h('textarea', { class: 'textarea textarea--mono', readonly: true, rows: 4, 'aria-label': t('secret.area.aria') });
        area.value = text;
        body.append(area, h('p', { class: 'secret__count' }, t('secret.chars', { n: Array.from(text).length })));
      }
      toggleButton.append(icon('eye-off', 16), t('act.hide'));
    } else {
      body.append(h('div', { class: 'secret__box', 'aria-hidden': 'true' }, MASK));
      toggleButton.append(icon('eye', 16), t('act.show'));
    }
  }

  toggleButton.addEventListener('click', () => {
    revealed = !revealed;
    render();
    if (revealed) body.querySelector('textarea')?.focus();
  });

  copyButton.addEventListener('click', async () => {
    const text = decode();
    if (text === null) {
      onDecodeError?.();
      return;
    }
    onCopied?.(await copyText(text));
  });

  render();
  return {
    element,
    mask() {
      if (!revealed) return;
      revealed = false;
      render();
    },
    toggle() {
      revealed = !revealed;
      render();
    },
    isRevealed() {
      return revealed;
    },
  };
}
