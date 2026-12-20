#!/usr/bin/env node
// 打包莲阅拦截扩展：esbuild 打 IIFE → 拷静态文件 → 生成 XPI
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, '..', 'extension', 'adblock', 'src');
const OUT = path.resolve(here, '..', 'build', 'xpi');
const STAGE = path.resolve(here, '..', 'build', 'adblock-ext');

fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const MODULES = process.env.LY_MODULES || path.resolve(here, '..', '.cache', 'p2', 'node_modules');
const DEV = process.env.LY_M1_DEV === '1';
const OUT_DEV = path.resolve(here, '..', 'build', 'xpi-dev');
execFileSync(npx, ['esbuild', path.join(SRC, 'background.mjs'),
  '--bundle', '--format=iife', '--target=firefox128',
  '--outfile=' + path.join(STAGE, 'background.js'), '--minify',
  ...(DEV ? ['--define:__M1_DEV__=true'] : [])],
  { stdio: 'inherit', shell: true, env: { ...process.env, NODE_PATH: MODULES } });

for (const f of ['manifest.json']) {
  fs.copyFileSync(path.resolve(here, '..', 'extension', 'adblock', f), path.join(STAGE, f));
}
for (const f of ['popup.html', 'popup.js', 'blocked.html', 'blocked.js', 'blocked.css', 'debug.html', 'debug.js', 'options.html', 'options.js', 'cosmetic.js']) {
  fs.copyFileSync(path.join(SRC, f), path.join(STAGE, f));
}
for (const f of ['engine.bin', 'tracker-domains.txt', 'engine-meta.json']) {
  const src = path.resolve(here, '..', 'build', f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(STAGE, f));
  else console.warn('!! 缺少 build/' + f + '（先跑 node scripts/build-engine.mjs）');
}

// 用 zip 打 XPI（Compress-Archive 只认 .zip，打完改名）
const outDir = DEV ? (fs.mkdirSync(OUT_DEV, { recursive: true }), OUT_DEV) : OUT;
const xpi = path.join(outDir, 'lianyue-adblock@lianyue.local.xpi');
const zipTmp = xpi + '.zip';
for (const f of [xpi, zipTmp]) if (fs.existsSync(f)) fs.rmSync(f);
execFileSync('powershell', ['-NoProfile', '-Command',
  `Compress-Archive -Path '${STAGE}\\*' -DestinationPath '${zipTmp}' -Force`], { stdio: 'inherit' });
fs.renameSync(zipTmp, xpi);

const size = fs.statSync(xpi).size;
console.log(`XPI: ${xpi}  ${(size / 1048576).toFixed(2)} MB`);
console.log('stage 内容:', fs.readdirSync(STAGE).join(', '));
