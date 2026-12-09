/**
 * Saving a received file. The browser is told to download rather than open,
 * and the type is forced to a byte stream so nothing received is ever
 * rendered as a page.
 */

import { h } from './dom.js';

export function downloadBytes(bytes, name) {
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
