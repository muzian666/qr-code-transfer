/**
 * The string table: every key present in both languages, the switch doing
 * what it says, and the words of each language covering the same keys.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { STRINGS, detectLanguage, getLang, setLang, t } from '../web/assets/js/ui/i18n.js';

test('every string exists in English and in Chinese, and none is empty', () => {
  for (const [key, entry] of Object.entries(STRINGS)) {
    assert.equal(typeof entry.en, 'string', `${key}: English is a string`);
    assert.equal(typeof entry.zh, 'string', `${key}: Chinese is a string`);
    assert.ok(entry.en.trim().length > 0, `${key}: English is not empty`);
    assert.ok(entry.zh.trim().length > 0, `${key}: Chinese is not empty`);
  }
  assert.ok(Object.keys(STRINGS).length > 100, 'the table has the page in it');
});

test('a placeholder is named in both languages or in neither', () => {
  const holes = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',');
  for (const [key, entry] of Object.entries(STRINGS)) {
    assert.equal(holes(entry.en), holes(entry.zh), `${key}: both languages take the same parameters`);
  }
});

test('the key chooses the language, and the words of both agree on every key', () => {
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t('home.title'), STRINGS['home.title'].en);
  setLang('zh');
  assert.equal(t('home.title'), STRINGS['home.title'].zh);
  assert.equal(t('home.title'), '把信息带进隔离的电脑');
  setLang('en');
  for (const key of Object.keys(STRINGS)) assert.equal(t(key), STRINGS[key].en, `${key}: English serves every key`);
  setLang('zh');
  for (const key of Object.keys(STRINGS)) assert.equal(t(key), STRINGS[key].zh, `${key}: Chinese serves every key`);
});

test('placeholders are filled from the parameters', () => {
  setLang('zh');
  assert.equal(t('staging.count', { n: 3, bytes: '12 KB' }), '3 项 · 12 KB');
  setLang('en');
  assert.equal(t('receive.progress.count', { got: 2, total: 7 }), '2 / 7 frames');
  // An unknown key comes back as itself, loud instead of silent.
  assert.equal(t('no.such.key'), 'no.such.key');
});

test('the language is guessed from the tags the browser offers', () => {
  assert.equal(detectLanguage(['zh-CN', 'en']), 'zh');
  assert.equal(detectLanguage(['en-US', 'zh']), 'en');
  assert.equal(detectLanguage(['fr', 'de']), 'en');
  assert.equal(detectLanguage(['ZH-TW']), 'zh');
  assert.equal(detectLanguage([]), 'en');
  assert.equal(detectLanguage(undefined), 'en');
});
