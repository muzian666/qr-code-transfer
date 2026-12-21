/**
 * Compose a transfer: choose the content, decide how it is protected, pick the
 * QR settings, and start. Also used to forward an item from the staging area.
 *
 * A transfer is protected by a passphrase, or not at all. No passphrase is the
 * default: nothing is encrypted, no one has to type anything on the receiving
 * side, and anyone who photographs the codes can read them. The page says so
 * wherever the choice is made and wherever such a transfer is shown.
 */

import { sha256 } from '../../protocol/cipher.js';
import { KIND, encodeName, manifestPlaintextLength } from '../../protocol/message.js';
import { generatePassphrase } from '../../protocol/passphrase.js';
import { MAX_PLAINTEXT_BYTES } from '../../protocol/receiver.js';
import { SenderSession } from '../../protocol/sender.js';
import { CapacityError, MIN_CHUNK_BYTES, frameCapacity, planTransfer, presetById } from '../../qr/capacity.js';
import { bytesToHex, utf8Encode, wipe } from '../../util/bytes.js';
import { button, clear, h, icon, setText } from '../dom.js';
import { fingerprintParts, formatBytes, formatDuration } from '../format.js';
import { ECC_OPTIONS, INTERVAL_OPTIONS, PROTECTION_OPTIONS, SIZE_OPTIONS, optionSelect } from '../options.js';
import { createPassphraseField } from '../passphrase-field.js';

const MAX_TEXT_BYTES = 256 * 1024;

/** @param {import('../app.js').App} app */
function backControl(app) {
  return button('返回', { variant: 'ghost', class: 'btn--back', iconName: 'arrow-left', onClick: () => app.navigate('home') });
}

/**
 * @param {import('../app.js').App} app
 * @param {{ forward?: { id: string } | null }} params forwards an item from the staging area
 */
