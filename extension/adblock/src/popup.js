const $ = (id) => document.getElementById(id);

async function refresh() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  const info = await browser.runtime.sendMessage({ type: 'lianyue-adblock-stats', tabId: tab.id });
  const s = info.stats || { total: 0, ads: 0, trackers: 0, popups: 0 };
  $('total').textContent = s.total;
  $('ads').textContent = s.ads;
  $('trackers').textContent = s.trackers;
  $('popups').textContent = s.popups;
  let host = '';
  try { host = new URL(tab.url).hostname; } catch { /* about: 页面 */ }
  const paused = host && info.allowlisted.includes(host);
  $('pause').textContent = paused ? '恢复拦截本站' : '在本站暂停';
  $('pause').onclick = async () => {
    await browser.runtime.sendMessage({ type: 'lianyue-adblock-pause', host, pause: !paused });
    browser.tabs.reload(tab.id);
    window.close();
  };
  if (!host) $('pause').disabled = true;
}

refresh();
