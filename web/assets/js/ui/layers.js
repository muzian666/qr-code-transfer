/**
 * Overlays: a side drawer (the staging area) and a centred dialog (settings,
 * confirmations). One at a time, focus is moved in and restored on close,
 * Tab stays inside, Escape and a click on the backdrop close.
 */

import { button, h, icon } from './dom.js';
import { t } from './i18n.js';

function focusable(panel) {
  return [...panel.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter(
    (el) => !el.disabled && !el.hidden && el.getClientRects().length > 0,
  );
}

export function createLayers(root) {
  let current = null;

  function close() {
    if (!current) return;
    const closing = current;
    current = null;
    root.replaceChildren();
    closing.onClose?.();
    const target = closing.restoreFocus;
    if (target && document.contains(target) && typeof target.focus === 'function') target.focus();
  }

  function open({ kind, label, build, onClose }) {
    close();
    const isDrawer = kind === 'drawer';
    const panel = isDrawer
      ? h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': label })
      : h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    const layer = h('div', { class: isDrawer ? 'layer' : 'layer layer--dialog' }, panel);
    layer.addEventListener('mousedown', (event) => {
      if (event.target === layer) close();
    });
    current = { onClose, restoreFocus: document.activeElement };
    root.append(layer);
    build(panel, close);
    const preferred = panel.querySelector('[data-autofocus]');
    (preferred ?? focusable(panel)[0])?.focus();
    return close;
  }

  document.addEventListener('keydown', (event) => {
    if (!current) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const panel = root.querySelector('[role="dialog"]');
    if (!panel) return;
    const items = focusable(panel);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!panel.contains(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });

  return {
    openDrawer: (options) => open({ kind: 'drawer', ...options }),
    openDialog: (options) => open({ kind: 'dialog', ...options }),
    close,
    isOpen: () => current !== null,
  };
}

/** A confirmation dialog. Resolves true only when the user confirms. */
export function confirmDialog(layers, { title, message, confirmLabel = t('act.confirm'), danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    layers.openDialog({
      label: title,
      onClose: () => finish(false),
      build(panel, close) {
        panel.append(
          h('div', { class: 'dialog__head' }, h('h2', { text: title })),
          h(
            'div',
            { class: 'dialog__body' },
            h('p', { text: message }),
            h(
              'div',
              { class: 'dialog__actions' },
              button(t('act.cancel'), { onClick: close }),
              button(confirmLabel, {
                variant: danger ? 'danger' : 'primary',
                onClick: () => {
                  finish(true);
                  close();
                },
              }),
            ),
          ),
        );
      },
    });
  });
}

/** A labelled on/off switch. */
export function createSwitch({ checked, onChange, label }) {
  const el = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(checked), 'aria-label': label });
  el.addEventListener('click', () => {
    const next = el.getAttribute('aria-checked') !== 'true';
    el.setAttribute('aria-checked', String(next));
    onChange(next);
  });
  return el;
}

export function closeButton(onClick, label = t('act.close')) {
  const el = button('', { variant: 'ghost', class: 'btn--icon', title: label, 'aria-label': label, onClick });
  el.append(icon('close', 20));
  return el;
}
