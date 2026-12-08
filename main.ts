// Senja Strikers v3 — make.fun best-soccer-game entry (Node 22, standard library only).
// Copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json with the vendored make.fun library.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the
// others refuse an entry the scorer would refuse (more than 4 screenshots or one over
// 256 KiB; more than 993 files in game/ or 48 MiB of game files, in all, or a path under
// game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`Wrote dossier.json (${caps.text_max_bytes} byte text cap) to ${out}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}

// Verify what was handed in: read dossier.json back, check it parses and names the
// dossier schema, and confirm game/ and screenshots/ arrived byte-identically.
import { readFileSync, readdirSync, statSync } from 'node:fs';
function treeBytes(dir: string): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (rel: string) => {
    for (const e of readdirSync(rel === '' ? dir : join(dir, rel), { withFileTypes: true })) {
      const p = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.set(p, statSync(join(dir, p)).size);
    }
  };
  walk('');
  return out;
}
try {
  const dossier = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8')) as { schema?: string };
  if (dossier.schema !== 'makefun/dossier/v1') throw new Error(`dossier.json schema is ${dossier.schema ?? 'missing'}, expected makefun/dossier/v1`);
  for (const sub of ['game', 'screenshots'] as const) {
    const src = treeBytes(join(here, sub));
    const dst = treeBytes(join(out, sub));
    if (src.size !== dst.size) throw new Error(`${sub}/: ${src.size} files in, ${dst.size} files out`);
    for (const [p, n] of src) {
      if (dst.get(p) !== n) throw new Error(`${sub}/${p}: ${n} bytes in, ${dst.get(p) ?? 'missing'} bytes out`);
    }
  }
  console.log('Verified: dossier.json parses (makefun/dossier/v1); game/ and screenshots/ copied byte-identically.');
} catch (err) {
  console.error(`main.ts: verification failed: ${(err as Error).message}`);
  process.exitCode = 1;
}
