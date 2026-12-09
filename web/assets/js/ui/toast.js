/** Transient messages in the corner of the screen. */

import { h, icon } from './dom.js';

const ICON_BY_KIND = { info: 'info', ok: 'check', warn: 'alert', danger: 'alert' };

export function createToasts(root) {
  return {
    show(message, kind = 'info', duration = 4200) {
      const toast = h('div', { class: `toast toast--${kind}`, role: kind === 'danger' ? 'alert' : 'status' }, icon(ICON_BY_KIND[kind] ?? 'info', 18), h('span', { text: message }));
      root.append(toast);
      setTimeout(() => toast.remove(), duration);
    },
  };
}
