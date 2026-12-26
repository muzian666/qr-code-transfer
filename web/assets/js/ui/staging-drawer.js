/**
 * The staging area drawer. Cards are kept and refreshed in place, so a new
 * arrival never resets a checksum the user is half-way through typing.
 */

import { armedButton, assetIcon, clear, h, setText } from './dom.js';
import { formatBytes } from './format.js';
import { t } from './i18n.js';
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
    label: t('staging.title'),
    onClose() {
      unsubscribe?.();
      releaseAll();
    },
    build(panel, close) {
      const countLabel = h('span', { class: 'faint', style: { fontSize: '14px', fontWeight: '400' } });
      const list = h('div', null);
      const clearAll = armedButton(t('staging.clearAll'), t('staging.clearAllConfirm'), async () => {
        if (!(await app.confirmClear())) return;
        app.staging.clear();
        close();
      });

      function render() {
        const items = app.staging.list();
        setText(countLabel, items.length ? t('staging.count', { n: items.length, bytes: formatBytes(app.staging.totalBytes()) }) : '');
        clearAll.disabled = items.length === 0;

        const live = new Set(items.map((entry) => entry.id));
        for (const [id, card] of cards) {
          if (live.has(id)) continue;
          card.remove();
          cards.delete(id);
        }

        clear(list);
        if (items.length === 0) {
          list.append(
            h(
              'div',
              { class: 'empty' },
              h('div', { class: 'empty__icon' }, assetIcon('empty-staging', 56)),
              h('p', null, t('staging.empty')),
              h('p', { class: 'faint', style: { fontSize: '14px' } }, t('staging.emptyHint')),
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
          h('h2', { style: { display: 'inline' } }, t('staging.title')),
          h('span', { style: { flex: '1' } }, countLabel),
          clearAll,
          closeButton(close),
        ),
        h('div', { class: 'drawer__body' }, list),
        h('div', { class: 'drawer__foot' }, t('staging.foot')),
      );

      render();
      unsubscribe = app.staging.subscribe(render);
    },
  });
}
