/**
 * Entry point. The whole application lives in memory, in the App object; the
 * page uses no storage of any kind and makes no network requests.
 */

import { App } from './ui/app.js';

const app = new App({
  main: document.getElementById('main'),
  layerRoot: document.getElementById('layer-root'),
  toastRoot: document.getElementById('toast-root'),
  topbar: document.getElementById('topbar'),
  statusline: document.getElementById('statusline'),
});
app.start();