export function createSendView(app, params = {}) {
  const relayEntry = params.forward ? app.staging.get(params.forward.id) : null;
  if (relayEntry) app.staging.pin(relayEntry.id);
  const isRelay = Boolean(relayEntry);
  let mode = isRelay ? (relayEntry.kind === KIND.FILE ? 'file' : 'text') : 'text';
  let picked = null; // { name, bytes, sha256Hex }
  let pickedIssue = null;
  let readToken = 0;
  let busy = false;
  let handover = false;
  // No passphrase unless asked for. The choice lasts as long as the page is open, like the other settings.
  let protection = app.settings.protection === 'passphrase' ? 'passphrase' : 'none';

  // --- source -------------------------------------------------------------

  const textArea = h('textarea', {
    class: 'textarea textarea--mono',
    placeholder: '粘贴或输入要发送的内容，例如钱包地址、账户信息',
    spellcheck: false,
    autofocus: !isRelay,
    'aria-label': '要发送的文本',
  });
  const textCount = h('span', { class: 'field__hint' });

  const dropzone = h(
    'div',
    { class: 'dropzone', role: 'button', tabindex: '0', 'aria-label': '选择要发送的文件' },
    icon('file', 28),
    h('strong', null, '点击选择文件，或把文件拖拽到这里'),
    h('span', { class: 'field__hint' }, `最大 ${formatBytes(MAX_PLAINTEXT_BYTES)}。文件读取后只存在于内存，不会上传到任何地方。`),
  );
  const fileInput = h('input', { type: 'file', hidden: true, tabindex: '-1', 'aria-hidden': 'true' });
  const fileSummary = h('div', { class: 'file-summary', hidden: true });
  const sourceIssue = h('p', { class: 'field-issue', role: 'alert' });

  const segText = h('button', { class: 'seg__item', type: 'button', onclick: () => setMode('text') }, icon('type', 18), '文本');
  const segFile = h('button', { class: 'seg__item', type: 'button', onclick: () => setMode('file') }, icon('file', 18), '文件');
  const seg = isRelay ? null : h('div', { class: 'seg', role: 'group', 'aria-label': '内容类型' }, segText, segFile);
  const sourcePanel = h('div', { class: 'stack stack--tight' });

  const relayCard = relayEntry
    ? h(
        'div',
        { class: 'file-summary' },
        h('div', { class: 'item__icon' }, icon(relayEntry.kind === KIND.FILE ? 'file' : 'type', 22)),
        h(
          'div',
          null,
          h('div', { class: 'file-summary__name' }, relayEntry.name || (relayEntry.kind === KIND.FILE ? '未命名文件' : '文本消息')),
          h('div', { class: 'file-summary__meta' }, `来自暂留区 · ${formatBytes(relayEntry.size)} · 将按下面的保护方式重新生成二维码`),
        ),
      )
    : null;

  // --- protection, options, summary ----------------------------------------

  const protectionLabel = h('span', { class: 'field__label', id: 'protection-label' }, '保护方式');
  const protectionSeg = h(
    'div',
    { class: 'seg', role: 'group', 'aria-labelledby': 'protection-label' },
    ...PROTECTION_OPTIONS.map(([value, label, iconName]) =>
      h('button', { class: 'seg__item', type: 'button', onclick: () => setProtection(value) }, icon(iconName, 18), label),
    ),
  );
  const protectionButtons = [...protectionSeg.children];
  const clearWarning = h(
    'div',
    { class: 'callout callout--warn' },
    icon('alert', 18),
    h('span', null, '不加密：无需口令，接收端直接扫描。拍到二维码的人可以读出内容，也可以伪造内容。敏感内容请改用「口令加密」。'),
  );

  const passphrase = createPassphraseField({
    generate: true,
    meter: true,
    hint: '接收端输入相同的口令即可：不区分大小写，空格和符号可以省略。默认每次生成新的一次性口令。',
    onEnter: start,
  });
  passphrase.value = generatePassphrase();

  const sizeSelect = optionSelect(SIZE_OPTIONS, app.settings.qrSize, (value) => {
    app.settings.qrSize = value;
    refresh();
  }, { label: '二维码尺寸' });
  const eccSelect = optionSelect(ECC_OPTIONS, app.settings.ecc, (value) => {
    app.settings.ecc = value;
    refresh();
  }, { label: '纠错级别' });
  const intervalSelect = optionSelect(INTERVAL_OPTIONS, app.settings.intervalMs, (value) => {
    app.settings.intervalMs = Number(value);
    refresh();
  }, { label: '切换间隔' });

  const summary = h('dl', { class: 'summary', hidden: true });
  const startButton = button('开始传输', { variant: 'primary', size: 'lg', iconName: 'send', block: true, disabled: true });
  startButton.addEventListener('click', start);

  // --- page ----------------------------------------------------------------

  const element = h(
    'div',
    { class: 'view' },
    h('div', { class: 'view__head' }, backControl(app), h('h1', { text: isRelay ? '转发暂留区内容' : '发送' })),
    h('section', { class: 'card stack' }, relayCard, seg, sourcePanel, sourceIssue),
    h(
      'section',
      { class: 'card stack' },
      h('div', { class: 'field' }, protectionLabel, protectionSeg),
      clearWarning,
      passphrase.element,
      h('details', { class: 'options' }, h('summary', { text: '二维码设置' }), h('div', { class: 'options__grid' }, field('二维码尺寸', sizeSelect), field('纠错级别', eccSelect), field('切换间隔', intervalSelect))),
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
    if (isRelay || busy || mode === next) return;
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
    const { head, tail } = fingerprintParts(picked.sha256Hex);
    fileSummary.append(
      h('div', { class: 'item__icon' }, icon('file', 22)),
      h(
        'div',
        { class: 'stack', style: { gap: '4px' } },
        h('div', { class: 'file-summary__name', style: { wordBreak: 'break-all' } }, picked.name),
        h('div', { class: 'file-summary__meta' }, `${formatBytes(picked.bytes.length)} · 校验码 ${head} ···· ${tail}`),
        h('div', null, button('更换文件', { size: 'sm', variant: 'ghost', onClick: () => fileInput.click() })),
      ),
    );
  }

  async function pickFile(file) {
    readToken += 1;
    const token = readToken;
    if (!file) return;
    if (picked) {
      wipe(picked.bytes);
      picked = null;
    }
    if (file.size > MAX_PLAINTEXT_BYTES) {
      pickedIssue = `文件过大（${formatBytes(file.size)}），最多 ${formatBytes(MAX_PLAINTEXT_BYTES)}。`;
      renderSource();
      refresh();
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const sha256Hex = bytesToHex(await sha256(bytes));
      if (token !== readToken) {
        wipe(bytes);
        return;
      }
      picked = { name: file.name, bytes, sha256Hex };
      pickedIssue = null;
    } catch {
      if (token === readToken) {
        pickedIssue = '无法读取这个文件，请换一个。';
        picked = null;
      }
    }
    renderSource();
    refresh();
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    void pickFile(file);
  });
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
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
    if (content.bytes.length > MAX_PLAINTEXT_BYTES) return { issue: `内容过大，最多 ${formatBytes(MAX_PLAINTEXT_BYTES)}。` };
    if (content.kind === KIND.TEXT && content.bytes.length > MAX_TEXT_BYTES) return { issue: `文本过长，最多 ${formatBytes(MAX_TEXT_BYTES)}。` };
    // Without a tag to carry, each frame has that much more room.
    const capacity = frameCapacity(presetById(app.settings.qrSize).version, app.settings.ecc, { encrypted: protection === 'passphrase' });
    const maxNameBytes = capacity.plaintextBytes - manifestPlaintextLength(0, 0) - MIN_CHUNK_BYTES;
    const nameBytes = content.kind === KIND.FILE ? encodeName(content.name, maxNameBytes).length : 0;
    try {
      return { capacity, plan: planTransfer(content.bytes.length, capacity, nameBytes) };
    } catch (error) {
      if (!(error instanceof CapacityError)) throw error;
      return {
        issue:
          error.code === 'FRAME_TOO_SMALL'
            ? '当前二维码尺寸与纠错级别的组合容量不足，请选择更大的尺寸或更低的纠错级别。'
            : '内容太大：在当前尺寸下需要超过 65535 帧，请选择更大的尺寸。',
      };
    }
  }

  function renderSummary(content, capacity, plan) {
    clear(summary);
    const intervalMs = app.settings.intervalMs;
    const cells = [
      ['保护方式', protection === 'passphrase' ? '口令加密' : '不加密'],
      ['帧数', String(plan.count)],
      ['每帧数据', `${plan.chunkSize} 字节`],
      ['二维码', `${capacity.modules}×${capacity.modules} · 纠错 ${capacity.ecc}`],
      ['每轮用时', formatDuration(plan.count * intervalMs)],
    ];
    if (content.kind === KIND.FILE && content.sha256Hex) {
      const { head, tail } = fingerprintParts(content.sha256Hex);
      cells.push(['校验码', `${head} ···· ${tail}`]);
    }
    for (const [term, detail] of cells) {
      summary.append(h('div', null, h('dt', { class: 'summary__dt' }, term), h('dd', { class: 'summary__dd mono' }, detail)));
    }
  }

  function refresh() {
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
    startButton.disabled = busy || !content || !result.plan || (protection === 'passphrase' && !passphrase.value);
    app.setViewDirty(!isRelay && Boolean(content));
  }

  async function start() {
    if (busy || startButton.disabled) return;
    const content = currentContent();
    if (!content) return;
    const encrypted = protection === 'passphrase';
    const code = passphrase.value;
    if (encrypted) {
      // A weak passphrase is allowed, but only once the operator has been told what it means.
      const strength = passphrase.strength;
      if (!strength.acceptable) {
        busy = true;
        startButton.disabled = true;
        const proceed = await app.confirm({
          title: '口令强度不足',
          message: `这个口令估算只有约 ${Math.round(strength.bits)} 位强度。拍到二维码的人可以不受限制地反复尝试口令，口令越弱越快被猜中，内容也就会泄露。建议点「生成」换一个一次性口令。仍要用这个口令传输吗？`,
          confirmLabel: '仍然传输',
          danger: true,
        });
        busy = false;
        refresh();
        if (!proceed) {
          passphrase.focus();
          return;
        }
      }
    }
    busy = true;
    startButton.disabled = true;
    clear(startButton);
    startButton.append(icon('send', 18), encrypted ? '正在加密并派生密钥…' : '正在生成二维码…');
    try {
      const contentFields = { kind: content.kind, name: content.name, bytes: content.bytes, version: presetById(app.settings.qrSize).version, ecc: app.settings.ecc };
      const session = encrypted
        ? await SenderSession.create({
            ...contentFields,
            passphrase: code,
            // A weak passphrase has been confirmed above, if there was one.
            allowWeakPassphrase: true,
          })
        : // No passphrase was chosen, which the page says plainly. Nothing is encrypted.
          await SenderSession.create({ ...contentFields, allowUnencrypted: true });
      // The session now reads these bytes on the stage view, which wipes them when it ends.
      handover = true;
      app.navigate('send-stage', {
        session,
        // Shown as it was typed, with its dashes if it has any: the receiver may type it either way.
        passphraseText: encrypted ? passphrase.raw : null,
        pinId: relayEntry ? relayEntry.id : null,
        bytesToWipe: relayEntry ? null : content.bytes,
      });
    } catch (error) {
      clear(startButton);
      startButton.append(icon('send', 18), '开始传输');
      startButton.disabled = false;
      busy = false;
      setText(sourceIssue, error instanceof Error && error.message ? `无法开始传输：${error.message}` : '无法开始传输，请重试。');
      app.toast('无法开始传输', 'danger');
    }
  }

  renderSegment();
  renderSource();
  renderProtection();
  refresh();
  const offMask = app.addMask(() => passphrase.mask());

  return {
    element,
    /** A protection choice made in the settings dialog shows here too, so that what this page
     *  shows is always what will be sent. */
    onSettingsClosed() {
      const next = app.settings.protection === 'passphrase' ? 'passphrase' : 'none';
      if (next === protection || busy) return;
      protection = next;
      renderProtection();
      refresh();
    },
    unmount() {
      offMask();
      if (picked) {
        if (!handover) wipe(picked.bytes);
        picked = null;
      }
      app.staging.unpin(relayEntry?.id);
      textArea.value = '';
    },
  };
}
