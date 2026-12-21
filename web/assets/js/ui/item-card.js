/**
 * One received item: a text or a file, with the checksum check, copy or
 * download, forwarding to a new QR transfer, and deletion.
 */

import { KIND } from '../protocol/message.js';
import { downloadBytes } from './download.js';
import { armedButton, button, clear, h, icon } from './dom.js';
import { fingerprintParts, formatBytes, formatClock, formatHash } from './format.js';
import { t } from './i18n.js';
import { createTextSecret } from './text-secret.js';
import { createVerifyForm } from './verify-form.js';
import { playTone } from './sound.js';

/** @param {import('./app.js').App} app */
export function createItemCard(app, entryId) {
  const element = h('article', { class: 'item' });
  let unmask = null;
  let showVerify = false;
  let hashRevealed = false;
  let optionalOpen = false;

  /** The user has compared the checksum with the sending screen. */
  function onVerified() {
    playTone('success');
    app.staging.markVerified(entryId);
    // The receive view does not re-render its cards by itself, so do it here:
    // the download button only exists once the item is verified.
    render();
    // The form with its own message is gone with the re-render, so say it here.
    app.toast(t('item.toast.verified'), 'ok');
    element.querySelector('.item__actions .btn--primary')?.focus();
  }

  function release() {
    if (unmask) unmask();
    unmask = null;
  }

  function fingerprintRow(entry, { revealable }) {
    const { head, tail } = fingerprintParts(entry.sha256);
    const full = h('p', { class: 'hash', hidden: !hashRevealed }, formatHash(entry.sha256));
    const row = h('div', { class: 'btn-row', style: { alignItems: 'center' } },
      h('span', { class: 'muted', style: { fontSize: '14px' } }, t('word.fingerprint')),
      h('span', { class: 'fingerprint', style: { fontSize: '18px', fontWeight: '700' } }, `${head} ···· ${tail}`),
    );
    if (revealable) {
      const toggle = button(hashRevealed ? t('act.collapse') : t('stage.fullHash'), { size: 'sm', variant: 'ghost', onClick: () => { hashRevealed = !hashRevealed; render(); } });
      row.append(toggle);
    }
    return h('div', { class: 'stack stack--tight' }, row, full);
  }

  function render() {
    release();
    clear(element);
    const entry = app.staging.get(entryId);
    if (!entry) {
      element.hidden = true;
      return;
    }
    const isFile = entry.kind === KIND.FILE;
    const title = isFile ? entry.name || t('kind.unnamed') : t('kind.text');
    const chips = [];
    // Nothing shows where an unencrypted item came from, so it is marked wherever it is listed.
    if (entry.encrypted === false) chips.push(h('span', { class: 'chip chip--warn' }, t('item.chip.unencrypted')));
    if (entry.verified) chips.push(h('span', { class: 'chip chip--ok' }, t('item.chip.verified')));
    else if (isFile) chips.push(h('span', { class: 'chip chip--warn' }, t('item.chip.pending')));

    const head = h(
      'div',
      { class: 'item__head' },
      h('div', { class: 'item__icon' }, icon(isFile ? 'file' : 'type', 22)),
      h(
        'div',
        null,
        h('div', { class: 'item__title', style: isFile ? { wordBreak: 'break-all' } : undefined }, title),
        h('div', { class: 'item__meta' }, chips, h('span', { text: `${formatBytes(entry.size)} · ${t('item.receivedAt', { time: formatClock(entry.addedAt) })}` })),
      ),
    );

    const detail = h('div', { class: 'item__detail stack' });
    const actions = h('div', { class: 'item__actions' });
    const forward = () =>
      button(t('item.forward'), { size: 'sm', iconName: 'relay', onClick: () => app.forward(entry) });

    if (isFile) {
      if (entry.verified) {
        detail.append(fingerprintRow(entry, { revealable: true }));
        actions.append(
          button(t('item.download'), { size: 'sm', variant: 'primary', iconName: 'download', onClick: () => downloadBytes(entry.bytes, entry.name || 'received.bin') }),
          forward(),
        );
      } else {
        if (showVerify) {
          detail.append(
            createVerifyForm({ sha256: entry.sha256, required: true, onVerified, onMismatch: () => playTone('error') }).element,
          );
        }
        actions.append(
          button(showVerify ? t('item.verify.hide') : t('item.verify'), {
            size: 'sm',
            variant: 'primary',
            iconName: 'hash',
            onClick: () => {
              showVerify = !showVerify;
              render();
              if (showVerify) element.querySelector('.verify input')?.focus();
            },
          }),
          forward(),
        );
      }
    } else {
      const secret = createTextSecret({
        bytes: entry.bytes,
        onCopied: (ok) => app.toast(ok ? t('item.toast.copied') : t('item.toast.copyFailed'), ok ? 'ok' : 'warn'),
        onDecodeError: () => app.toast(t('item.toast.notText'), 'danger'),
      });
      unmask = app.addMask(() => secret.mask());
      detail.append(secret.element);
      if (!entry.verified) {
        const disclosure = h(
          'details',
          { class: 'options' },
          h('summary', { text: entry.encrypted === false ? t('item.verify.recommended') : t('item.verify.optional') }),
          h('div', { style: { padding: '4px 16px 16px' } }, createVerifyForm({ sha256: entry.sha256, required: false, onVerified, onMismatch: () => playTone('error') }).element),
        );
        if (optionalOpen) disclosure.open = true;
        disclosure.addEventListener('toggle', () => {
          optionalOpen = disclosure.open;
        });
        detail.append(disclosure);
      } else {
        detail.append(fingerprintRow(entry, { revealable: true }));
      }
      actions.append(forward());
    }

    actions.append(armedButton(t('item.delete'), t('item.deleteConfirm'), () => app.staging.remove(entry.id)));
    element.append(head, detail, actions);
  }

  render();
  return { element, refresh: render, release };
}
