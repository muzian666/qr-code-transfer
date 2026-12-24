/**
 * Stand-ins for the browser, so the page's own drawing and interface code can
 * run in Node: a canvas that is nothing but an RGBA bitmap, and a document
 * with elements, attributes, events and tree structure.
 *
 * There is no layout here. Boxes are empty, so anything that depends on real
 * pixels or real sizes is for a browser to verify. The stand-ins are strict
 * where it matters: a call with arguments of the wrong shape throws, as it
 * would in a browser.
 */

// ----- canvas -----------------------------------------------------------------

export class ImageDataStandIn {
  constructor(data, width, height) {
    if (!(data instanceof Uint8ClampedArray)) throw new TypeError('pixel data must be a Uint8ClampedArray');
    if (!Number.isInteger(width) || !Number.isInteger(height) || data.length !== width * height * 4) {
      throw new TypeError('pixel data does not match the image size');
    }
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

/** The bitmap behind every canvas, keyed by the canvas itself. */
const bitmaps = new WeakMap();

const COLOUR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function parseColor(color) {
  const match = typeof color === 'string' ? color.match(COLOUR) : null;
  if (!match) throw new TypeError(`unsupported colour: ${color}`);
  const hex = match[1].length === 3 ? [...match[1]].map((c) => c + c).join('') : match[1];
  return [0, 2, 4].map((o) => Number.parseInt(hex.slice(o, o + 2), 16));
}

/** What drawImage reads: a canvas, or anything that shows a canvas, such as a video. */
function shownBitmap(source) {
  if (source && typeof source._bitmap === 'function') return source._bitmap();
  return bitmaps.get(source) ?? null;
}

function attachCanvas(canvas) {
  const bitmap = { width: 300, height: 150, data: new Uint8ClampedArray(300 * 150 * 4) };
  bitmaps.set(canvas, bitmap);
  const context = {
    imageSmoothingEnabled: true,
    fillStyle: '#000000',
    putImageData(image, dx, dy) {
      if (!(image instanceof ImageDataStandIn)) throw new TypeError('putImageData needs an ImageData');
      for (let y = 0; y < image.height; y += 1) {
        for (let x = 0; x < image.width; x += 1) {
          const from = (y * image.width + x) * 4;
          const to = ((dy + y) * bitmap.width + (dx + x)) * 4;
          bitmap.data.set(image.data.subarray(from, from + 4), to);
        }
      }
    },
    fillRect(x, y, width, height) {
      const [r, g, b] = parseColor(this.fillStyle);
      for (let py = y; py < y + height; py += 1) {
        for (let px = x; px < x + width; px += 1) {
          const o = (py * bitmap.width + px) * 4;
          bitmap.data[o] = r;
          bitmap.data[o + 1] = g;
          bitmap.data[o + 2] = b;
          bitmap.data[o + 3] = 255;
        }
      }
    },
    /** Nearest neighbour, which is what the page asks the browser for. */
    drawImage(source, dx, dy, width, height) {
      const from = shownBitmap(source);
      if (!from) throw new TypeError('drawImage needs a canvas or a video that is playing');
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const read = (Math.floor((y * from.height) / height) * from.width + Math.floor((x * from.width) / width)) * 4;
          const write = ((dy + y) * bitmap.width + (dx + x)) * 4;
          bitmap.data.set(from.data.subarray(read, read + 4), write);
        }
      }
    },
    getImageData(x, y, width, height) {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let row = 0; row < height; row += 1) {
        const from = ((y + row) * bitmap.width + x) * 4;
        data.set(bitmap.data.subarray(from, from + width * 4), row * width * 4);
      }
      return new ImageDataStandIn(data, width, height);
    },
  };
  const resize = (dimension, value) => {
    if (!Number.isInteger(value) || value < 0) throw new RangeError('bad canvas size');
    bitmap[dimension] = value;
    // Resizing clears the canvas, as it does in a browser.
    bitmap.data = new Uint8ClampedArray(bitmap.width * bitmap.height * 4);
  };
  canvas.getContext = (kind) => {
    if (kind !== '2d') throw new TypeError('only a 2D context exists in this stand-in');
    return context;
  };
  canvas._bitmap = () => bitmap;
  Object.defineProperties(canvas, {
    width: { get: () => bitmap.width, set: (value) => resize('width', value), enumerable: true, configurable: true },
    height: { get: () => bitmap.height, set: (value) => resize('height', value), enumerable: true, configurable: true },
  });
  return canvas;
}

