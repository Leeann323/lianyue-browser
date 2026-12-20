// 莲阅拦截 · 自检页脚本：拉 background 统计 + 跑探针（内置规则 / 三分类 / 自定义规则）
const out = document.getElementById('out');
const stamp = () => Date.now();

const BASE_PROBES = [
  { name: 'doubleclick（广告/追踪）', url: () => 'https://securepubads.g.doubleclick.net/tag/js/gpt.js?ly=' + stamp() },
  { name: 'googletagmanager（追踪）', url: () => 'https://www.googletagmanager.com/gtag/js?id=G-LYTEST&ly=' + stamp() },
  { name: 'jsdelivr（对照，应放行）', url: () => 'https://cdn.jsdelivr.net/npm/left-pad@1.3.0/index.js?ly=' + stamp() },
];
const CUSTOM_RULE = '||lianyue-probe.invalid^';
const CUSTOM_PROBE = { name: '自定义规则目标（应被拦）', url: () => 'https://lianyue-probe.invalid/a.js?ly=' + stamp() };

const probeResult = [];

async function tryFetch(label, url) {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    probeResult.push(label + ' -> fetch ok status=' + r.status);
    return false;
  } catch (err) {
    probeResult.push(label + ' -> fetch 失败: ' + String(err && err.message ? err.message : err).slice(0, 60));
    return true;
  }
}

async function runProbes() {
  for (const p of BASE_PROBES) await tryFetch(p.name, p.url());

  const before = await browser.runtime.sendMessage({ type: 'lianyue-adblock-get-rules' });
  const saved = before.userRules || '';
  await browser.runtime.sendMessage({ type: 'lianyue-adblock-set-rules', userRules: CUSTOM_RULE });
  await tryFetch(CUSTOM_PROBE.name, CUSTOM_PROBE.url());
  await browser.runtime.sendMessage({ type: 'lianyue-adblock-set-rules', userRules: saved });
  probeResult.push('（自定义规则已还原：' + (saved ? '有 ' + saved.split('\n').length + ' 条' : '空') + '）');
}

function line(k, v) { return k + ': ' + v; }

async function tick() {
  let data;
  try {
    data = await browser.runtime.sendMessage({ type: 'lianyue-adblock-debug' });
  } catch (err) {
    out.textContent = 'sendMessage 失败: ' + (err && err.message ? err.message : err);
    return;
  }
  const rows = [
    '=== 自检 ===',
    line('ready', data.ready),
    line('engine error', data.error || '(none)'),
    line('loadedAt', data.loadedAt ? new Date(data.loadedAt).toISOString() : '(not loaded)'),
    line('version', data.version),
    line('tracker domains', data.trackerDomains),
    line('cosmetic calls/sites', data.cosmeticCalls + ' / ' + data.cosmeticSites),
    line('requests seen', data.seen),
    line('matched', data.matched),
    line('allowlist', JSON.stringify(data.allowlist)),
    '',
    '=== 探针 ===',
  ];
  if (!probeResult.length) rows.push('(尚未跑完)');
  for (const r of probeResult) rows.push(r);
  rows.push('', '=== 最近命中 ===');
  if (!data.log.length) rows.push('(无)');
  for (const e of data.log.slice().reverse()) {
    rows.push('[' + e.cat + '/' + e.type + '] ' + e.url);
    rows.push('     rule: ' + (e.rule || '(empty)'));
  }
  out.textContent = rows.join('\n');
  document.title = 'SELFTEST seen=' + data.seen + ' matched=' + data.matched;
}

(async () => {
  tick();
  await runProbes();
  tick();
  setInterval(tick, 2000);
})();
