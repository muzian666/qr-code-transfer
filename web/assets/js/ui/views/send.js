/**
 * Compose a transfer: choose the content, decide how it is protected, pick the
 * QR settings, and start. Also used to forward an item from the staging area.
 *
 * A transfer is protected by a passphrase, or not at all. No passphrase is the
 * default: nothing is encrypted, no one has to type anything on the receiving
 * side, and anyone who photographs the codes can read them. The page says so
 * wherever the choice is made and wherever such a transfer is shown.
 *
 * Starting a transfer takes a moment, the key derivation above all, and a
 * file takes a moment to read. During that moment the form is locked, the
 * page counts as busy, and everything the transfer is built from has been
 * taken down beforehand. Leaving the page meanwhile cancels the lot: a
 * transfer that completes late is thrown away, not shown, and never touches
 * the page it left.
 */

import { sha256 } from '../../protocol/cipher.js';
import { KIND, encodeName, manifestPlaintextLength } from '../../protocol/message.js';
import { generatePassphrase } from '../../protocol/passphrase.js';
import { MAX_PLAINTEXT_BYTES } from '../../protocol/receiver.js';
import { SenderSession } from '../../protocol/sender.js';
import { CapacityError, MIN_CHUNK_BYTES, frameCapacity, planTransfer, presetById } from '../../qr/capacity.js';
import { bytesToHex, utf8Encode, wipe } from '../../util/bytes.js';
import { assetIcon, button, clear, h, icon, setText } from '../dom.js';
import { formatBytes, formatDuration } from '../format.js';
import { t } from '../i18n.js';
import { ECC_OPTIONS, INTERVAL_OPTIONS, PROTECTION_OPTIONS, SIZE_OPTIONS, optionSelect } from '../options.js';
import { createPassphraseField } from '../passphrase-field.js';

const MAX_TEXT_BYTES = 256 * 1024;

/** @param {import('../app.js').App} app */
function backControl(app) {
  return button(t('act.back'), { variant: 'ghost', class: 'btn--back', iconName: 'arrow-left', onClick: () => app.navigate('home') });
}

/**
 * @param {import('../app.js').App} app
 * @param {{ forward?: { id: string } | null, restore?: { text?: string, mode?: string, protection?: string } | null }} params
 *   forwards an item from the staging area, or rebuilds the view as it was, after a language switch
 */
