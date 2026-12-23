// Compiles the Rust engine to WebAssembly and puts it where Vite can find it.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const target = 'wasm32-unknown-unknown'

// Right after installing Rust, open terminals do not have it on their PATH yet.
const local = join(homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo')
const cargo = existsSync(local) ? local : 'cargo'

const result = spawnSync(
  cargo,
  ['build', '--release', '--locked', '--target', target, '--target-dir', 'engine/target', '--manifest-path', 'engine/Cargo.toml'],
  { cwd: root, stdio: 'inherit' },
)
if (result.error) {
  console.error(`Could not run cargo (${result.error.message}). Install Rust from https://rustup.rs`)
  process.exit(1)
}
if (result.status !== 0) process.exit(result.status ?? 1)

const built = join(root, 'engine', 'target', target, 'release', 'options_engine.wasm')
const output = join(root, 'src', 'engine', 'engine.wasm')
copyFileSync(built, output)
console.log(`Engine ready: ${(statSync(output).size / 1024).toFixed(1)} KB`)
