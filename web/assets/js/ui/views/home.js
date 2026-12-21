/** The start screen: choose to send or to receive. */

import { button, h, icon } from '../dom.js';

function choice({ iconName, title, text, onClick }) {
  const el = h(
    'button',
    { class: 'choice', type: 'button', onClick },
    h('span', { class: 'choice__icon' }, icon(iconName, 26)),
    h('span', { class: 'choice__title' }, title),
    h('span', { class: 'choice__text' }, text),
    h('span', { class: 'choice__more' }, '开始 ', icon('arrow-right', 16)),
  );
  return el;
}

const STEPS = [
  ['选方向', '一台设备选「发送」，另一台选「接收」。'],
  ['选保护方式', '默认不加密，接收端直接扫描；敏感内容可以选「口令加密」。'],
  ['扫码', '对准摄像头，多帧内容自动识别段序并循环。'],
  ['核对', '对照发送端的校验码，输入前后各 4 位。'],
];

const ASSURANCES = [
  ['lock', '可选的口令加密', '不加密时无需口令。选「口令加密」则由 Argon2id 派生密钥，AES-256-GCM 逐帧认证加密，没有口令，拍下二维码也读不出内容。'],
  ['shield-check', '不落盘', '没有 Cookie、本地存储或缓存。内容只存在于内存，刷新或关闭页面即销毁。'],
  ['hash', '人工核对', '接收端需要对照发送端核对 SHA-256 校验码，确认内容完全一致后才提供下载。'],
];

/** @param {import('../app.js').App} app */
export function createHomeView(app) {
  const stagingHint = h('div', { class: 'callout callout--info', style: { margin: '0 0 24px' }, hidden: true });

  function renderStagingHint() {
    const count = app.staging.count();
    stagingHint.hidden = count === 0;
    if (count === 0) return;
    stagingHint.replaceChildren(
      icon('inbox', 18),
      h('span', { style: { flex: '1' } }, `暂留区里有 ${count} 项已接收的内容，可以继续转发给下一台设备。`),
      button('打开暂留区', { size: 'sm', onClick: () => app.openStaging() }),
    );
  }

  const element = h(
    'div',
    { class: 'view' },
    h(
      'section',
      { class: 'hero' },
      h('p', { class: 'eyebrow' }, '离线传输 · 隔离网络 · 一次性口令'),
      h('h1', null, '把信息带进隔离的电脑'),
      h(
        'p',
        { class: 'lead' },
        '把文本或文件编码成一串二维码，用另一台设备的摄像头读取。默认不加密，也可以用口令加密；全程在本地完成，不经过网络，也不在磁盘上留下任何痕迹。',
      ),
    ),
    stagingHint,
    h(
      'div',
      { class: 'choice-grid' },
      choice({
        iconName: 'send',
        title: '发送',
        text: '把文本或文件变成二维码，循环显示，直到对方接收完成。默认不加密，也可以用口令加密。',
        onClick: () => app.navigate('send'),
      }),
      choice({
        iconName: 'scan',
        title: '接收',
        text: '用摄像头扫描二维码，加密的内容输入口令解密，再与发送端核对校验码。',
        onClick: () => app.navigate('receive'),
      }),
    ),
    h(
      'section',
      { class: 'home-section' },
      h('h2', null, '四步完成一次传输'),
      h(
        'ol',
        { class: 'steps', style: { listStyle: 'none', margin: '0', padding: '0' } },
        STEPS.map(([title, text]) => h('li', { class: 'step' }, h('strong', null, title), text)),
      ),
    ),
    h(
      'section',
      { class: 'home-section' },
      h('h2', null, '安全设计'),
      h(
        'div',
        { class: 'assurances' },
        ASSURANCES.map(([iconName, title, text]) =>
          h('div', { class: 'assurance' }, icon(iconName, 22), h('strong', null, title), text),
        ),
      ),
    ),
  );

  renderStagingHint();
  const unsubscribe = app.staging.subscribe(renderStagingHint);

  return {
    element,
    unmount() {
      unsubscribe();
    },
  };
}
