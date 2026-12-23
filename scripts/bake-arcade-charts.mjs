// Bundles and runs arcade-charts.ts, then converts its pictures to WebP. Needs `cwebp` on the path.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url)), temp = mkdtempSync(join(tmpdir(), 'arcade-charts-'))
const out = join(root, 'public/assets/menu/charts')
try {
  await build({ entryPoints: [join(root, 'scripts/arcade-charts.ts')], bundle: true, platform: 'node', format: 'esm', outfile: join(temp, 'charts.mjs'), logLevel: 'error' })
  execFileSync(process.execPath, [join(temp, 'charts.mjs'), join(temp, 'png'), join(root, 'src/content/arcade/charts.json')], { stdio: 'inherit' })
  mkdirSync(out, { recursive: true })
  for (const file of readdirSync(join(temp, 'png'))) execFileSync('cwebp', ['-quiet', '-q', '80', join(temp, 'png', file), '-o', join(out, file.replace('.png', '.webp'))])
} finally { rmSync(temp, { recursive: true, force: true }) }
