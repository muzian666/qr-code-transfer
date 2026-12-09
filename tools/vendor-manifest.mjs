/**
 * Verifies that every vendored third-party file is exactly the one recorded
 * in web/vendor/MANIFEST.json. Used by `npm run verify:vendor` and by the
 * test suite, so a modified dependency cannot pass unnoticed.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const VENDOR = new URL('../web/vendor/', import.meta.url);

export function loadManifest() {
  return JSON.parse(readFileSync(new URL('MANIFEST.json', VENDOR), 'utf8'));
}

/** Returns { ok, results: [{ path, ok, expected, actual, bytes }] }. */
export function verifyVendor() {
  const results = [];
  for (const pkg of loadManifest().packages) {
    for (const file of pkg.files) {
      const data = readFileSync(new URL(file.path, VENDOR));
      const actual = createHash('sha256').update(data).digest('hex');
      const ok = actual === file.sha256 && data.length === file.bytes;
      results.push({ path: file.path, package: pkg.package, ok, expected: file.sha256, actual, bytes: data.length });
    }
  }
  return { ok: results.every((r) => r.ok), results };
}
