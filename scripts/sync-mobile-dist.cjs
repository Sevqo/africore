const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const mobileDir = path.join(root, 'mobile');
const mobileDist = path.join(mobileDir, 'dist');
const websiteMobileDist = path.join(root, 'website', 'dist', 'mobile');

if (!fs.existsSync(path.join(mobileDir, 'package.json'))) {
  console.log('Mobile app directory not found; skipping mobile sync.');
  process.exit(0);
}

const tscBin = path.join(mobileDir, 'node_modules', 'typescript', 'bin', 'tsc');
const viteBin = path.join(mobileDir, 'node_modules', 'vite', 'bin', 'vite.js');

if (fs.existsSync(tscBin) && fs.existsSync(viteBin)) {
  execFileSync(process.execPath, [tscBin, '-b'], {
    cwd: mobileDir,
    stdio: 'inherit',
  });
  execFileSync(process.execPath, [viteBin, 'build', '--configLoader', 'runner'], {
    cwd: mobileDir,
    stdio: 'inherit',
  });
}

if (!fs.existsSync(mobileDist)) {
  console.warn('mobile/dist was not found; skipping copy into website/dist/mobile.');
  process.exit(0);
}

fs.rmSync(websiteMobileDist, { recursive: true, force: true });
fs.mkdirSync(path.dirname(websiteMobileDist), { recursive: true });
fs.cpSync(mobileDist, websiteMobileDist, { recursive: true });
console.log('Synced mobile/dist -> website/dist/mobile');
