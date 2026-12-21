/**
 * Settings for this page only. Nothing here is persisted: the page keeps no
 * cookies and no local storage, so a reload returns to the defaults.
 */

import { ECC_OPTIONS, INTERVAL_OPTIONS, PROTECTION_OPTIONS, SIZE_OPTIONS, AUTO_WIPE_OPTIONS, optionSelect } from './options.js';
import { h } from './dom.js';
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
    label: '设置',
    onClose,
    build(panel, close) {
      const settings = app.settings;
      panel.append(
        h('div', { class: 'dialog__head' }, h('h2', { text: '设置' }), closeButton(close)),
        h(
          'div',
          { class: 'dialog__body' },
          setting(
            '无操作时自动清空',
            '到达时间后销毁暂留区和口令；传输进行中不会触发。',
            optionSelect(AUTO_WIPE_OPTIONS, settings.autoWipeMinutes, (value) => {
              settings.autoWipeMinutes = Number(value);
              app.idleReset();
            }, { label: '无操作时自动清空' }),
          ),
          setting(
            '离开窗口时遮蔽敏感内容',
            '切到其他窗口或标签页时，自动重新隐藏已显示的文本和口令。',
            createSwitch({
              label: '离开窗口时遮蔽敏感内容',
              checked: settings.maskOnBlur,
              onChange: (next) => {
                settings.maskOnBlur = next;
              },
            }),
          ),
          setting(
            '提示音',
            '接收完成或校验不一致时播放简短提示音。',
            createSwitch({
              label: '提示音',
              checked: settings.sound,
              onChange: (next) => {
                settings.sound = next;
                app.applySettings();
              },
            }),
          ),
          setting(
            '默认二维码尺寸',
            '尺寸越大每帧承载越多，但对屏幕和摄像头的要求越高。',
            optionSelect(SIZE_OPTIONS, settings.qrSize, (value) => {
              settings.qrSize = value;
            }, { label: '默认二维码尺寸' }),
          ),
          setting(
            '默认纠错级别',
            '级别越高越耐污损，可容纳的数据越少。',
            optionSelect(ECC_OPTIONS, settings.ecc, (value) => {
              settings.ecc = value;
            }, { label: '默认纠错级别' }),
          ),
          setting(
            '保护方式',
            '不加密：无需口令，接收端直接扫描，但拍到二维码的人可以读出内容，也能伪造内容。口令加密：接收端必须输入发送端的口令。',
            optionSelect(PROTECTION_OPTIONS, settings.protection, (value) => {
              settings.protection = value;
            }, { label: '保护方式' }),
          ),
          setting(
            '默认切换间隔',
            '发送端每一帧停留的时间。接收端识别困难时调慢。',
            optionSelect(INTERVAL_OPTIONS, settings.intervalMs, (value) => {
              settings.intervalMs = Number(value);
            }, { label: '默认切换间隔' }),
          ),
          h(
            'p',
            { class: 'callout callout--info' },
            '设置只在本次打开期间有效。页面不使用 Cookie、本地存储或任何缓存，刷新后一切恢复默认。',
          ),
          h(
            'div',
            { class: 'dialog__actions' },
            h('button', { class: 'btn btn--primary', type: 'button', onClick: close }, '完成'),
          ),
        ),
      );
    },
  });
}