/** A canvas on its own, for code that does not need it to sit in a document. */
export function createCanvas() {
  return attachCanvas({ style: {} });
}

// ----- events -----------------------------------------------------------------

export class StandInEvent {
  constructor(type, { bubbles = false, cancelable = false, ...properties } = {}) {
    this.type = type;
    this.bubbles = bubbles;
    this.cancelable = cancelable;
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    Object.assign(this, properties);
  }

  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
}

export class StandInEventTarget {
  constructor() {
    this._listeners = new Map();
  }

  addEventListener(type, handler, options) {
    if (typeof handler !== 'function') throw new TypeError('a listener must be a function');
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    const capture = typeof options === 'object' && options !== null ? Boolean(options.capture) : Boolean(options);
    this._listeners.get(type).add({ handler, capture });
  }

  removeEventListener(type, handler) {
    for (const listener of this._listeners.get(type) ?? []) {
      if (listener.handler === handler) this._listeners.get(type).delete(listener);
    }
  }

  /** Capture from the outside in, the target itself, then bubbling back out. */
  dispatchEvent(event) {
    if (!event.target) event.target = this;
    const chain = [];
    for (let node = this; node; node = node._eventParent) chain.unshift(node);
    const run = (node, capture) => {
      for (const listener of [...(node._listeners.get(event.type) ?? [])]) {
        if (listener.capture !== capture) continue;
        event.currentTarget = node;
        listener.handler.call(node, event);
      }
    };
    for (const node of chain.slice(0, -1)) run(node, true);
    run(this, true);
    run(this, false);
    if (event.bubbles) for (const node of chain.slice(0, -1).reverse()) run(node, false);
    return !event.defaultPrevented;
  }
}

// ----- nodes ------------------------------------------------------------------

export class StandInNode extends StandInEventTarget {
  constructor() {
    super();
    this.childNodes = [];
    this.parentNode = null;
  }

