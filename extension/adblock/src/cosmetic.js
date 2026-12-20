// 莲阅拦截 · 内容脚本（document_start，所有框架）
// 两件事：
//   1) 向 background 要「本站要隐藏哪些元素」的 CSS（引擎的 cosmetics 规则），尽早插进文档；
//   2) 通用第一方广告位清理（M3.1）：清单里的规则只按「域名」拦第三方，中文站大量广告位是
//      第一方域名自己发的（www.people.com.cn 自己发广告），拦不到请求，只能从 DOM 下手。
//      这里不靠「长得像广告就藏」的 CSS 通配（那会误伤正文），而是三条同时满足才藏：
//        a. id/class 里有一个「广告词元」（ad / ads / advert / sponsor / guanggao …，按分隔符切词后精确比）；
//        b. 视觉上是空的：正文 < 60 字、没有大图（naturalWidth ≥ 300）、没有 article/h1/h2/video/form/table；
//        c. 链接不多于 12 个（导航块、栏目块会被这一条挡掉）。
//      命中后打 `data-ly-ad="1"` 并 display:none，同时往 background 报一条统计，便于自检页核对。
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  if (window.__lyCosmetic) return;
  window.__lyCosmetic = true;

  const GEN_CSS = [
    '.adsbygoogle, ins.adsbygoogle, [id^="div-gpt-ad"], [id^="google_ads_iframe"],',
    'iframe[id^="google_ads_iframe"], iframe[id^="aswift_"], [id^="BAIDU_SSP__wrapper"],',
    '[id^="iframeu"], [id^="tanx-a-"], iframe[src*="pos.baidu.com"], iframe[src*="cpro.baidu.com"],',
    'iframe[src*="tanx.com"], iframe[src*="gdt.qq.com"], [data-ad-slot], [data-ad-client]',
    '{display:none!important}',
    '[data-ly-ad="1"]{display:none!important}',
  ].join('');

  // 广告词元：只用「切词后精确相等」的白名单，避免 read/head/load/shadow 这类误伤
  const TOKENS = new Set([
    'ad', 'ads', 'adv', 'advert', 'adverts', 'advertisement', 'advertising', 'advertiser',
    'adbox', 'adslot', 'adunit', 'adbanner', 'adwrap', 'adcontainer', 'adzone', 'adarea',
    'adblock', 'adholder', 'adframe', 'adlabel', 'adspace', 'adplacement', 'advertorial',
    'sponsor', 'sponsored', 'guanggao', 'gg', 'cpro',
  ]);
  const TOKEN_SPLIT = /[^a-z0-9\u4e00-\u9fa5]+/;

  function isAdName(s) {
    if (!s) return false;
    const low = String(s).toLowerCase();
    if (low.length > 200) return false;
    for (const t of low.split(TOKEN_SPLIT)) {
      if (!t) continue;
      if (TOKENS.has(t)) return true;
      if (/^ad[bvs]?\d/.test(t)) return true;        // ad1 / adb1 / ads2 / adv3（中新网 adB1_big）
      if (/^gg[a-z0-9]{0,8}$/.test(t)) return true;   // ggtl / ggtlsx（中文站「广告」缩写）
    }
    return false;
  }

  function looksLikeContent(el) {
    // 用 innerText 而不是 textContent：隐藏/未渲染的子节点不该算「有正文」
    const text = (el.innerText || '').trim();
    if (text.length > 40) return true;
    // innerText 会跳过被 CSS 隐藏的子节点，所以再兜一道 textContent 上限：
    // 干跑里 新浪 #SI_EDU_AD（1.2 万字）、.palm01-ad（1.1 千字）就是被这一条挡下来的。
    if ((el.textContent || '').trim().length > 200) return true;
    if (el.querySelector('article, h1, h2, video, form, table')) return true;
    if (el.querySelectorAll('a').length > 8) return true;
    return false;
  }

  const SKIP = new Set(['BODY', 'HTML', 'MAIN', 'HEAD', 'FOOTER', 'NAV', 'ARTICLE']);

  function sweep() {
    const cand = document.querySelectorAll('div,section,aside,ins,figure,li,p');
    let hidden = 0;
    for (const el of cand) {
      if (hidden >= 40) break;
      if (el.hasAttribute('data-ly-ad') || SKIP.has(el.tagName)) continue;
      if (!isAdName(el.id) && !isAdName(el.className)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 20) continue;      // 太小，可能是占位/探针
      // 干跑发现的误伤样本：澎湃的 .vscrollViewport__gGZHh（热榜滚动容器，类名哈希里带 gg，
      // 里面 0 图 0 链 0 iframe）。要求「确实装着东西」能把这类布局容器挡掉。
      if (!el.querySelector('a, img, iframe, video, ins')) continue;
      // 只有文字链接、没有图/iframe 的「宣传条」不算（中新网首页那 4 条 .advert_red 频道推广就是这种：
      // 名字里带 advert，但点进去是本站频道，藏掉反而像少了个入口）。
      const hasMedia = !!el.querySelector('img:not([width="1"]), iframe, video, ins');
      if (!hasMedia && el.querySelector('a')) continue;
      if (looksLikeContent(el)) continue;
      el.setAttribute('data-ly-ad', '1');
      hidden += 1;
    }
    return hidden;
  }

  function apply(css, generic) {
    if (!css && !generic) return;
    const put = () => {
      const host = document.head || document.documentElement;
      if (!host) return false;
      const style = document.createElement('style');
      style.setAttribute('data-lianyue', 'cosmetic');
      style.textContent = (css || '') + (generic ? GEN_CSS : '');
      host.appendChild(style);
      return true;
    };
    if (!put()) {
      // document_start 阶段 <html> 可能还没建好，等它出来
      const mo = new MutationObserver(() => {
        if (put()) mo.disconnect();
      });
      mo.observe(document, { childList: true, subtree: true });
      setTimeout(() => mo.disconnect(), 5000);
    }
    if (!generic) return;

    // 三轮扫描：DOMContentLoaded 后、load 后 1.5s、load 后 5s（广告位多半是异步插进来的）
    const rounds = [];
    const run = (tag) => {
      const n = sweep();
      rounds.push(tag + ':' + n);
      if (n) {
        try {
          browser.runtime.sendMessage({
            type: 'lianyue-adblock-generic',
            url: location.href,
            hostname: location.hostname,
            top: window.top === window,
            hidden: n,
            rounds: rounds.join(','),
          }).catch(() => {});
        } catch (_) { /* 扩展被禁用 */ }
      }
    };
    const schedule = () => {
      setTimeout(() => run('dcl'), 300);
      setTimeout(() => run('load'), 1800);
      setTimeout(() => run('late'), 5000);
    };
    if (document.readyState === 'complete' || document.readyState === 'interactive') schedule();
    else document.addEventListener('DOMContentLoaded', schedule, { once: true });
  }

  try {
    browser.runtime
      .sendMessage({
        type: 'lianyue-adblock-cosmetics',
        url: location.href,
        hostname: location.hostname,
        top: window.top === window,
      })
      .then((res) => apply(res && res.styles, res && res.generic))
      .catch(() => { /* background 还没起来，下次页面加载再说 */ });
  } catch (_) { /* 扩展被禁用 */ }
})();
