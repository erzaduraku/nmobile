// Runs Vitest with an uppercase Windows drive letter in the working directory.
// A lowercase one (e.g. "c:\..." from the VS Code terminal) makes Vitest load its runner twice,
// and every suite then fails with "Cannot read properties of undefined (reading 'config')".
// On Linux/macOS (CI) the directory is unchanged. Arguments are passed through to Vitest.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const upper = (p) => p.replace(/^[a-z]:/, (d) => d.toUpperCase())
const cwd = upper(process.cwd())
// The bin path must use the same drive-letter case, or Vitest is still loaded from "c:\...".
const bin = upper(
  join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs'),
)
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(r.status ?? 1)