export function createSendView(app, params = {}) {
  const relayEntry = params.forward ? app.staging.get(params.forward.id) : null;
  if (relayEntry) app.staging.pin(relayEntry.id);
  const isRelay = Boolean(relayEntry);
  const restore = isRelay ? null : params.restore ?? null;
  let mode = restore?.mode === 'file' ? 'file' : isRelay ? (relayEntry.kind === KIND.FILE ? 'file' : 'text') : 'text';
  let picked = null; // { name, bytes, sha256Hex }
  let pickedIssue = null;
  /** Reads of files started so far: a read that is not the latest is thrown away when it ends. */
  let readToken = 0;
  /** Files being read at the moment. */
  let reading = 0;
  let busy = false;
  /** False once the view has been left: nothing that was started here may go on to touch the page. */
  let alive = true;
  // No passphrase unless asked for. The choice lasts as long as the page is open, like the other settings.
  let protection = restore?.protection ?? (app.settings.protection === 'passphrase' ? 'passphrase' : 'none');

  // --- source -------------------------------------------------------------

  const textArea = h('textarea', {
    class: 'textarea textarea--mono',
    placeholder: t('send.placeholder'),
    spellcheck: false,
    autofocus: !isRelay,
    'aria-label': t('send.textArea.aria'),
  });
  const textCount = h('span', { class: 'field__hint' });

  const dropzone = h(
    'div',
    { class: 'dropzone', role: 'button', tabindex: '0', 'aria-label': t('send.dropzone.aria') },
    h('span', { class: 'dropzone__icon' }, assetIcon('dropzone-file', 48)),
    h('strong', null, t('send.dropzone.title')),
    h('span', { class: 'field__hint' }, t('send.dropzone.hint', { max: formatBytes(MAX_PLAINTEXT_BYTES) })),
  );
  const fileInput = h('input', { type: 'file', hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  const fileSummary = h('div', { class: 'file-summary', hidden: true });
  const sourceIssue = h('p', { class: 'field-issue', role: 'alert' });

  const segText = h('button', { class: 'seg__item', type: 'button', onclick: () => setMode('text') }, icon('type', 18), t('seg.text'));
  const segFile = h('button', { class: 'seg__item', type: 'button', onclick: () => setMode('file') }, icon('file', 18), t('seg.file'));
  const seg = isRelay ? null : h('div', { class: 'seg', role: 'group', 'aria-label': t('seg.aria') }, segText, segFile);
  const sourcePanel = h('div', { class: 'stack stack--tight' });

  const relayCard = relayEntry
    ? h(
        'div',
        { class: 'file-summary' },
        h('div', { class: 'item__icon' }, assetIcon(relayEntry.kind === KIND.FILE ? 'item-file' : 'item-text', 24)),
        h(
          'div',
          null,
          h('div', { class: 'file-summary__name' }, relayEntry.name || (relayEntry.kind === KIND.FILE ? t('kind.unnamed') : t('kind.text'))),
          h('div', { class: 'file-summary__meta' }, t('send.relayMeta', { size: formatBytes(relayEntry.size) })),
        ),
      )
    : null;

  // --- protection, options, summary ----------------------------------------

  const protectionLabel = h('span', { class: 'field__label', id: 'protection-label' }, t('word.protection'));
  const protectionSeg = h(
    'div',
    { class: 'seg', role: 'group', 'aria-labelledby': 'protection-label' },
    ...PROTECTION_OPTIONS.map(([value, key, iconName]) =>
      h('button', { class: 'seg__item', type: 'button', onclick: () => setProtection(value) }, icon(iconName, 18), t(key)),
    ),
  );
  const protectionButtons = [...protectionSeg.children];
  const clearWarning = h(
    'div',
    { class: 'callout callout--warn' },
    icon('alert', 18),
    h('span', null, t('send.unencryptedWarning')),
  );

  const passphrase = createPassphraseField({
    generate: true,
    meter: true,
    hint: t('pass.hint.generate'),
    onEnter: start,
  });
  passphrase.value = generatePassphrase();

  const sizeSelect = optionSelect(SIZE_OPTIONS, app.settings.qrSize, (value) => {
    app.settings.qrSize = value;
    refresh();
  }, { label: t('opt.size.label') });
  const eccSelect = optionSelect(ECC_OPTIONS, app.settings.ecc, (value) => {
    app.settings.ecc = value;
    refresh();
  }, { label: t('opt.ecc.label') });
  const intervalSelect = optionSelect(INTERVAL_OPTIONS, app.settings.intervalMs, (value) => {
    app.settings.intervalMs = Number(value);
    refresh();
  }, { label: t('opt.interval.label') });
  const optionSelects = [sizeSelect, eccSelect, intervalSelect];

  const summary = h('dl', { class: 'summary', hidden: true });
  const startButton = button(t('send.start'), { variant: 'primary', size: 'lg', iconName: 'send', block: true, disabled: true });
  startButton.addEventListener('click', start);

  // --- page ----------------------------------------------------------------

  const element = h(
    'div',
    { class: 'view' },
    h('div', { class: 'view__head' }, backControl(app), h('h1', { text: isRelay ? t('send.title.relay') : t('send.title') })),
    h('section', { class: 'card stack' }, relayCard, seg, sourcePanel, sourceIssue),
    h(
      'section',
      { class: 'card stack' },
      h('div', { class: 'field' }, protectionLabel, protectionSeg),
      clearWarning,
      passphrase.element,
      h('details', { class: 'options' }, h('summary', { text: t('send.options') }), h('div', { class: 'options__grid' }, field(t('opt.size.label'), sizeSelect), field(t('opt.ecc.label'), eccSelect), field(t('opt.interval.label'), intervalSelect))),
      summary,
      startButton,
    ),
  );

  // --- behaviour -----------------------------------------------------------

  function field(labelText, control) {
    return h('label', { class: 'field' }, h('span', { class: 'field__label' }, labelText), control);
  }

  function renderSegment() {
    segText.setAttribute('aria-pressed', String(mode === 'text'));
    segFile.setAttribute('aria-pressed', String(mode === 'file'));
  }

  function setMode(next) {
    if (isRelay || busy || reading > 0 || mode === next) return;
    mode = next;
    renderSegment();
    renderSource();
    refresh();
  }

  function renderProtection() {
    protectionButtons.forEach((control, i) => control.setAttribute('aria-pressed', String(protection === PROTECTION_OPTIONS[i][0])));
    const encrypted = protection === 'passphrase';
    clearWarning.hidden = encrypted;
    passphrase.element.hidden = !encrypted;
    if (!encrypted) passphrase.mask();
  }

  /** @param {string} next the protection chosen, 'none' or 'passphrase' */
  function setProtection(next) {
    if (busy || protection === next) return;
    protection = next;
    app.settings.protection = next;
    renderProtection();
    refresh();
    if (protection === 'passphrase') passphrase.focus();
  }

  /** Nothing on the form can be changed while a transfer is being prepared or a file read. */
  function setLocked(locked) {
    for (const control of [segText, segFile, ...protectionButtons, ...optionSelects]) control.disabled = locked;
    passphrase.setDisabled(locked);
    textArea.disabled = locked;
  }

  function renderSource() {
    clear(sourcePanel);
    if (isRelay) return;
    if (mode === 'text') {
      sourcePanel.append(textArea, textCount);
      return;
    }
    sourcePanel.append(fileInput);
    if (picked) {
      renderFileSummary();
      sourcePanel.append(fileSummary);
    } else {
      sourcePanel.append(dropzone);
    }
  }

  function renderFileSummary() {
    clear(fileSummary);
    if (!picked) return;
    fileSummary.hidden = false;
    fileSummary.append(
      h('div', { class: 'item__icon' }, assetIcon('item-file', 24)),
      h(
        'div',
        { class: 'stack', style: { gap: '4px' } },
        h('div', { class: 'file-summary__name', style: { wordBreak: 'break-all' } }, picked.name),
        h('div', { class: 'file-summary__meta' }, t('send.file.summaryMeta', { size: formatBytes(picked.bytes.length) })),
        h('div', null, button(t('send.file.change'), { size: 'sm', variant: 'ghost', onClick: () => fileInput.click() })),
      ),
    );
  }

  /**
   * Reads a file into memory. The page is held while it is read, and a read
   * that is no longer the latest, or that ends after the view was left, is
   * wiped and never shown.
   * @param {File} file
   */
  async function pickFile(file) {
    if (!alive || busy) return;
    readToken += 1;
    const token = readToken;
    if (!file) return;
    if (picked) {
      wipe(picked.bytes);
      picked = null;
    }
    if (file.size > MAX_PLAINTEXT_BYTES) {
      pickedIssue = t('send.file.tooBig', { size: formatBytes(file.size), max: formatBytes(MAX_PLAINTEXT_BYTES) });
      renderSource();
      refresh();
      return;
    }
    const release = app.hold();
    reading += 1;
    refresh();
    let bytes = null;
    let sha256Hex = null;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      sha256Hex = bytesToHex(await sha256(bytes));
      if (token !== readToken || !alive) return;
      picked = { name: file.name, bytes, sha256Hex };
      pickedIssue = null;
      bytes = null; // the page owns them now
    } catch {
      if (token === readToken && alive) {
        pickedIssue = t('send.file.unreadable');
        picked = null;
      }
    } finally {
      if (bytes) wipe(bytes);
      reading -= 1;
      release();
      if (alive) {
        renderSource();
        refresh();
      }
    }
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    void pickFile(file);
  });
  dropzone.addEventListener('click', () => {
    if (!busy) fileInput.click();
  });
  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!busy) fileInput.click();
    }
  });
  for (const type of ['dragenter', 'dragover']) {
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.add('dropzone--over');
    });
  }
  for (const type of ['dragleave', 'drop']) {
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.remove('dropzone--over');
    });
  }
  dropzone.addEventListener('drop', (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    void pickFile(file);
  });

  textArea.addEventListener('input', () => refresh());
  // The start button follows the passphrase field: symbols on their own leave nothing to send with.
  passphrase.onChange(() => refresh());

  // What a language switch hands back to rebuild this view as it was.
  if (restore?.text) textArea.value = restore.text;

  function currentContent() {
    if (isRelay) {
      return { kind: relayEntry.kind, name: relayEntry.name, bytes: relayEntry.bytes, sha256Hex: relayEntry.sha256 };
    }
    if (mode === 'file') {
      return picked ? { kind: KIND.FILE, name: picked.name, bytes: picked.bytes, sha256Hex: picked.sha256Hex } : null;
    }
    if (textArea.value.length === 0) return null;
    return { kind: KIND.TEXT, name: '', bytes: utf8Encode(textArea.value), sha256Hex: null };
  }

  /** Works out the frames for the current content, or why it cannot be sent. */
  function assess(content) {
    if (!content) return {};
    if (content.bytes.length > MAX_PLAINTEXT_BYTES) return { issue: t('send.issue.contentTooBig', { max: formatBytes(MAX_PLAINTEXT_BYTES) }) };
    if (content.kind === KIND.TEXT && content.bytes.length > MAX_TEXT_BYTES) return { issue: t('send.issue.textTooLong', { max: formatBytes(MAX_TEXT_BYTES) }) };
    // Without a tag to carry, each frame has that much more room.
    const capacity = frameCapacity(presetById(app.settings.qrSize).version, app.settings.ecc, { encrypted: protection === 'passphrase' });
    const maxNameBytes = capacity.plaintextBytes - manifestPlaintextLength(0, 0) - MIN_CHUNK_BYTES;
    const nameBytes = content.kind === KIND.FILE ? encodeName(content.name, maxNameBytes) : new Uint8Array(0);
    try {
      return { capacity, plan: planTransfer(content.bytes.length, capacity, nameBytes.length) };
    } catch (error) {
      if (!(error instanceof CapacityError)) throw error;
      return {
        issue:
          error.code === 'FRAME_TOO_SMALL'
            ? t('send.issue.frameTooSmall')
            : t('send.issue.tooManyFrames'),
      };
    }
  }

  function renderSummary(content, capacity, plan) {
    clear(summary);
    const intervalMs = app.settings.intervalMs;
    const cells = [
      [t('word.protection'), t(protection === 'passphrase' ? 'opt.protection.passphrase' : 'opt.protection.none')],
      [t('send.summary.frames'), String(plan.count)],
      [t('send.summary.chunkTerm'), t('send.summary.chunk', { n: plan.chunkSize })],
      [t('send.summary.qr'), t('send.summary.qrValue', { modules: capacity.modules, ecc: capacity.ecc })],
      [t('send.summary.round'), formatDuration(plan.count * intervalMs)],
    ];
    for (const [term, detail] of cells) {
      summary.append(h('div', null, h('dt', { class: 'summary__dt' }, term), h('dd', { class: 'summary__dd mono' }, detail)));
    }
  }

  function refresh() {
    if (!alive) return;
    const content = currentContent();
    const result = assess(content);
    if (!isRelay && mode === 'text') {
      setText(textCount, content ? `${formatBytes(content.bytes.length)}` : '');
    }
    setText(sourceIssue, result.issue ?? (mode === 'file' && !isRelay ? pickedIssue ?? '' : ''));
    if (content && result.plan && result.capacity) {
      renderSummary(content, result.capacity, result.plan);
      summary.hidden = false;
    } else {
      summary.hidden = true;
    }
    // Without a passphrase there is nothing to wait for. With one, a weak
    // passphrase does not block the transfer either: it only asks for confirmation.
    startButton.disabled = busy || reading > 0 || !content || !result.plan || (protection === 'passphrase' && !passphrase.value);
    app.setViewDirty(!isRelay && Boolean(content));
  }

  async function start() {
    if (!alive || busy || reading > 0 || startButton.disabled) return;
    const content = currentContent();
    if (!content) return;
    const encrypted = protection === 'passphrase';
    // Everything the transfer is built from is taken down now, before the
    // first wait: the passphrase as typed and in its canonical form, its
    // strength, and the QR settings.
    const code = passphrase.value;
    const passphraseText = encrypted ? passphrase.raw : null;
    const strength = passphrase.strength;
    const version = presetById(app.settings.qrSize).version;
    const ecc = app.settings.ecc;

    busy = true;
    const release = app.hold();
    setLocked(true);
    startButton.disabled = true;
    renderPreparing();
    try {
      if (encrypted && !strength.acceptable) {
        // A weak passphrase is allowed, but only once the operator has been told what it means.
        const proceed = await app.confirm({
          title: t('send.weak.title'),
          message: t('send.weak.message', { bits: Math.round(strength.bits) }),
          confirmLabel: t('send.weak.confirm'),
          danger: true,
        });
        if (!alive) return;
        if (!proceed) {
          passphrase.focus();
          return;
        }
      }
      // The session gets a copy of its own. Nothing on this page can wipe it
      // from under the transfer, not even this view going away.
      const bytes = content.bytes.slice();
      let session = null;
      try {
        session = encrypted
          ? await SenderSession.create({
              kind: content.kind,
              name: content.name,
              bytes,
              passphrase: code,
              version,
              ecc,
              // A weak passphrase has been confirmed above, if there was one.
              allowWeakPassphrase: true,
            })
          : // No passphrase was chosen, which the page says plainly. Nothing is encrypted.
            await SenderSession.create({ kind: content.kind, name: content.name, bytes, version, ecc, allowUnencrypted: true });
      } catch (error) {
        wipe(bytes);
        throw error;
      }
      if (!alive) {
        // The page was left while the transfer was being prepared: it is not shown.
        session.dispose();
        wipe(bytes);
        return;
      }
      // The session now reads these bytes on the stage view, which wipes them when it ends.
      app.navigate('send-stage', {
        session,
        // Shown as it was typed, with its dashes if it has any: the receiver may type it either way.
        passphraseText,
        pinId: relayEntry ? relayEntry.id : null,
        bytesToWipe: bytes,
      });
    } catch (error) {
      if (!alive) return;
      setText(sourceIssue, error instanceof Error && error.message ? t('send.fail.reason', { reason: error.message }) : t('send.fail.generic'));
      app.toast(t('send.fail.toast'), 'danger');
    } finally {
      busy = false;
      release();
      if (alive) {
        setLocked(false);
        renderReady();
        refresh();
      }
    }
  }

  /** The start button, saying that the transfer is being prepared. */
  function renderPreparing() {
    clear(startButton);
    startButton.append(icon('send', 18), protection === 'passphrase' ? t('send.preparing.encrypted') : t('send.preparing.plain'));
  }

  /** The start button, ready for a transfer. */
  function renderReady() {
    clear(startButton);
    startButton.append(icon('send', 18), t('send.start'));
  }

  renderSegment();
  renderSource();
  renderProtection();
  refresh();
  const offMask = app.addMask(() => passphrase.mask());

  return {
    element,
    /** What a language switch needs to rebuild this view with the same content. */
    snapshot() {
      if (isRelay || busy || reading > 0) return null;
      return { text: textArea.value, mode, protection };
    },
    /** A protection choice made in the settings dialog shows here too, so that what this page
     *  shows is always what will be sent. */
    onSettingsClosed() {
      if (!alive) return;
      const next = app.settings.protection === 'passphrase' ? 'passphrase' : 'none';
      if (next === protection || busy) return;
      protection = next;
      renderProtection();
      refresh();
    },
    unmount() {
      alive = false;
      // A read in progress ends here: its bytes are wiped when they arrive.
      readToken += 1;
      offMask();
      if (picked) {
        // A transfer that has started works from a copy of its own; these bytes are this page's.
        wipe(picked.bytes);
        picked = null;
      }
      app.staging.unpin(relayEntry?.id);
      textArea.value = '';
    },
  };
}
