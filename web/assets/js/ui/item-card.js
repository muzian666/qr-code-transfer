/**
 * One received item: a text or a file, with the checksum check, copy or
 * download, forwarding to a new QR transfer, and deletion.
 */

import { KIND } from '../protocol/message.js';
import { downloadBytes } from './download.js';
import { armedButton, button, clear, h, icon } from './dom.js';
import { fingerprintParts, formatBytes, formatClock, formatHash } from './format.js';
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
    app.toast('校验一致：内容与发送端显示的校验码相符。', 'ok');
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
      h('span', { class: 'muted', style: { fontSize: '14px' } }, '校验码'),
      h('span', { class: 'fingerprint', style: { fontSize: '18px', fontWeight: '700' } }, `${head} ···· ${tail}`),
    );
    if (revealable) {
      const toggle = button(hashRevealed ? '收起' : '完整 SHA-256', { size: 'sm', variant: 'ghost', onClick: () => { hashRevealed = !hashRevealed; render(); } });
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
    const title = isFile ? entry.name || '未命名文件' : '文本消息';
    const chips = [];
    // Nothing shows where an unencrypted item came from, so it is marked wherever it is listed.
    if (entry.encrypted === false) chips.push(h('span', { class: 'chip chip--warn' }, '未加密'));
    if (entry.verified) chips.push(h('span', { class: 'chip chip--ok' }, '已核对'));
    else if (isFile) chips.push(h('span', { class: 'chip chip--warn' }, '待核对'));

    const head = h(
      'div',
      { class: 'item__head' },
      h('div', { class: 'item__icon' }, icon(isFile ? 'file' : 'type', 22)),
      h(
        'div',
        null,
        h('div', { class: 'item__title', style: isFile ? { wordBreak: 'break-all' } : undefined }, title),
        h('div', { class: 'item__meta' }, chips, h('span', { text: `${formatBytes(entry.size)} · ${formatClock(entry.addedAt)} 收到` })),
      ),
    );

    const detail = h('div', { class: 'item__detail stack' });
    const actions = h('div', { class: 'item__actions' });
    const forward = (label) =>
      button(label, { size: 'sm', iconName: 'relay', onClick: () => app.forward(entry) });

    if (isFile) {
      if (entry.verified) {
        detail.append(fingerprintRow(entry, { revealable: true }));
        actions.append(
          button('下载文件', { size: 'sm', variant: 'primary', iconName: 'download', onClick: () => downloadBytes(entry.bytes, entry.name || 'received.bin') }),
          forward('转发'),
        );
      } else {
        if (showVerify) {
          detail.append(
            createVerifyForm({ sha256: entry.sha256, required: true, onVerified, onMismatch: () => playTone('error') }).element,
          );
        }
        actions.append(
          button(showVerify ? '收起核对' : '核对校验码', {
            size: 'sm',
            variant: 'primary',
            iconName: 'hash',
            onClick: () => {
              showVerify = !showVerify;
              render();
              if (showVerify) element.querySelector('.verify input')?.focus();
            },
          }),
          forward('转发'),
        );
      }
    } else {
      const secret = createTextSecret({
        bytes: entry.bytes,
        onCopied: (ok) => app.toast(ok ? '已复制到剪贴板' : '复制失败，请显示后手动选择复制', ok ? 'ok' : 'warn'),
        onDecodeError: () => app.toast('内容不是有效的文本', 'danger'),
      });
      unmask = app.addMask(() => secret.mask());
      detail.append(secret.element);
      if (!entry.verified) {
        const disclosure = h(
          'details',
          { class: 'options' },
          h('summary', { text: entry.encrypted === false ? '核对校验码（未加密，建议核对）' : '核对校验码（可选）' }),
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
      actions.append(forward('转发'));
    }

    actions.append(armedButton('删除', '确认删除', () => app.staging.remove(entry.id)));
    element.append(head, detail, actions);
  }

  render();
  return { element, refresh: render, release };
}
