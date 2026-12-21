/**
 * The application shell: header, navigation, overlays, the staging area, the
 * receiver session that survives navigation, and the guards that destroy
 * everything on idle, on leaving, or on request.
 *
 * The page keeps no state anywhere but in the fields of this object.
 */

import { StagingStore } from '../core/staging.js';
import { ReceiverSession } from '../protocol/receiver.js';
import { DEFAULT_ECC, DEFAULT_SIZE_PRESET } from '../qr/capacity.js';
import { createDecoder } from '../qr/decode.js';
import { h, icon, setText } from './dom.js';
import { confirmDialog, createLayers } from './layers.js';
import { DEFAULT_PROTECTION } from './options.js';
import { setSoundEnabled } from './sound.js';
import { openSettings } from './settings-dialog.js';
import { openStaging } from './staging-drawer.js';
import { createToasts } from './toast.js';
import { createHomeView } from './views/home.js';
import { createReceiveView } from './views/receive.js';
import { createSendStageView } from './views/send-stage.js';
import { createSendView } from './views/send.js';

const VIEWS = {
  home: createHomeView,
  send: createSendView,
  'send-stage': createSendStageView,
  receive: createReceiveView,
};

/**
 * @type {{ autoWipeMinutes: number, maskOnBlur: boolean, sound: boolean, qrSize: string, ecc: string, intervalMs: number, protection: string }}
 */
export const DEFAULT_SETTINGS = Object.freeze({
  autoWipeMinutes: 15,
  maskOnBlur: true,
  sound: true,
  qrSize: DEFAULT_SIZE_PRESET,
  ecc: DEFAULT_ECC,
  intervalMs: 250,
  // No passphrase and nothing encrypted, until the operator chooses otherwise.
  protection: DEFAULT_PROTECTION,
});

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
const IDLE_WARN_BEFORE_MS = 60_000;
const IDLE_CHECK_MS = 5000;

export class App {
  constructor({ main, layerRoot, toastRoot, topbar, statusline }) {
    this.main = main;
    this.topbar = topbar;
    this.statusline = statusline;
    this.settings = { ...DEFAULT_SETTINGS };
    this.staging = new StagingStore();
    this.receiver = new ReceiverSession();
    this.decoder = createDecoder();
    /** The passphrase typed on the receive view, so that a wipe clears it too. */
    this.receivePassphrase = null;
    this.view = null;
    /** A transfer or a scan is running: the idle wipe must not fire. */
    this.busy = false;
    /** The current view holds content that would be lost on reload. */
    this.viewDirty = false;

    this._layers = createLayers(layerRoot);
    this.layers = this._layers;
    this._toasts = createToasts(toastRoot);
    this._masks = new Set();
    this._lastActivity = Date.now();
    this._idleWarned = false;

    this.applySettings();
  }

  start() {
    this._renderHeader();
    this._renderStatusLine();
    this._attachGuard();
    this.navigate('home');
  }

  // --- navigation -----------------------------------------------------------

  navigate(name, params) {
    const factory = VIEWS[name];
    if (!factory) throw new Error(`unknown view: ${name}`);
    if (this._layers.isOpen()) this._layers.close();
    // Cleared here, before the new view is built: a view may hold content from
    // the moment it is built, and the old one must not clear the flag on its way out.
    this.viewDirty = false;
    const next = factory(this, params);
    const previous = this.view;
    this.view = next;
    // The new view is built first, so it can take over resources (a pinned
    // staging item, the busy flag) before the old one lets go of them.
    this.main.replaceChildren(next.element);
    if (previous && typeof previous.unmount === 'function') previous.unmount();
    window.scrollTo(0, 0);
  }

  /** Re-enters the send view with a received item, to relay it on to another device. */
  forward(entry) {
    this.navigate('send', { forward: entry });
  }

  // --- services for views ---------------------------------------------------

  toast(message, kind = 'info', duration) {
    this._toasts.show(message, kind, duration);
  }

  confirm(options) {
    return confirmDialog(this._layers, options);
  }

  /** Confirmation for emptying the staging area only. */
  async confirmClear() {
    const count = this.staging.count();
    if (count === 0) return true;
    return this.confirm({
      title: '清空暂留区',
      message: `暂留区里的 ${count} 项内容将立即销毁，无法恢复。`,
      confirmLabel: '清空',
      danger: true,
    });
  }

  openStaging() {
    openStaging(this);
  }

  /** The view behind the dialog is told when it closes, in case a setting it shows has changed. */
  openSettings() {
    openSettings(this, () => this.view?.onSettingsClosed?.());
  }

  /** Registers a callback that re-hides sensitive content. Returns its removal. */
  addMask(callback) {
    this._masks.add(callback);
    return () => this._masks.delete(callback);
  }

  maskAll() {
    if (!this.settings.maskOnBlur) return;
    for (const callback of this._masks) {
      try {
        callback();
      } catch {
        // Masking is best effort; one failing component must not block the others.
      }
    }
  }

