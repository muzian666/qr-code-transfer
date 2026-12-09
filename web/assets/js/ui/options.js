/** Option lists and a small select builder shared by the send view and settings. */

import { ECC_LEVELS, SIZE_PRESETS } from '../qr/capacity.js';
import { h } from './dom.js';

export const INTERVAL_OPTIONS = [
  [100, '很快 · 约 10 帧/秒'],
  [150, '快 · 约 6 帧/秒'],
  [250, '标准 · 约 3 帧/秒'],
  [400, '慢'],
  [700, '很慢'],
];

export const ECC_OPTIONS = [
  ['L', 'L · 容量最大'],
  ['M', 'M · 推荐'],
  ['Q', 'Q'],
  ['H', 'H · 容量最小'],
];

export const SIZE_OPTIONS = SIZE_PRESETS.map((preset) => [preset.id, `${preset.label} · ${preset.blurb}`]);

export const AUTO_WIPE_OPTIONS = [
  [5, '5 分钟'],
  [15, '15 分钟'],
  [30, '30 分钟'],
  [60, '60 分钟'],
  [0, '不自动清空'],
];

/** options: array of [value, label]. */
export function optionSelect(options, value, onChange, { label } = {}) {
  const el = h(
    'select',
    { class: 'select', 'aria-label': label ?? undefined },
    options.map(([optionValue, text]) =>
      h('option', { value: String(optionValue), selected: String(optionValue) === String(value), text }),
    ),
  );
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
