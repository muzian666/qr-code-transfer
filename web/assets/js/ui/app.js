/**
 * The application shell: header, navigation, overlays, the staging area, the
 * receiver session (which keeps what has arrived and forgets what has not
 * once the receive view is left), and the guards that destroy everything on
 * idle, on leaving, or on request.
 *
 * The page keeps no state anywhere but in the fields of this object.
 */

import { StagingStore } from '../core/staging.js';
import { ReceiverSession } from '../protocol/receiver.js';
import { DEFAULT_ECC, DEFAULT_SIZE_PRESET } from '../qr/capacity.js';
import { createDecoder } from '../qr/decode.js';
import { h, icon, setText } from './dom.js';
import { getLang, setLang, t } from './i18n.js';
import { confirmDialog, createLayers } from './layers.js';
import { DEFAULT_INTERVAL_MS, DEFAULT_PROTECTION } from './options.js';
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
 * @type {{ autoWipeMinutes: number, maskOnBlur: boolean, sound: boolean, qrSize: string, ecc: string, intervalMs: number, protection: string, checkTexts: boolean }}
 */
export const DEFAULT_SETTINGS = Object.freeze({
  autoWipeMinutes: 15,
  maskOnBlur: true,
  sound: true,
  qrSize: DEFAULT_SIZE_PRESET,
  ecc: DEFAULT_ECC,
  intervalMs: DEFAULT_INTERVAL_MS,
  // No passphrase and nothing encrypted, until the operator chooses otherwise.
  protection: DEFAULT_PROTECTION,
  // A file always waits for its check code; a text waits too only when this is on.
  checkTexts: false,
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
    /** Where the page is, so that a language switch can rebuild the same view. */
    this._lastNav = { name: 'home', params: {} };
    /** Set by a view that runs something which must not be cut short: a transfer or a scan. */
    this._busy = false;
    /** Work in flight that holds the page the same way, each with its own token (see hold()). */
    this._holds = new Set();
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
    this._applyDocumentLanguage();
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
    this._lastNav = { name, params };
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
      title: t('app.clearStaging.title'),
      message: t('app.clearStaging.message', { count }),
      confirmLabel: t('app.clearStaging.confirm'),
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

  /** The header button: switch between English and Chinese, and say so everywhere. */
  switchLanguage() {
    setLang(getLang() === 'zh' ? 'en' : 'zh');
    this._applyLanguage();
  }

  /**
   * The words are baked into the interface when it is built. The shell is
   * rebuilt at once; the start screen and the sending form are cheap to
   * rebuild and lose nothing, so they are rebuilt too, the form handing its
   * draft across (see the snapshot in views/send.js). The receive view keeps
   * what it has already listed, and the stage view must not disturb a running
   * transfer, so both take on the new language the next time they are built.
   */
  _applyLanguage() {
    this._applyDocumentLanguage();
    this._renderHeaderStrings();
    this._renderStatusLine();
    const { name, params } = this._lastNav;
    if ((name === 'home' || name === 'send') && !this.busy) {
      const { restore, ...rest } = params ?? {};
      const snapshot = this.view?.snapshot?.();
      this.navigate(name, snapshot ? { ...rest, restore: snapshot } : rest);
    }
  }

  /** The language of the document itself: the tab title and the lang attribute. */
  _applyDocumentLanguage() {
    document.documentElement.lang = getLang() === 'zh' ? 'zh-CN' : 'en';
    document.title = t('doc.title');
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

  /** A view that runs a transfer or a scan holds the page for as long as it lasts. */
  setBusy(busy) {
    this._busy = busy;
    // A scan or a transfer can outlast the idle time with nobody touching the
    // page, so the idle time is counted afresh when it ends: what has just been
    // received is not wiped at the next check for having taken long to arrive.
    this.idleReset();
  }

  /**
   * Holds the page for work in flight: a file being read, the codes of a
   * transfer being prepared. The idle wipe waits, a wipe is offered, and a
   * view is not rebuilt under it. Returns the function that lets go.
   */
  hold() {
    const token = Symbol('hold');
    this._holds.add(token);
    this.idleReset();
    return () => this._holds.delete(token);
  }

  /** A transfer, a scan or work in flight is running: the idle wipe must not fire. */
  get busy() {
    return this._busy || this._holds.size > 0;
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

  /**
   * Content that took work to produce and that a reload would lose: staged
   * items, a draft, and every transfer that has not arrived yet, wherever it
   * is on the page.
   */
  hasWork() {
    return this.staging.count() > 0 || this.viewDirty || this.receiver.pending().length > 0;
  }

  /** Everything a wipe would destroy: the work above, plus a typed passphrase. */
  hasContent() {
    return this.hasWork() || this.receivePassphrase !== null;
  }

  // --- destroying everything ------------------------------------------------

  async requestWipe() {
    if (!this.hasContent() && !this.busy) {
      this.toast(t('app.wipe.nothing'), 'info');
      return;
    }
    const confirmed = await this.confirm({
      title: t('app.wipe.title'),
      message: t('app.wipe.message'),
      confirmLabel: t('app.wipe.confirm'),
      danger: true,
    });
    if (confirmed) this.wipe('manual');
  }

  wipe(reason) {
    this._destroy();
    this.navigate('home');
    this.idleReset();
    if (reason === 'idle') this.toast(t('app.wipe.idle'), 'warn');
    else if (reason === 'manual') this.toast(t('app.wipe.done'), 'ok');
  }

  _destroy() {
    this._layers.close();
    const view = this.view;
    // Said first, so that a view letting go knows the page is being emptied.
    this.view = null;
    if (view && typeof view.unmount === 'function') view.unmount();
    // Nothing sensitive may stay attached to the document, even on the way out.
    this.main.replaceChildren();
    this.staging.clear();
    this.receiver.dispose();
    this.receiver = new ReceiverSession();
    this.receivePassphrase = null;
    this._busy = false;
    this._holds.clear();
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
    byId('btn-lang').addEventListener('click', () => this.switchLanguage());
    byId('btn-wipe').addEventListener('click', () => void this.requestWipe());

    const badge = byId('staging-count');
    const renderBadge = () => {
      const count = this.staging.count();
      badge.hidden = count === 0;
      setText(badge, count > 99 ? '99+' : String(count));
    };
    renderBadge();
    this.staging.subscribe(renderBadge);
    this._renderHeaderStrings();
  }

  /** The words of the header, which the language button rewrites. */
  _renderHeaderStrings() {
    const byId = (id) => this.topbar.ownerDocument.getElementById(id);
    setText(byId('brand-name'), t('brand.name'));
    setText(byId('brand-tag'), t('brand.tag'));
    setText(byId('staging-label'), t('top.staging'));
    setText(byId('settings-label'), t('top.settings'));
    setText(byId('wipe-label'), t('top.wipe'));
    setText(byId('lang-label'), t('top.language'));
    const home = byId('btn-home');
    home.title = t('brand.homeTitle');
    home.setAttribute('aria-label', t('brand.homeAria'));
    byId('btn-staging').title = t('top.stagingTitle');
    byId('btn-settings').title = t('top.settings');
    byId('btn-lang').title = t('top.languageTitle');
    byId('btn-wipe').title = t('top.wipeTitle');
    this.topbar.querySelector('.topbar__actions')?.setAttribute('aria-label', t('top.actions'));
  }

  _renderStatusLine() {
    const secure = window.isSecureContext;
    const camera = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
    let context;
    if (!secure) {
      context = t('status.insecure');
      this.statusline.classList.add('statusline--warn');
    } else if (!camera) {
      context = t('status.noCamera');
    } else {
      context = t('status.ok');
    }
    const item = (text) => h('span', { class: 'statusline__item' }, h('span', { class: 'statusline__dot' }), text);
    this.statusline.replaceChildren(item(context), item(t('status.memory')), item(t('status.volatile')));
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
      this.toast(t('app.idleWarn'), 'warn', 8000);
    }
  }
}
