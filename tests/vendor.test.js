import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadManifest, verifyVendor } from '../tools/vendor-manifest.mjs';

test('every vendored file is byte-identical to the one recorded in the manifest', () => {
  const { ok, results } = verifyVendor();
  assert.deepEqual(
    results.filter((r) => !r.ok).map((r) => r.path),
    [],
  );
  assert.equal(ok, true);
  assert.equal(results.length, 11);
});

test('the manifest records registry integrity for each package', () => {
  const packages = loadManifest().packages;
  assert.deepEqual(
    packages.map((p) => `${p.package}@${p.version}`),
    ['qrcode-generator@2.0.4', 'jsqr@1.4.0', '@noble/hashes@2.5.0'],
  );
  for (const pkg of packages) {
    assert.match(pkg.npmIntegrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
    assert.match(pkg.npmShasum, /^[0-9a-f]{40}$/);
    assert.ok(pkg.files.length > 0);
    for (const file of pkg.files) assert.match(file.sha256, /^[0-9a-f]{64}$/);
  }
});
