// 莲阅拦截 · 设置页
const $ = (id) => document.getElementById(id);
const CAT_LABEL = { ad: '广告', tracker: '追踪', annoyance: '干扰' };

async function initLists() {
  let meta;
  try {
    meta = await (await fetch(browser.runtime.getURL('engine-meta.json'))).json();
  } catch (err) {
    $('meta').textContent = '读不到 engine-meta.json：' + err.message;
    return;
  }
  const body = $('lists').querySelector('tbody');
  for (const l of meta.lists) {
    const tr = document.createElement('tr');
    const cat = document.createElement('span');
    cat.className = 'cat ' + l.category;
    cat.textContent = CAT_LABEL[l.category] || l.category;
    tr.innerHTML = `<td></td><td></td><td class="n">${l.filters.toLocaleString()}</td><td class="n">${(l.bytes / 1024).toFixed(0)} KB</td>`;
    tr.children[0].textContent = l.name;
    tr.children[1].appendChild(cat);
    body.appendChild(tr);
  }
  $('meta').textContent = `${meta.listCount} 个清单 / ${meta.filters.toLocaleString()} 条规则 / 引擎 ${meta.engineVersion} / 编译于 ${new Date(meta.builtAt).toLocaleString()}`;
}

async function initRules() {
  const r = await browser.runtime.sendMessage({ type: 'lianyue-adblock-get-rules' });
  $('rules').value = r.userRules || '';
  $('save').addEventListener('click', async () => {
    $('msg').textContent = '编译中…';
    const res = await browser.runtime.sendMessage({ type: 'lianyue-adblock-set-rules', userRules: $('rules').value });
    $('msg').textContent = res.userRulesOn ? '已生效' : '已清空自定义规则';
  });
}

async function initAllowlist() {
  const got = await browser.storage.local.get('allowlist');
  const list = got.allowlist || [];
  const ul = $('allow');
  ul.textContent = '';
  if (!list.length) {
    ul.innerHTML = '<li class="muted">（无）</li>';
    return;
  }
  for (const host of list) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = host;
    const del = document.createElement('a');
    del.className = 'del';
    del.textContent = '恢复拦截';
    del.onclick = async () => {
      await browser.runtime.sendMessage({ type: 'lianyue-adblock-pause', host, pause: false });
      initAllowlist();
    };
    li.appendChild(span);
    li.appendChild(del);
    ul.appendChild(li);
  }
}

async function initGeneric() {
  const box = $('generic');
  const msg = $('gmsg');
  const got = await browser.runtime.sendMessage({ type: 'lianyue-adblock-generic-get' });
  box.checked = got ? got.on !== false : true;
  box.addEventListener('change', async () => {
    const res = await browser.runtime.sendMessage({ type: 'lianyue-adblock-generic-set', on: box.checked });
    msg.textContent = res && res.on ? '已开启（刷新页面生效）' : '已关闭（刷新页面生效）';
  });
}

initLists();
initRules();
initAllowlist();
initGeneric();
