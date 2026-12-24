/** Option lists and a small select builder shared by the send view and settings. */

import { SIZE_PRESETS } from '../qr/capacity.js';
import { h } from './dom.js';
import { t } from './i18n.js';

/**
 * How a transfer is protected, as [value, key, icon]. The first is the
 * default: no passphrase and nothing encrypted, so nobody has to type anything
 * to receive. The second is a passphrase, without which the codes cannot be read.
 */
export const PROTECTION_OPTIONS = [
  ['none', 'opt.protection.none', 'zap'],
  ['passphrase', 'opt.protection.passphrase', 'lock'],
];
export const DEFAULT_PROTECTION = PROTECTION_OPTIONS[0][0];

export const INTERVAL_OPTIONS = [
  [100, 'opt.interval.100'],
  [150, 'opt.interval.150'],
  [250, 'opt.interval.250'],
  [400, 'opt.interval.400'],
  [700, 'opt.interval.700'],
];

/** How long each frame stays on screen by default: the slowest setting, for cameras that need the time. */
export const DEFAULT_INTERVAL_MS = INTERVAL_OPTIONS[INTERVAL_OPTIONS.length - 1][0];

export const ECC_OPTIONS = [
  ['L', 'opt.ecc.L'],
  ['M', 'opt.ecc.M'],
  ['Q', 'opt.ecc.Q'],
  ['H', 'opt.ecc.H'],
];

export const SIZE_OPTIONS = SIZE_PRESETS.map((preset) => [preset.id, `opt.size.${preset.id}`]);

export const AUTO_WIPE_OPTIONS = [
  [5, 'opt.autowipe.5'],
  [15, 'opt.autowipe.15'],
  [30, 'opt.autowipe.30'],
  [60, 'opt.autowipe.60'],
  [0, 'opt.autowipe.0'],
];

/**
 * options: array of [value, key], the key naming the string shown.
 * @param {Array<Array<string | number>>} options
 * @param {string | number} value
 * @param {(value: string) => void} onChange
 * @param {{ label?: string }} [meta]
 */
export function optionSelect(options, value, onChange, { label } = {}) {
  const el = h(
    'select',
    { class: 'select', 'aria-label': label ?? undefined },
    options.map(([optionValue, key]) =>
      h('option', { value: String(optionValue), selected: String(optionValue) === String(value), text: t(key) }),
    ),
  );
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