  setBusy(busy) {
    this.busy = busy;
    if (busy) this.idleReset();
  }

  setViewDirty(dirty) {
    this.viewDirty = dirty;
  }

  applySettings() {
    setSoundEnabled(this.settings.sound);
  }

  idleReset() {
    this._lastActivity = Date.now();
    this._idleWarned = false;
  }

  /** Content that took work to produce and that a reload would lose. */
  hasWork() {
    return this.staging.count() > 0 || this.viewDirty;
  }

  /** Everything a wipe would destroy: the work above, plus a typed passphrase. */
  hasContent() {
    return this.hasWork() || this.receivePassphrase !== null;
  }

  // --- destroying everything ------------------------------------------------

  async requestWipe() {
    if (!this.hasContent() && !this.busy) {
      this.toast('当前没有需要清空的内容。', 'info');
      return;
    }
    const confirmed = await this.confirm({
      title: '清空全部内容',
      message: '暂留区、口令和当前输入都会立即销毁，无法恢复。确定要清空吗？',
      confirmLabel: '全部清空',
      danger: true,
    });
    if (confirmed) this.wipe('manual');
  }

  wipe(reason) {
    this._destroy();
    this.navigate('home');
    this.idleReset();
    if (reason === 'idle') this.toast('长时间没有操作，已自动清空全部内容。', 'warn');
    else if (reason === 'manual') this.toast('已清空全部内容。', 'ok');
  }

  _destroy() {
    this._layers.close();
    const view = this.view;
    this.view = null;
    if (view && typeof view.unmount === 'function') view.unmount();
    // Nothing sensitive may stay attached to the document, even on the way out.
    this.main.replaceChildren();
    this.staging.clear();
    this.receiver.dispose();
    this.receiver = new ReceiverSession();
    this.receivePassphrase = null;
    this.busy = false;
    this.viewDirty = false;
    this._masks.clear();
  }

  // --- header and status line ------------------------------------------------

  _renderHeader() {
    const byId = (id) => this.topbar.ownerDocument.getElementById(id);
    byId('staging-icon').append(icon('inbox', 18));
    byId('settings-icon').append(icon('settings', 18));
    byId('wipe-icon').append(icon('eraser', 18));
    byId('btn-home').addEventListener('click', () => this.navigate('home'));
    byId('btn-staging').addEventListener('click', () => this.openStaging());
    byId('btn-settings').addEventListener('click', () => this.openSettings());
    byId('btn-wipe').addEventListener('click', () => void this.requestWipe());

    const badge = byId('staging-count');
    const renderBadge = () => {
      const count = this.staging.count();
      badge.hidden = count === 0;
      setText(badge, count > 99 ? '99+' : String(count));
    };
    renderBadge();
    this.staging.subscribe(renderBadge);
  }

  _renderStatusLine() {
    const secure = window.isSecureContext;
    const camera = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
    let context;
    if (!secure) {
      context = '非安全上下文：请通过 localhost 或 HTTPS 访问，否则浏览器不允许使用摄像头';
      this.statusline.classList.add('statusline--warn');
    } else if (!camera) {
      context = '当前浏览器不支持调用摄像头，可用图片识别';
    } else {
      context = '安全上下文 · 摄像头可用';
    }
    const item = (text) => h('span', { class: 'statusline__item' }, h('span', { class: 'statusline__dot' }), text);
    this.statusline.append(item(context), item('内容只在内存中处理'), item('刷新或关闭页面即销毁'));
  }

  // --- guards ------------------------------------------------------------------

  _attachGuard() {
    const bump = () => this.idleReset();
    for (const type of ACTIVITY_EVENTS) {
      document.addEventListener(type, bump, { passive: true, capture: true });
    }

    // Leaving the window hides whatever was revealed; coming back checks the idle time.
    window.addEventListener('blur', () => this.maskAll());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.maskAll();
      else this._checkIdle();
    });

    // Nothing may outlive the page.
    window.addEventListener('pagehide', () => this._destroy());
    // A page restored from the back/forward cache comes back emptied; start over cleanly.
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && !this.view) this.navigate('home');
    });
    window.addEventListener('beforeunload', (event) => {
      // A passphrase on its own is not worth a prompt: it is not the user's work.
      if (!this.hasWork() && !this.busy) return;
      event.preventDefault();
      event.returnValue = '';
    });

    setInterval(() => this._checkIdle(), IDLE_CHECK_MS);
  }

  _checkIdle() {
    const limit = this.settings.autoWipeMinutes * 60_000;
    if (!limit || this.busy || !this.hasContent()) return;
    const idle = Date.now() - this._lastActivity;
    if (idle >= limit) {
      this.wipe('idle');
      return;
    }
    if (limit - idle <= IDLE_WARN_BEFORE_MS && !this._idleWarned) {
      this._idleWarned = true;
      this.toast('再有 1 分钟没有操作，将自动清空全部内容。', 'warn', 8000);
    }
  }
}
