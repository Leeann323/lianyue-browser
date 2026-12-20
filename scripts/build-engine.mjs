#!/usr/bin/env node
// 编译内置拦截清单 → build/engine.bin（引擎序列化）+ build/tracker-domains.txt（三分类用）+ build/engine-meta.json
// 依赖：@ghostery/adblocker（MPL-2.0），装在 .cache/p2/node_modules
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const LISTS = path.join(ROOT, 'lists');
const BUILD = path.join(ROOT, 'build');
const MODULES = process.env.LY_MODULES || path.resolve(ROOT, '.cache', 'p2', 'node_modules');

const sha256v = (text) => crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

const require = createRequire(path.join(MODULES, 'noop.js'));
const { FiltersEngine, Request, ENGINE_VERSION } = require('@ghostery/adblocker');

const manifest = JSON.parse(fs.readFileSync(path.join(LISTS, 'manifest.json'), 'utf8'));
const enabled = manifest.lists.filter((l) => l.enabled !== false);

const texts = [];
const trackerHosts = new Set();
const perList = [];

for (const l of enabled) {
  const p = path.join(LISTS, l.file);
  if (!fs.existsSync(p)) {
    console.warn('!! 缺清单文件，跳过:', l.file);
    continue;
  }
  const text = fs.readFileSync(p, 'utf8');
  texts.push(text);
  let filters = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;
    filters += 1;
    if (l.category !== 'tracker') continue;
    // ||host^ / ||host^$type —— 只取纯域名规则做追踪器索引
    const m = /^\|\|([a-z0-9._-]+)\^(?:\$|$)/i.exec(line);
    if (m) trackerHosts.add(m[1].toLowerCase());
  }
  perList.push({ file: l.file, name: l.name, category: l.category, license: l.license, bytes: Buffer.byteLength(text), filters });
  console.log(`  ${l.category.padEnd(9)} ${l.file.padEnd(34)} ${(Buffer.byteLength(text) / 1024).toFixed(0).padStart(6)} KB`);
}

const all = texts.join('\n');
const t0 = performance.now();
const engine = FiltersEngine.parse(all, { enableCompression: false });

// `$redirect=noopjs` 这类规则要把请求重定向到一段本地资源，资源由 build/resources.json 提供
// （scripts/fetch-resources.py 按清单里真正用到的目标裁出来的，约 12 KB）。
// 没有它，引擎只能给「空 body」的 data: 占位，google-ima.js / chartbeat.js 这种「假 API」就失效。
const resPath = path.join(BUILD, 'resources.json');
let redirectCount = 0;
if (fs.existsSync(resPath)) {
  const text = fs.readFileSync(resPath, 'utf8');
  engine.updateResources(text, 'lianyue:' + sha256v(text));
  redirectCount = (JSON.parse(text).redirects || []).length;
  console.log('  resources  ' + redirectCount + ' 个 $redirect 资源（' + (Buffer.byteLength(text) / 1024).toFixed(1) + ' KB）');
} else {
  console.warn('!! 没有 build/resources.json：$redirect= 规则只会返回空 body（先跑 scripts/fetch-resources.py）');
}
const buildMs = Math.round(performance.now() - t0);

fs.mkdirSync(BUILD, { recursive: true });

const ser = Buffer.from(engine.serialize());
const enginePath = path.join(BUILD, 'engine.bin');
fs.writeFileSync(enginePath, ser);

// 追踪器官网域名索引（后缀匹配）：排序 + 去重，一行一个
const hosts = [...trackerHosts].sort();
const hostsPath = path.join(BUILD, 'tracker-domains.txt');
fs.writeFileSync(hostsPath, hosts.join('\n') + '\n');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const meta = {
  builtAt: new Date().toISOString(),
  engineVersion: ENGINE_VERSION,
  listCount: perList.length,
  listBytes: Buffer.byteLength(all),
  filters: perList.reduce((a, b) => a + b.filters, 0),
  trackerDomains: hosts.length,
  engineBytes: ser.length,
  engineSha256: sha256(ser),
  trackerBytes: fs.statSync(hostsPath).size,
  buildMs,
  redirectResources: redirectCount,
  lists: perList,
};
fs.writeFileSync(path.join(BUILD, 'engine-meta.json'), JSON.stringify(meta, null, 2));

// 抽样自检：确保编译结果真的能匹配
const probes = [
  ['https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script'],
  ['https://www.google-analytics.com/analytics.js', 'script'],
  ['https://cdn.jsdelivr.net/npm/left-pad@1.3.0/index.js', 'script'],
];
for (const [url, type] of probes) {
  const r = engine.match(Request.fromRawDetails({ url, type, sourceUrl: 'https://news.example.com/' }));
  console.log('probe', (r.match ? 'HIT ' : 'pass'), url, r.filter ? '← ' + r.filter.toString().slice(0, 60) : '');
}

const rprobe = engine.match(Request.fromRawDetails({ url: 'https://askdriver.com/t.js', type: 'script', sourceUrl: 'https://news.example.com/' }));
console.log('probe', rprobe.redirect ? 'REDIRECT ' + (rprobe.redirect.body || '').length + 'B' : (rprobe.match ? 'HIT(no redirect)' : 'pass'),
            'redirect=noopjs');

console.log('\nengine.bin  ' + (ser.length / 1048576).toFixed(2) + ' MB  sha256 ' + meta.engineSha256.slice(0, 16) + '…');
console.log('tracker-domains ' + (meta.trackerBytes / 1024).toFixed(0) + ' KB / ' + hosts.length + ' 条');
console.log('清单 ' + meta.listCount + ' 个 / 规则 ' + meta.filters + ' 条 / 编译 ' + buildMs + ' ms');
fs.writeFileSync(path.join(BUILD, 'engine-report.json'), JSON.stringify(meta, null, 2));
