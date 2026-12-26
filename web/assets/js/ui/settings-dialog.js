/**
 * Settings for this page only. Nothing here is persisted: the page keeps no
 * cookies and no local storage, so a reload returns to the defaults.
 */

import { ECC_OPTIONS, INTERVAL_OPTIONS, PROTECTION_OPTIONS, SIZE_OPTIONS, AUTO_WIPE_OPTIONS, optionSelect } from './options.js';
import { h } from './dom.js';
import { t } from './i18n.js';
import { closeButton, createSwitch } from './layers.js';

function setting(title, description, control) {
  return h(
    'div',
    { class: 'setting' },
    h('div', { class: 'setting__text' }, h('strong', { text: title }), h('span', { text: description })),
    control,
  );
}

/**
 * @param {import('./app.js').App} app
 * @param {() => void} onClose called when the dialog goes, so that a view showing one of these settings can catch up
 */
export function openSettings(app, onClose) {
  app.layers.openDialog({
    label: t('settings.title'),
    onClose,
    build(panel, close) {
      const settings = app.settings;
      panel.append(
        h('div', { class: 'dialog__head' }, h('h2', { text: t('settings.title') }), closeButton(close)),
        h(
          'div',
          { class: 'dialog__body' },
          setting(
            t('settings.autowipe.title'),
            t('settings.autowipe.desc'),
            optionSelect(AUTO_WIPE_OPTIONS, settings.autoWipeMinutes, (value) => {
              settings.autoWipeMinutes = Number(value);
              app.idleReset();
            }, { label: t('settings.autowipe.title') }),
          ),
          setting(
            t('settings.mask.title'),
            t('settings.mask.desc'),
            createSwitch({
              label: t('settings.mask.title'),
              checked: settings.maskOnBlur,
              onChange: (next) => {
                settings.maskOnBlur = next;
              },
            }),
          ),
          setting(
            t('settings.sound.title'),
            t('settings.sound.desc'),
            createSwitch({
              label: t('settings.sound.title'),
              checked: settings.sound,
              onChange: (next) => {
                settings.sound = next;
                app.applySettings();
              },
            }),
          ),
          setting(
            t('settings.checkTexts.title'),
            t('settings.checkTexts.desc'),
            createSwitch({
              label: t('settings.checkTexts.title'),
              checked: settings.checkTexts,
              onChange: (next) => {
                settings.checkTexts = next;
              },
            }),
          ),
          setting(
            t('settings.size.title'),
            t('settings.size.desc'),
            optionSelect(SIZE_OPTIONS, settings.qrSize, (value) => {
              settings.qrSize = value;
            }, { label: t('settings.size.title') }),
          ),
          setting(
            t('settings.ecc.title'),
            t('settings.ecc.desc'),
            optionSelect(ECC_OPTIONS, settings.ecc, (value) => {
              settings.ecc = value;
            }, { label: t('settings.ecc.title') }),
          ),
          setting(
            t('word.protection'),
            t('settings.protection.desc'),
            optionSelect(PROTECTION_OPTIONS, settings.protection, (value) => {
              settings.protection = value;
            }, { label: t('word.protection') }),
          ),
          setting(
            t('settings.interval.title'),
            t('settings.interval.desc'),
            optionSelect(INTERVAL_OPTIONS, settings.intervalMs, (value) => {
              settings.intervalMs = Number(value);
            }, { label: t('settings.interval.title') }),
          ),
          h(
            'p',
            { class: 'callout callout--info' },
            t('settings.note'),
          ),
          h(
            'div',
            { class: 'dialog__actions' },
            h('button', { class: 'btn btn--primary', type: 'button', onClick: close }, t('act.done')),
          ),
        ),
      );
    },
  });
}
