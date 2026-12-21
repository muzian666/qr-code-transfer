/**
 * The staging area drawer. Cards are kept and refreshed in place, so a new
 * arrival never resets a checksum the user is half-way through typing.
 */

import { armedButton, clear, h, icon, setText } from './dom.js';
import { formatBytes } from './format.js';
import { closeButton } from './layers.js';
import { createItemCard } from './item-card.js';

/** @param {import('./app.js').App} app */
export function openStaging(app) {
  const cards = new Map();
  let unsubscribe = null;

  const releaseAll = () => {
    for (const card of cards.values()) card.release();
    cards.clear();
  };

  app.layers.openDrawer({
    label: '暂留区',
    onClose() {
      unsubscribe?.();
      releaseAll();
    },
    build(panel, close) {
      const countLabel = h('span', { class: 'faint', style: { fontSize: '14px', fontWeight: '400' } });
      const list = h('div', null);
      const clearAll = armedButton('清空全部', '确认清空全部', async () => {
        if (!(await app.confirmClear())) return;
        app.staging.clear();
        close();
      });

      function render() {
        const items = app.staging.list();
        setText(countLabel, items.length ? `${items.length} 项 · ${formatBytes(app.staging.totalBytes())}` : '');
        clearAll.disabled = items.length === 0;

        const live = new Set(items.map((entry) => entry.id));
        for (const [id, card] of cards) {
          if (live.has(id)) continue;
          card.release();
          card.element.remove();
          cards.delete(id);
        }

        clear(list);
        if (items.length === 0) {
          list.append(
            h(
              'div',
              { class: 'empty' },
              h('div', null, icon('inbox', 36)),
              h('p', null, '暂留区是空的'),
              h('p', { class: 'faint', style: { fontSize: '14px' } }, '接收到的内容会出现在这里，可以继续转发给下一台设备。'),
            ),
          );
          return;
        }
        for (const entry of items) {
          let card = cards.get(entry.id);
          if (!card) {
            card = createItemCard(app, entry.id);
            cards.set(entry.id, card);
          } else {
            card.refresh();
          }
          list.append(card.element);
        }
      }

      panel.append(
        h(
          'div',
          { class: 'drawer__head' },
          h('h2', { style: { display: 'inline' } }, '暂留区'),
          h('span', { style: { flex: '1' } }, countLabel),
          clearAll,
          closeButton(close),
        ),
        h('div', { class: 'drawer__body' }, list),
        h('div', { class: 'drawer__foot' }, '内容只保存在内存中，刷新或关闭页面即销毁。转发时可以重新选择是否加密。'),
      );

      render();
      unsubscribe = app.staging.subscribe(render);
    },
  });
}
