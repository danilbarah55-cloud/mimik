import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const runnerPath = path.join(rootDir, 'src/windows/windowsRunner.ts');
const guiPath = path.join(rootDir, 'src/windows/windowsGuiHtml.ts');

const runnerSrc = fs.readFileSync(runnerPath, 'utf-8');
const guiSrc = fs.readFileSync(guiPath, 'utf-8');

const sourceHash = crypto
  .createHash('sha256')
  .update(runnerSrc)
  .update(guiSrc)
  .digest('hex')
  .slice(0, 16);

const cacheDir = path.join(rootDir, '.mimic-cache');
fs.mkdirSync(cacheDir, { recursive: true });
const outFile = path.join(cacheDir, `MIMIC-template-${sourceHash}.exe`);

if (fs.existsSync(outFile) && fs.statSync(outFile).size > 10_000_000) {
  console.log(`Prebuilt template already exists: ${outFile}`);
  process.exit(0);
}

const bunBin = process.env.BUN_BIN || 'bun';
console.log(`Building Windows template ${outFile} using ${bunBin}...`);
execFileSync(
  bunBin,
  ['build', '--compile', '--target=bun-windows-x64', runnerPath, '--outfile', outFile],
  { stdio: 'inherit' }
);
console.log(`Ready: ${outFile}`);
