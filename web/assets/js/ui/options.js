/** Option lists and a small select builder shared by the send view and settings. */

import { ECC_LEVELS, SIZE_PRESETS } from '../qr/capacity.js';
import { h } from './dom.js';

/**
 * How a transfer is protected, as [value, label, icon]. The first is the
 * default: no passphrase and nothing encrypted, so nobody has to type anything
 * to receive. The second is a passphrase, without which the codes cannot be read.
 */
export const PROTECTION_OPTIONS = [
  ['none', '不加密', 'zap'],
  ['passphrase', '口令加密', 'lock'],
];
export const DEFAULT_PROTECTION = PROTECTION_OPTIONS[0][0];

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

/**
 * options: array of [value, label].
 * @param {Array<Array<string | number>>} options
 * @param {string | number} value
 * @param {(value: string) => void} onChange
 * @param {{ label?: string }} [meta]
 */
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
