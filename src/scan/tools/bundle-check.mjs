// Builds src/scan/tools/bundle-entry.ts into a temp dir and prints chunk sizes.
import { build } from 'vite';
import { mkdtempSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const out = mkdtempSync(join(tmpdir(), 'scan-bundle-'));
await build({
  logLevel: 'warn', publicDir: false,
  build: { outDir: out, emptyOutDir: true, rollupOptions: { input: 'src/scan/tools/bundle-entry.ts' } },
});
const dir = join(out, 'assets');
for (const f of readdirSync(dir).sort()) {
  const size = statSync(join(dir, f)).size;
  const entry = f.startsWith('bundle-entry') ? '  <- entry (initial)' : '';
  console.log(`${(size / 1024).toFixed(1).padStart(8)} kB  ${f}${entry}`);
}
const entryFile = readdirSync(dir).find((f) => f.startsWith('bundle-entry') && f.endsWith('.js'));
const src = readFileSync(join(dir, entryFile), 'utf8');
console.log('entry imports statically:', [...src.matchAll(/^import[^;]*from\s*"([^"]+)"/gm)].map((m) => m[1]));
