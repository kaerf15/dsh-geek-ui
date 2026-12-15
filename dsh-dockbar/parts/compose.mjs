/** Joins numbered client parts and rejects duplicate factory-level declarations. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PARTS_DIR = path.dirname(fileURLToPath(import.meta.url));

export function listPartFiles() {
  return fs
    .readdirSync(PARTS_DIR)
    .filter((f) => /^\d{2}-.+\.js$/.test(f))
    .sort();
}

export function compose() {
  const files = listPartFiles();
  if (files.length === 0) {
    throw new Error('No numeric part files found in parts/');
  }

  const seenSymbols = new Map();
  const chunks = [];

  for (const file of files) {
    const text = fs.readFileSync(path.join(PARTS_DIR, file), 'utf8');
    // Validate 6-space factory-level declarations do not collide across parts
    const declRe = /^      (?:async\s+)?(?:function|const|let)\s+([A-Za-z_$][\w$]*)\b/gm;
    let m;
    while ((m = declRe.exec(text)) !== null) {
      const sym = m[1];
      if (seenSymbols.has(sym)) {
        throw new Error(`Duplicate factory-level symbol "${sym}" in ${file} (already declared in ${seenSymbols.get(sym)})`);
      }
      seenSymbols.set(sym, file);
    }
    chunks.push(text);
  }

  return {
    source: chunks.join(''),
    parts: files.length,
    files,
    symbols: seenSymbols.size,
  };
}