  get _eventParent() {
    return this.parentNode;
  }

  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
  }

  get ownerDocument() {
    for (let node = this; node; node = node.parentNode) if (node.nodeType === 9) return node;
    return null;
  }

  get isConnected() {
    return this.ownerDocument !== null;
  }

  appendChild(node) {
    if (!(node instanceof StandInNode)) throw new TypeError('only nodes can be appended');
    node.remove();
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  removeChild(node) {
    const index = this.childNodes.indexOf(node);
    if (index < 0) throw new Error('the node is not a child of this one');
    this.childNodes.splice(index, 1);
    node.parentNode = null;
    const document = this.ownerDocument;
    const active = document && document._activeElement;
    if (active && node.contains(active)) document._activeElement = null;
    return node;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  contains(node) {
    for (; node; node = node.parentNode) if (node === this) return true;
    return false;
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join('');
  }

  set textContent(value) {
    this.replaceChildren(value === '' ? [] : [String(value)]);
  }

  get innerText() {
    return this.textContent;
  }

  append(...nodes) {
    for (const node of nodes.flat(Infinity)) {
      if (node === null || node === undefined || typeof node === 'boolean') continue;
      this.appendChild(typeof node === 'string' ? new StandInText(node) : node);
    }
  }

  prepend(...nodes) {
    const keep = this.childNodes.slice();
    for (const child of keep) this.removeChild(child);
    this.append(...nodes, ...keep);
  }

  replaceChildren(...nodes) {
    while (this.childNodes.length > 0) this.removeChild(this.childNodes[0]);
    this.append(...nodes);
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        if (child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

export class StandInText extends StandInNode {
  constructor(data) {
    super();
    this.nodeType = 3;
    this.data = String(data);
  }

  get textContent() {
    return this.data;
  }
}

// ----- selectors --------------------------------------------------------------
// Compound selectors joined by spaces (descendants), separated by commas. Each
// compound may hold a tag, an id, classes, [attribute] or [attribute="value"],
// and :not(...) around any of those. Nothing the page uses needs more.

/** Splits on a character, outside quotes and brackets, where either may hold spaces. */
function splitOutside(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '[') {
      depth += 1;
    } else if (c === ']') {
      depth -= 1;
    } else if (depth === 0 && (separator === ' ' ? /\s/.test(c) : c === separator)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

const splitSelectors = (selector) => splitOutside(selector, ',');
const splitCompounds = (selector) => splitOutside(selector, ' ');

function parseCompound(text) {
  const compound = { tag: null, id: null, classes: [], attributes: [], not: [] };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    let m;
    if ((m = rest.match(/^[a-zA-Z][\w-]*|^\*/))) {
      compound.tag = m[0] === '*' ? null : m[0].toLowerCase();
    } else if ((m = rest.match(/^#([\w-]+)/))) {
      compound.id = m[1];
    } else if ((m = rest.match(/^\.([\w-]+)/))) {
      compound.classes.push(m[1]);
    } else if ((m = rest.match(/^:not\(([^()]*)\)/))) {
      compound.not.push(parseCompound(m[1]));
    } else if ((m = rest.match(/^\[([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\]/))) {
      compound.attributes.push({ name: m[1], value: m[2] ?? m[3] ?? m[4] ?? null });
    } else {
      throw new Error(`unsupported selector: ${text}`);
    }
    i += m[0].length;
  }
  return compound;
}

function matchesCompound(element, compound) {
  if (compound.tag && element.localName !== compound.tag) return false;
  if (compound.id && element.id !== compound.id) return false;
  if (!compound.classes.every((name) => element.classList.contains(name))) return false;
  for (const { name, value } of compound.attributes) {
    if (!element.hasAttribute(name)) return false;
    if (value !== null && element.getAttribute(name) !== value) return false;
  }
  return compound.not.every((excluded) => !matchesCompound(element, excluded));
}

function matchesSelector(element, selector) {
  outer: for (const chain of splitSelectors(selector).map((part) => splitCompounds(part).map(parseCompound))) {
    if (!matchesCompound(element, chain[chain.length - 1])) continue;
    let node = element.parentNode;
    for (let i = chain.length - 2; i >= 0; i -= 1) {
      for (; node; node = node.parentNode) {
        if (node.nodeType === 1 && matchesCompound(node, chain[i])) break;
      }
      if (!node) continue outer;
      node = node.parentNode;
    }
    return true;
  }
  return false;
}

// ----- elements ---------------------------------------------------------------

export const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

function createStyle() {
  const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const style = {
    set cssText(text) {
      for (const name of Object.keys(style)) delete style[name];
      for (const declaration of String(text).split(';')) {
        const colon = declaration.indexOf(':');
        if (colon > 0) style[camel(declaration.slice(0, colon).trim())] = declaration.slice(colon + 1).trim();
      }
    },
    get cssText() {
      return Object.keys(style).map((name) => `${kebab(name)}: ${style[name]}`).join('; ');
    },
  };
  return style;
}

function createDataset(element) {
  const attribute = (key) => `data-${String(key).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  return new Proxy(
    {},
    {
      get: (_, key) => element.getAttribute(attribute(key)),
      set: (_, key, value) => {
        element.setAttribute(attribute(key), String(value));
        return true;
      },
      has: (_, key) => element.hasAttribute(attribute(key)),
    },
  );
}

function booleanProperty(name, attribute = name) {
  Object.defineProperty(StandInElement.prototype, name, {
    get() {
      return this.hasAttribute(attribute);
    },
    set(value) {
      if (value) this.setAttribute(attribute, '');
      else this.removeAttribute(attribute);
    },
    enumerable: true,
    configurable: true,
  });
}

function stringProperty(name, attribute = name) {
  Object.defineProperty(StandInElement.prototype, name, {
    get() {
      return this.getAttribute(attribute) ?? '';
    },
    set(value) {
      this.setAttribute(attribute, String(value));
    },
    enumerable: true,
    configurable: true,
  });
}

const FORM_CONTROLS = new Set(['input', 'textarea', 'select', 'option']);

export class StandInElement extends StandInNode {
  constructor(name, namespace = HTML_NAMESPACE) {
    super();
    this.nodeType = 1;
    this.localName = name.toLowerCase();
    this.tagName = namespace === HTML_NAMESPACE ? this.localName.toUpperCase() : name;
    this.namespaceURI = namespace;
    this._attributes = new Map();
    this.style = createStyle();
    this.dataset = createDataset(this);
  }

  getAttribute(name) {
    return this._attributes.has(name) ? this._attributes.get(name) : null;
  }

  setAttribute(name, value) {
    if (!/^[^\s/>=]+$/.test(name)) throw new Error(`bad attribute name: ${name}`);
    this._attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this._attributes.delete(name);
  }

  hasAttribute(name) {
    return this._attributes.has(name);
  }

  get className() {
    return this.getAttribute('class') ?? '';
  }

  set className(value) {
    this.setAttribute('class', String(value));
  }

  get classList() {
    const element = this;
    const names = () => new Set(element.className.split(/\s+/).filter(Boolean));
    return {
      add(...added) {
        const set = names();
        for (const name of added) set.add(name);
        element.className = [...set].join(' ');
      },
      remove(...removed) {
        const set = names();
        for (const name of removed) set.delete(name);
        element.className = [...set].join(' ');
      },
      toggle(name, force) {
        const set = names();
        const on = force === undefined ? !set.has(name) : Boolean(force);
        if (on) set.add(name);
        else set.delete(name);
        element.className = [...set].join(' ');
        return on;
      },
      contains(name) {
        return names().has(name);
      },
    };
  }

  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1);
  }

  get childElementCount() {
    return this.children.length;
  }

  get firstElementChild() {
    return this.children[0] ?? null;
  }

  get lastElementChild() {
    return this.children[this.children.length - 1] ?? null;
  }

  get nextElementSibling() {
    if (!this.parentNode) return null;
    return this.parentNode.children[this.parentNode.children.indexOf(this) + 1] ?? null;
  }

  /** The value of a form control, as the control itself would report it. */
  get value() {
    if ('_value' in this) return this._value;
    if (this.localName === 'option') {
      const attribute = this.getAttribute('value');
      return attribute === null ? this.textContent : attribute;
    }
    if (this.localName === 'select') {
      const options = this.querySelectorAll('option');
      const picked = options.find((option) => option.selected) ?? options[0];
      return picked ? picked.value : '';
    }
    if (this.localName === 'textarea') return this.textContent;
    if (this.localName === 'input') return this.type === 'file' ? '' : (this.getAttribute('value') ?? '');
    return undefined;
  }

  set value(text) {
    if (this.localName === 'input' && this.type === 'file' && text !== '') throw new Error('a file input cannot be given a value');
    this._value = String(text);
  }

  get tabIndex() {
    const attribute = this.getAttribute('tabindex');
    return attribute === null ? 0 : Number(attribute);
  }

  set tabIndex(number) {
    this.setAttribute('tabindex', String(number));
  }

  matches(selector) {
    return matchesSelector(this, selector);
  }

  /** No layout: every box is empty, and a hidden element has no box at all. */
  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }

  getClientRects() {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) {
      if (node.hasAttribute('hidden')) return [];
    }
    return this.isConnected ? [this.getBoundingClientRect()] : [];
  }

  scrollIntoView() {}

  focus() {
    if (this.ownerDocument) this.ownerDocument._activeElement = this;
  }

  blur() {
    const document = this.ownerDocument;
    if (document && document._activeElement === this) document._activeElement = null;
  }

  /** As a mouse click does in most browsers: the control takes the focus. */
  click() {
    if (this.isConnected && this.matches('button, input, select, textarea, a[href], [tabindex]')) this.focus();
    if (this.localName === 'a') {
      this.ownerDocument?._followedLinks.push({ href: this.href, download: this.download });
    }
    this.dispatchEvent(new StandInEvent('click', { bubbles: true, cancelable: true }));
  }
}

for (const name of ['hidden', 'disabled', 'checked', 'open', 'selected', 'muted', 'autoplay', 'multiple', 'autofocus']) {
  booleanProperty(name);
}
for (const [name, attribute] of [
  ['id', 'id'],
  ['title', 'title'],
  ['type', 'type'],
  ['name', 'name'],
  ['placeholder', 'placeholder'],
  ['spellcheck', 'spellcheck'],
  ['autocomplete', 'autocomplete'],
  ['autocapitalize', 'autocapitalize'],
  ['rows', 'rows'],
  ['htmlFor', 'for'],
  ['href', 'href'],
  ['download', 'download'],
  ['accept', 'accept'],
  ['role', 'role'],
  ['alt', 'alt'],
  ['lang', 'lang'],
]) {
  stringProperty(name, attribute);
}

function attachVideo(video) {
  Object.defineProperties(video, {
    srcObject: {
      get: () => video._stream ?? null,
      set(stream) {
        video._stream = stream ?? null;
        video.readyState = 0;
        video.videoWidth = 0;
        video.videoHeight = 0;
        video.paused = true;
      },
      configurable: true,
    },
    readyState: { value: 0, writable: true, configurable: true },
    videoWidth: { value: 0, writable: true, configurable: true },
    videoHeight: { value: 0, writable: true, configurable: true },
    paused: { value: true, writable: true, configurable: true },
  });
  video.play = async () => {
    const stream = video._stream;
    if (!stream) throw new Error('the video has no source');
    video.readyState = 4;
    video.videoWidth = stream.width;
    video.videoHeight = stream.height;
    video.paused = false;
  };
  video._bitmap = () => video._stream?.frame?._bitmap() ?? null;
}

/** What getUserMedia hands out in tests: a stream whose `frame` is a canvas. */
export function createCameraStream({ width = 640, height = 480 } = {}) {
  const track = new StandInEventTarget();
  const stream = { width, height, frame: null, stopped: 0, track };
  stream.getTracks = () => [track];
  stream.getVideoTracks = () => [track];
  track.stop = () => {
    stream.stopped += 1;
  };
  return stream;
}

/**
 * An image file as far as its header goes: a PNG whose header says `width` ×
 * `height`, which is all the page needs to judge it before decoding. What
 * `createImageBitmap` makes of it is set by the test (see environment.imageBitmaps).
 * @param {{ name?: string, type?: string, width?: number, height?: number, bytes?: number }} [options]
 */
export function imageFile({ name = 'picture.png', type = 'image/png', width = 640, height = 480, bytes = 0 } = {}) {
  const head = new Uint8Array(33);
  head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(head.buffer);
  view.setUint32(8, 13);
  head.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new File([head, new Uint8Array(bytes)], name, { type });
}

// ----- document and window ------------------------------------------------------

export class StandInDocument extends StandInNode {
  constructor(window) {
    super();
    this.nodeType = 9;
    this._window = window;
    this._activeElement = null;
    this._commands = [];
    this._followedLinks = [];
    this.documentElement = null;
    this.head = null;
    this.body = null;
  }

  get _eventParent() {
    return this._window;
  }

  createElement(name) {
    return this.createElementNS(HTML_NAMESPACE, String(name).toLowerCase());
  }

  createElementNS(namespace, name) {
    const element = new StandInElement(name, namespace);
    if (namespace === HTML_NAMESPACE) {
      if (element.localName === 'canvas') attachCanvas(element);
      if (element.localName === 'video') attachVideo(element);
    }
    return element;
  }

  createTextNode(data) {
    return new StandInText(data);
  }

  getElementById(id) {
    return this.querySelector(`#${id}`);
  }

  get activeElement() {
    return this._activeElement && this._activeElement.isConnected ? this._activeElement : this.body;
  }

  get visibilityState() {
    return 'visible';
  }

  get fullscreenElement() {
    return null;
  }

  hasFocus() {
    return true;
  }

  execCommand(command) {
    this._commands.push(command);
    return true;
  }
}

export class StandInWindow extends StandInEventTarget {
  constructor() {
    super();
    this.document = new StandInDocument(this);
    this.isSecureContext = true;
    this.devicePixelRatio = 1;
    this.innerWidth = 1280;
    this.innerHeight = 720;
  }

  scrollTo() {}
}

// ----- parsing the page ---------------------------------------------------------

const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT_ELEMENTS = new Set(['script', 'style']);
const ATTRIBUTE_PATTERN = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': '\u00a0' };

function decodeEntities(text) {
  return text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity]);
}

/** Builds the element tree of a simple HTML page inside `document`. */
export function parseHtml(html, document) {
  const root = document.createElement('html');
  document.appendChild(root);
  document.documentElement = root;
  let current = root;
  let i = 0;
  while (i < html.length) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i);
      i = end < 0 ? html.length : end + 3;
    } else if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      const end = html.indexOf('>', i);
      i = end < 0 ? html.length : end + 1;
    } else if (html.startsWith('</', i)) {
      const end = html.indexOf('>', i);
      const name = html.slice(i + 2, end).trim().toLowerCase();
      i = end + 1;
      while (current !== root && current.localName !== name) current = current.parentNode;
      if (current !== root) current = current.parentNode;
    } else if (html[i] === '<') {
      const end = html.indexOf('>', i);
      if (end < 0) break;
      const source = html.slice(i + 1, end);
      const selfClosed = source.endsWith('/');
      const body = selfClosed ? source.slice(0, -1) : source;
      const name = body.match(/^[a-zA-Z][\w:-]*/)[0].toLowerCase();
      // The root is already there; its tag only adds attributes.
      const element = name === 'html' ? root : document.createElement(name);
      for (const m of body.slice(name.length).matchAll(ATTRIBUTE_PATTERN)) {
        element.setAttribute(m[1], decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''));
      }
      if (element !== root) current.appendChild(element);
      i = end + 1;
      if (element === root || VOID_ELEMENTS.has(name) || selfClosed) continue;
      if (RAW_TEXT_ELEMENTS.has(name)) {
        const close = html.toLowerCase().indexOf(`</${name}`, i);
        const stop = close < 0 ? html.length : close;
        element.appendChild(document.createTextNode(html.slice(i, stop)));
        i = close < 0 ? html.length : html.indexOf('>', close) + 1;
        continue;
      }
      current = element;
    } else {
      const next = html.indexOf('<', i);
      const stop = next < 0 ? html.length : next;
      current.appendChild(document.createTextNode(decodeEntities(html.slice(i, stop))));
      i = stop;
    }
  }
  document.head = root.querySelector('head') ?? document.head;
  document.body = root.querySelector('body') ?? document.body;
  return root;
}

