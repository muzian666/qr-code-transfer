/**
 * The page promises to keep nothing and to talk to nobody. This reads the
 * shipped front-end code and holds it to that, so that a careless line added
 * later fails the tests rather than the promise.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test } from 'node:test';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));

/** Every file of the page, except the vendored libraries, which carry their own integrity check. */
function pageFiles(directory = WEB) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path === join(WEB, 'vendor')) return [];
      return pageFiles(path);
    }
    return /\.(?:html|js|css|svg)$/.test(entry.name) ? [path] : [];
  });
}

/** Source without its comments, leaving strings and template literals as they are. */
function codeOnly(text) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      out += c;
      i += 1;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') {
          out += text[i] + text[i + 1];
          i += 2;
        } else {
          out += text[i];
          i += 1;
        }
      }
      out += c;
      i += 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

const files = pageFiles().map((path) => [path.slice(WEB.length), readFileSync(path, 'utf8')]);
const scripts = files.filter(([name]) => name.endsWith('.js'));
const code = scripts.map(([name, text]) => [name, codeOnly(text)]);

test('comments go, code stays: the reader the rules below rely on', () => {
  const sample = [
    '// a line comment with fetch( and localStorage',
    "const url = 'https://example.invalid/a'; // trailing",
    '/* a block comment with import( and sendBeacon */ const kept = `a ${1} b // not a comment`; /* another */',
    "const quoted = 'not /* a comment */ here';",
  ].join('\n');
  const stripped = codeOnly(sample);
  assert.equal(stripped.includes('fetch('), false);
  assert.equal(stripped.includes('localStorage'), false);
  assert.equal(stripped.includes('import('), false);
  assert.equal(stripped.includes('sendBeacon'), false);
  assert.equal(stripped.includes('/* a comment */ here'), true, 'inside a string');
  assert.ok(stripped.includes("'https://example.invalid/a';"));
  assert.ok(stripped.includes('`a ${1} b // not a comment`;'), 'a comment look-alike inside a template literal');
  assert.ok(stripped.includes('const kept'), 'code after a block comment');

  // The sample above covers every branch of the reader. On the real files, the
  // check is that every line it keeps was in the source, character for character.
  for (const [name, text] of scripts) {
    for (const line of codeOnly(text).split('\n')) {
      if (line.trim()) assert.ok(text.includes(line), `${name}: a line that was not in the source`);
    }
  }
});

test('the page keeps nothing: no storage of any kind', () => {
  const forbidden = [
    [/\blocalStorage\b/, 'local storage'],
    [/\bsessionStorage\b/, 'session storage'],
    [/\bindexedDB\b/, 'IndexedDB'],
    [/\bdocument\s*\.\s*cookie\b/, 'cookies'],
    [/\bcaches\b/, 'cache storage'],
    [/\bserviceWorker\b/, 'a service worker'],
    [/\bstorage\s*\.\s*(?:persist|estimate|getDirectory)\b/, 'persistent storage or the file system access API'],
    [/\bFile\s*\.\s*System\b|\bshowDirectoryPicker\b|\bshowSaveFilePicker\b/, 'the file system access API'],
  ];
  for (const [name, text] of files) {
    for (const [pattern, what] of forbidden) assert.equal(pattern.test(text), false, `${name} uses ${what}`);
  }
});

test('the page talks to nobody: no network, no messaging, no navigation', () => {
  const forbidden = [
    [/\bfetch\b/, 'fetch'],
    [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
    [/\bWebSocket\b|\bEventSource\b/, 'a socket or server-sent events'],
    [/\bsendBeacon\b/, 'a network beacon'],
    [/\bpostMessage\b|\bBroadcastChannel\b/, 'cross-window messaging'],
    [/\bwindow\s*\.\s*open\b/, 'pop-ups'],
    [/\blocation\b|\bhistory\s*\.\s*(?:pushState|replaceState)\b|\bnavigator\s*\.\s*(?:reload|navigate)\b/, 'navigation'],
    [/\blink\s*\.\s*(?:href|src)\s*=/, 'changing a link target at run time'],
    [/\bimport\s*\(/, 'loading code at run time'],
    [/\bimportScripts\b|\bnew\s+(?:Shared)?Worker\b|\bWorklet\b|\bWebAssembly\b/, 'workers or WebAssembly'],
  ];
  for (const [name, text] of code) {
    for (const [pattern, what] of forbidden) assert.equal(pattern.test(text), false, `${name} uses ${what}`);
  }
});

test('the page builds no code and parses no HTML of its own', () => {
  const forbidden = [
    [/\beval\b|\bnew\s+Function\b|\bFunction\s*\(\s*['"`]/, 'dynamic code'],
    [/\bset(?:Timeout|Interval)\s*\(\s*['"`]/, 'a timer that takes code as a string'],
    [/\b(?:inner|outer)HTML\b|\binsertAdjacentHTML\b|\bdocument\s*\.\s*write\b|\bDOMParser\b/, 'HTML parsing'],
    [/\bexecScript\b|\bsetTimeout\s*\(\s*\w+\s*\+\s*['"`]/, 'string-built code'],
  ];
  for (const [name, text] of code) {
    for (const [pattern, what] of forbidden) assert.equal(pattern.test(text), false, `${name} uses ${what}`);
  }
});

test('chance comes only from the cryptographic generator', () => {
  for (const [name, text] of code) {
    assert.equal(/\bMath\s*\.\s*random\b/.test(text), false, `${name} uses the weak random generator`);
    assert.equal(/\brandomUUID\b/.test(text), false, `${name} uses a generator that is not in every browser`);
  }
  const bytes = readFileSync(join(WEB, 'assets/js/util/bytes.js'), 'utf8');
  assert.ok(bytes.includes('crypto.getRandomValues'), 'the cryptographic generator is the one source');
});

test('the page refers to no address but its own files', () => {
  const allowed = new Set(['http://www.w3.org/2000/svg']);
  const seen = new Set();
  for (const [name, text] of files) {
    for (const match of text.matchAll(/\b(?:https?|wss?):\/\/[^\s'"<>)]+/g)) {
      const url = match[0];
      if (!allowed.has(url)) assert.fail(`${name} refers to ${url}`);
      seen.add(url);
    }
    for (const match of text.matchAll(/\b(?:src|href)\s*=\s*"([^"]*)"/g)) {
      assert.ok(!match[1].startsWith('//'), `${name} loads ${match[1]} without a scheme, from wherever the page is`);
    }
  }
  assert.deepEqual([...seen], [...allowed], 'the only address is the SVG namespace, which is a name, not a place');
});

test('what is user-derived goes into the page as text, never as markup', () => {
  // Every module that can put a string on screen does so through textContent.
  const dom = readFileSync(join(WEB, 'assets/js/ui/dom.js'), 'utf8');
  assert.ok(dom.includes('el.textContent = String(value)'), 'elements are built from text');
  assert.ok(dom.includes('parent.appendChild(document.createTextNode('), 'children too');
  assert.ok(!/\bsetAttribute\s*\(\s*['"](?:on\w+|href|src|style)['"]/i.test(dom), 'and never through attributes that can act');
  for (const [name, text] of code) {
    assert.equal(/\bsetAttribute\s*\(\s*['"]on\w+/i.test(text), false, `${name} wires an event through an attribute`);
  }
});
