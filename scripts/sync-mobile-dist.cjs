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

if (!fs.existsSync(tscBin) || !fs.existsSync(viteBin)) {
  console.log('Installing mobile app dependencies (npm ci)...');
  const installArgs = fs.existsSync(path.join(mobileDir, 'package-lock.json'))
    ? ['ci', '--no-audit', '--no-fund']
    : ['install', '--no-audit', '--no-fund'];
  if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ' + installArgs.join(' ')], {
      cwd: mobileDir,
      stdio: 'inherit',
    });
  } else {
    execFileSync('npm', installArgs, {
      cwd: mobileDir,
      stdio: 'inherit',
    });
  }
}

execFileSync(process.execPath, [tscBin, '-b'], {
  cwd: mobileDir,
  stdio: 'inherit',
});
execFileSync(process.execPath, [viteBin, 'build', '--configLoader', 'runner'], {
  cwd: mobileDir,
  stdio: 'inherit',
});

if (!fs.existsSync(path.join(mobileDist, 'index.html'))) {
  throw new Error('Mobile build succeeded without producing mobile/dist/index.html.');
}

fs.rmSync(websiteMobileDist, { recursive: true, force: true });
fs.mkdirSync(path.dirname(websiteMobileDist), { recursive: true });
fs.cpSync(mobileDist, websiteMobileDist, { recursive: true });
console.log('Synced mobile/dist -> website/dist/mobile');
