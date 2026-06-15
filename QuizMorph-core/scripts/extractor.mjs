import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const extractorDir = join(root, 'extractor');
const isWin = process.platform === 'win32';
const pythonCmd = isWin ? 'python' : 'python3';
const venvPython = join(
  extractorDir,
  isWin ? '.venv/Scripts/python.exe' : '.venv/bin/python',
);

function run(cmd, args, cwd = extractorDir) {
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const [action, ...extraArgs] = process.argv.slice(2);

if (action === 'setup') {
  run(pythonCmd, ['-m', 'venv', '.venv']);
  run(venvPython, ['-m', 'pip', 'install', '-r', 'requirements.txt']);
} else if (action === 'dev') {
  run(venvPython, [
    '-m',
    'uvicorn',
    'app.main:app',
    '--host',
    '0.0.0.0',
    '--port',
    '8000',
    '--reload',
    ...extraArgs,
  ]);
} else {
  console.error('Usage: node scripts/extractor.mjs <setup|dev> [args...]');
  process.exit(1);
}
