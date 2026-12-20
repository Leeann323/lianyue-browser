const p = new URLSearchParams(location.search);
const url = p.get('url') || '（未知）';
const rule = p.get('rule') || '（未提供）';
document.getElementById('blocked-url').textContent = url;
document.getElementById('blocked-rule').textContent = rule;

const btn = document.getElementById('load-anyway');
btn.addEventListener('click', async (e) => {
  e.preventDefault();
  if (!url.startsWith('http')) return;
  try {
    // 先登记「本次放行」，否则跳过去又被拦回来，会死循环
    await browser.runtime.sendMessage({ type: 'lianyue-adblock-bypass', url });
  } catch (err) {
    // 忽略：放行失败最坏结果是再拦一次
  }
  location.replace(url);
});
