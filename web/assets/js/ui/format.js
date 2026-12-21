/** Human-readable sizes, durations and hashes. */

import { t } from './i18n.js';

const UNITS = ['B', 'KB', 'MB', 'GB'];

export function formatBytes(n) {
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${n} B`;
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${UNITS[unit]}`;
}

export function formatDuration(ms) {
  const total = Math.max(1, Math.ceil(ms / 1000));
  if (total < 60) return t('dur.s', { n: total });
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return total % 60 ? t('dur.ms', { m: minutes, s: total % 60 }) : t('dur.m', { m: minutes });
  return t('dur.h', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

/** Hours and minutes of a timestamp, in local time. */
export function formatClock(timestamp) {
  const date = new Date(timestamp);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The first and last `count` hex characters, uppercase, for a human to compare. */
export function fingerprintParts(hex, count = 4) {
  return { head: hex.slice(0, count).toUpperCase(), tail: hex.slice(-count).toUpperCase() };
}

/** Uppercase hex in groups of eight for display. */
export function formatHash(hex) {
  return hex.toUpperCase().replace(/(.{8})(?=.)/g, '$1 ');
}
