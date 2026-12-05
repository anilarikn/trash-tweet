// Regenerates public/icons/*.png from assets/icon.svg.
// Requires `rsvg-convert` (librsvg). The generated PNGs are committed, so this
// only needs to run when the icon changes.
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const size of [16, 32, 48, 128]) {
  execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), '-o', resolve(root, `public/icons/icon${size}.png`), resolve(root, 'assets/icon.svg')]);
  console.log(`icon${size}.png`);
}
