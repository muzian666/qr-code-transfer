/** The start screen: choose to send or to receive. */

import { button, h, icon } from '../dom.js';
import { t } from '../i18n.js';

function choice({ iconName, title, text, onClick }) {
  const el = h(
    'button',
    { class: 'choice', type: 'button', onClick },
    h('span', { class: 'choice__icon' }, icon(iconName, 26)),
    h('span', { class: 'choice__title' }, title),
    h('span', { class: 'choice__text' }, text),
    h('span', { class: 'choice__more' }, t('home.choiceMore'), icon('arrow-right', 16)),
  );
  return el;
}

const STEPS = [
  ['home.steps.1.title', 'home.steps.1.text'],
  ['home.steps.2.title', 'home.steps.2.text'],
  ['home.steps.3.title', 'home.steps.3.text'],
  ['home.steps.4.title', 'home.steps.4.text'],
];

const ASSURANCES = [
  ['lock', 'home.assure.1.title', 'home.assure.1.text'],
  ['shield-check', 'home.assure.2.title', 'home.assure.2.text'],
  ['hash', 'home.assure.3.title', 'home.assure.3.text'],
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
      h('span', { style: { flex: '1' } }, t('home.stagingHint', { count })),
      button(t('home.openStaging'), { size: 'sm', onClick: () => app.openStaging() }),
    );
  }

  const element = h(
    'div',
    { class: 'view' },
    h(
      'section',
      { class: 'hero' },
      h('p', { class: 'eyebrow' }, t('home.eyebrow')),
      h('h1', null, t('home.title')),
      h('p', { class: 'lead' }, t('home.lead')),
    ),
    stagingHint,
    h(
      'div',
      { class: 'choice-grid' },
      choice({
        iconName: 'send',
        title: t('home.send.title'),
        text: t('home.send.text'),
        onClick: () => app.navigate('send'),
      }),
      choice({
        iconName: 'scan',
        title: t('home.receive.title'),
        text: t('home.receive.text'),
        onClick: () => app.navigate('receive'),
      }),
    ),
    h(
      'section',
      { class: 'home-section' },
      h('h2', null, t('home.steps.title')),
      h(
        'ol',
        { class: 'steps', style: { listStyle: 'none', margin: '0', padding: '0' } },
        STEPS.map(([titleKey, textKey]) => h('li', { class: 'step' }, h('strong', null, t(titleKey)), t(textKey))),
      ),
    ),
    h(
      'section',
      { class: 'home-section' },
      h('h2', null, t('home.assurances.title')),
      h(
        'div',
        { class: 'assurances' },
        ASSURANCES.map(([iconName, titleKey, textKey]) =>
          h('div', { class: 'assurance' }, icon(iconName, 22), h('strong', null, t(titleKey)), t(textKey)),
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
