#!/usr/bin/env node
/**
 * Composes `parts/*.js` into the single published client bundle `lib/client.js`.
 * Usage: `node parts/build.mjs` or `npm run build`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compose } from './compose.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let built;
try {
  built = compose();
} catch (err) {
  console.error('build failed:', err?.message || err);
  process.exit(1);
}

fs.writeFileSync(path.join(ROOT, 'lib', 'client.js'), built.source, 'utf8');
console.log(
  `client.js written: ${built.source.length} bytes · ${built.parts} parts · ${built.symbols} symbols checked`,
);