// ----- installing everything ----------------------------------------------------

const REAL = {
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
};

/**
 * Puts the stand-ins where the page's code expects the browser to be, and
 * returns the handles a test needs: what was copied, what was offered for
 * download, what the camera showed, and the timers still running.
 */
export function installStandIns() {
  const window = new StandInWindow();
  // The timers are among what is put in place, so they are among what is put back: a page that
  // goes on scheduling after its environment is disposed must not do so through functions that
  // add to a set nobody will clear again.
  const replaced = [
    'window',
    'document',
    'Node',
    'ImageData',
    'navigator',
    'createImageBitmap',
    'BarcodeDetector',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
  ].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const environment = {
    window,
    document: window.document,
    clipboard: [],
    downloads: [],
    revoked: [],
    imageBitmaps: new Map(),
    timers: new Set(),
    /** What must stop before the page's globals go away, last registered first. */
    teardown: [],
  };
  const track = (start, stop) => ({
    start(...args) {
      const id = start(...args);
      environment.timers.add(id);
      return id;
    },
    stop(id) {
      environment.timers.delete(id);
      stop(id);
    },
  });
  const interval = track(REAL.setInterval, REAL.clearInterval);
  const timeout = track(REAL.setTimeout, REAL.clearTimeout);
  const globals = {
    window,
    document: window.document,
    Node: StandInNode,
    ImageData: ImageDataStandIn,
    BarcodeDetector: undefined,
    navigator: {
      clipboard: {
        writeText: async (text) => {
          environment.clipboard.push(text);
        },
      },
      mediaDevices: { getUserMedia: undefined },
    },
    createImageBitmap: async (source) => {
      const canvas = environment.imageBitmaps.get(source);
      if (!canvas) throw new TypeError('no image behind this source');
      return canvas;
    },
    setInterval: interval.start,
    clearInterval: interval.stop,
    setTimeout: timeout.start,
    clearTimeout: timeout.stop,
  };
  const install = (values) => {
    for (const [name, descriptor] of Object.entries(values)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  };
  install(Object.fromEntries(Object.entries(globals).map(([name, value]) => [name, { value, configurable: true, writable: true }])));
  const createObjectURL = URL.createObjectURL;
  const revokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    environment.downloads.push(blob);
    return `blob:stand-in/${environment.downloads.length}`;
  };
  URL.revokeObjectURL = (url) => {
    environment.revoked.push(url);
  };
  // The camera the page will be given, or undefined where a browser has none.
  Object.defineProperty(globals.navigator.mediaDevices, 'getUserMedia', {
    get: () => environment.getUserMedia,
    configurable: true,
  });

  /** Registers what must stop when the environment is disposed, such as the page that runs in it. */
  environment.onDispose = (stop) => environment.teardown.push(stop);

  environment.dispose = () => {
    // Stopped first, while its globals are still there: a page stopped after they are gone
    // throws on the way out, and one left running would schedule work that nothing clears.
    for (const stop of environment.teardown.reverse()) stop();
    for (const id of environment.timers) REAL.clearInterval(id);
    environment.timers.clear();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    install(Object.fromEntries(replaced));
  };
  return environment;
}
