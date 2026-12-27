// Runs every check at the same time and prints the output of the failed ones only.
import { spawn } from 'node:child_process'

const CHECKS = [
  ['Lint', 'npm run lint'],
  ['Unit tests', 'npm test'],
  ['Build', 'npm run build'],
  ['Edge functions (Deno)', 'deno test --no-lock --allow-env --allow-read=supabase/functions supabase/functions/tests/'],
]

// npm: imports come from the npm registry, not from node_modules (same as in ci.yml)
const env = { ...process.env, DENO_NO_PACKAGE_JSON: '1', NO_COLOR: '1' }

const run = (command) =>
  new Promise((resolve) => {
    let output = ''
    const child = spawn(command, { shell: true, env })
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', (e) => resolve({ ok: false, output: String(e) }))
    child.on('close', (code) => resolve({ ok: code === 0, output }))
  })

const hasDeno = (await run('deno --version')).ok

await Promise.all(
  CHECKS.map(async ([name, command]) => {
    if (command.startsWith('deno') && !hasDeno) return console.log(`- ${name}: NOT RUN (Deno is not installed; CI runs it)`)
    const { ok, output } = await run(command)
    const tests = output.match(/^\s*Tests\s+.*$/m)?.[0].trim() ?? output.match(/^ok \| .*$/m)?.[0]
    console.log(`${ok ? '✓' : '✗'} ${name}: ${ok ? 'passed' : 'FAILED'}${tests ? ` (${tests})` : ''}`)
    if (!ok) {
      console.log(output)
      process.exitCode = 1
    }
  })
)
