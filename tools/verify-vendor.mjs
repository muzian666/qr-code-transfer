#!/usr/bin/env node
// Checks the vendored third-party files against web/vendor/MANIFEST.json.

import { verifyVendor } from './vendor-manifest.mjs';

const { ok, results } = verifyVendor();
for (const r of results) {
  console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.actual}  ${String(r.bytes).padStart(7)}  ${r.path}`);
}
console.log(ok ? `\n${results.length} vendored files match the manifest.` : '\nVendored files DO NOT match the manifest.');
process.exit(ok ? 0 : 1);
