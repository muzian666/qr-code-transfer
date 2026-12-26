/**
 * One received item: a text or a file, with the checksum check, copy or
 * download, forwarding to a new QR transfer, and deletion.
 *
 * A card is only a view of an item in the staging area. Every time it acts
 * it asks the area for the item as it is now: an item deleted or cleared
 * elsewhere has had its bytes zeroed, and a card must go with it rather than
 * hand out zeros. Nothing shows where a transfer came from, so a file stays
 * out of sight until the check code has been compared, and so does a text when
 * a setting asks for it. Otherwise a text can be shown at once, and the
 * comparison is offered all the same.
 */

import { CHECK_CODE_CHARS } from '../protocol/checkcode.js';
import { KIND } from '../protocol/message.js';
import { downloadBytes } from './download.js';
import { armedButton, assetIcon, button, clear, h, icon } from './dom.js';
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
  /** What decides how an item is drawn: whether it was verified, and whether its kind waits for the check at all. */
  const shapeOf = (entry) => `${entry.verified}|${entry.kind === KIND.FILE || app.settings.checkTexts}`;
  let drawnShape = null;

  /** The item as it is stored now, or null once it has been deleted or cleared. */
  const live = () => app.staging.get(entryId);

  /** A file always waits for its check code; a text waits too when a setting asks for it. */
  const waitsForCheck = (entry) => entry.kind === KIND.FILE || app.settings.checkTexts;

  function release() {
    if (unmask) unmask();
    unmask = null;
  }

  /** The item is gone, and so is everything this card had drawn of it: the card leaves the page and holds nothing. */
  function gone() {
    release();
    clear(element);
    element.hidden = true;
    element.remove();
    return null;
  }

  /** Runs an action on the item as it is now; if it is gone, the card is taken away instead. */
  function withEntry(action) {
    return () => {
      const entry = live();
      if (!entry) return gone();
      return action(entry);
    };
  }

  /** The user has compared the checksum with the sending screen. */
  function onVerified() {
    // The item may have been deleted while the comparison was open.
    if (app.staging.markVerified(entryId) === null) return gone();
    playTone('success');
    render();
    // The form with its own message is gone with the re-render, so say it here.
    app.toast(t('item.toast.verified'), 'ok');
    (element.querySelector('.item__actions .btn--primary') ?? element.querySelector('.item__actions .btn'))?.focus();
  }

  function fingerprintRow(entry, { revealable }) {
    const { head, tail } = fingerprintParts(entry.fingerprint, CHECK_CODE_CHARS);
    const full = h('p', { class: 'hash', hidden: !hashRevealed }, formatHash(entry.fingerprint));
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
    const entry = live();
    if (!entry) {
      element.hidden = true;
      return;
    }
    const shape = shapeOf(entry);
    drawnShape = shape;
    element.hidden = false;
    const isFile = entry.kind === KIND.FILE;
    const waits = waitsForCheck(entry);
    const title = isFile ? entry.name || t('kind.unnamed') : t('kind.text');
    const chips = [];
    // Nothing shows where an unencrypted item came from, so it is marked wherever it is listed.
    if (entry.encrypted === false) chips.push(h('span', { class: 'chip chip--warn' }, t('item.chip.unencrypted')));
    if (entry.verified) chips.push(h('span', { class: 'chip chip--ok' }, t('item.chip.verified')));
    else chips.push(h('span', { class: 'chip chip--warn' }, t('item.chip.pending')));

    const head = h(
      'div',
      { class: 'item__head' },
      h('div', { class: 'item__icon' }, assetIcon(isFile ? 'item-file' : 'item-text', 24)),
      h(
        'div',
        null,
        h('div', { class: 'item__title', style: isFile ? { wordBreak: 'break-all' } : undefined }, title),
        h('div', { class: 'item__meta' }, chips, h('span', { text: `${formatBytes(entry.size)} · ${t('item.receivedAt', { time: formatClock(entry.addedAt) })}` })),
      ),
    );

    const detail = h('div', { class: 'item__detail stack' });
    const actions = h('div', { class: 'item__actions' });
    const forward = () => button(t('item.forward'), { size: 'sm', iconName: 'relay', onClick: withEntry((item) => app.forward(item)) });
    const verifyForm = () =>
      createVerifyForm({
        fingerprint: entry.fingerprint,
        legacy: entry.legacyCheck,
        // A text that can be shown anyway is not said to be held back until the code matches.
        optional: !waits,
        onVerified,
        onMismatch: () => playTone('error'),
      }).element;
    const verifyToggle = () =>
      button(showVerify ? t('item.verify.hide') : t('item.verify'), {
        size: 'sm',
        variant: 'primary',
        iconName: 'hash',
        onClick: () => {
          showVerify = !showVerify;
          render();
          if (showVerify) element.querySelector('.verify input')?.focus();
        },
      });

    if (isFile) {
      if (entry.verified) {
        detail.append(fingerprintRow(entry, { revealable: true }));
        actions.append(
          button(t('item.download'), {
            size: 'sm',
            variant: 'primary',
            iconName: 'download',
            onClick: withEntry((item) => downloadBytes(item.bytes, item.name || 'received.bin')),
          }),
          forward(),
        );
      } else {
        if (showVerify) detail.append(verifyForm());
        actions.append(verifyToggle(), forward());
      }
    } else if (entry.verified || !waits) {
      // The bytes are asked for every time they are shown or copied, and the
      // card goes with the item once that is gone. A text that has not been
      // compared is shown with that said beside it, and the comparison offered;
      // its check code stays off this screen until it is compared, as ever.
      const secret = createTextSecret({
        bytes: () => live()?.bytes ?? null,
        onGone: gone,
        onCopied: (ok) => app.toast(ok ? t('item.toast.copied') : t('item.toast.copyFailed'), ok ? 'ok' : 'warn'),
        onDecodeError: () => app.toast(t('item.toast.notText'), 'danger'),
      });
      unmask = app.addMask(() => secret.mask());
      if (!entry.verified && showVerify) detail.append(verifyForm());
      else if (!entry.verified) detail.append(h('p', { class: 'field__hint' }, t('item.text.unchecked')));
      detail.append(secret.element);
      if (entry.verified) detail.append(fingerprintRow(entry, { revealable: true }));
      actions.append(forward());
      if (!entry.verified) actions.append(verifyToggle());
    } else {
      if (showVerify) detail.append(verifyForm());
      else detail.append(h('p', { class: 'field__hint' }, t('item.text.locked')));
      actions.append(verifyToggle(), forward());
    }

    actions.append(armedButton(t('item.delete'), t('item.deleteConfirm'), withEntry((item) => app.staging.remove(item.id))));
    element.append(head, detail, actions);
  }

  render();
  return {
    element,
    /** Catches up with the item and with the setting. Redrawn only when what the card shows has changed, so that a comparison half typed is not reset. */
    refresh() {
      const entry = live();
      if (!entry) return gone();
      if (drawnShape !== shapeOf(entry)) render();
    },
    /** Takes the card out of the page for good, with everything it held: called when the item is deleted or cleared. */
    remove: gone,
    release,
  };
}
