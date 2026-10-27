/**
 * Run with:  npm test
 *
 * package.json sets "type": "module", and Vercel compiles each api/*.ts file
 * without rewriting its imports, so Node's ESM loader needs the real
 * extension at runtime. An extensionless import works under `npm run dev`
 * and then fails every request in production with ERR_MODULE_NOT_FOUND.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '../../api');

test('every relative import in api/ ends in .js', () => {
  for (const file of readdirSync(apiDir).filter(f => f.endsWith('.ts'))) {
    const source = readFileSync(join(apiDir, file), 'utf8');
    for (const [, path] of source.matchAll(/from\s+'(\.{1,2}\/[^']+)'/g)) {
      assert.ok(path.endsWith('.js'), `${file} imports '${path}' without .js`);
    }
  }
});
