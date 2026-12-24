// Bundles and runs arcade-charts.ts in a few processes at once, then converts its pictures to WebP. Needs `cwebp` on the path.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const run = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url)), temp = mkdtempSync(join(tmpdir(), 'arcade-charts-'))
const out = join(root, 'public/assets/menu/charts'), shares = Math.max(1, Math.min(6, availableParallelism() - 2))
try {
  await build({ entryPoints: [join(root, 'scripts/arcade-charts.ts')], bundle: true, platform: 'node', format: 'esm', outfile: join(temp, 'charts.mjs'), logLevel: 'error' })
  mkdirSync(out, { recursive: true })
  const parts = await Promise.all(Array.from({ length: shares }, async (_, share) => {
    const png = join(temp, `png-${share}`), json = join(temp, `${share}.json`)
    const { stdout, stderr } = await run(process.execPath, [join(temp, 'charts.mjs'), png, json, String(share), String(shares)])
    process.stdout.write(stdout + stderr)
    for (const file of readdirSync(png)) await run('cwebp', ['-quiet', ...(file.includes('-height') ? ['-lossless'] : ['-q', '68']), join(png, file), '-o', join(out, file.replace('.png', '.webp'))])
    return JSON.parse(readFileSync(json, 'utf8'))
  }))
  const charts = Object.assign({}, ...parts.map(part => part.charts))
  writeFileSync(join(root, 'src/content/arcade/charts.json'), '{\n' + parts[0].order.map(id => `${JSON.stringify(id)}: ${JSON.stringify(charts[id])}`).join(',\n') + '\n}\n')
} finally { rmSync(temp, { recursive: true, force: true }) }
