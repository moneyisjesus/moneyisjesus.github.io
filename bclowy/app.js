'use strict';

// Posts come straight from the Blogger feed of bclowychinese.blogspot.com (JSONP, no server needed).
const BLOG = 'https://bclowychinese.blogspot.com';
const PAGE = 150;

// Sections that always have a tab, right after 最新, even before the blog has posts for them.
// A blog post lands in the section when it carries the section's name or one of these labels.
const PINNED = { '大馬新聞': ['大馬新聞', '大马新闻', '馬來西亞', '马来西亚', '大馬', '大马', 'Malaysia', 'Malaysia news'] };
const PINNED_OF = {};
Object.entries(PINNED).forEach(([name, labels]) => labels.forEach(l => { PINNED_OF[l.toLowerCase()] = name; }));
const canon = label => PINNED_OF[String(label).trim().toLowerCase()] || label;

// ---------- ads ----------
// Ads stay off until an AdSense publisher ID and ad-unit IDs are filled in here.
// client looks like 'ca-pub-1234567890123456'; each slot is the 10-digit ad-unit ID from AdSense.
// A slot left empty simply shows no ad in that position.
const ADS = {
  client: '',
  slots: {
    top: '',         // banner under the lead stories on the home page
    feed: '',        // box between every 5 stories in the list
    articleTop: '',  // banner under an article's headline
    articleMid: '',  // box in the middle of a long article
    articleEnd: '',  // box at the end of an article
    related: ''      // box inside the "more stories" list under an article
  }
};
const FEED_AD_EVERY = 5;
// Telegram channel readers can join. The button shows under an article unless the post already links to it.
const TELEGRAM = 'https://t.me/eatguanews';
const AD_SHAPE = { top: 'banner', articleTop: 'banner', feed: 'box', articleMid: 'box', articleEnd: 'box', related: 'box' };
// Open the app with ?adpreview at the end of the address to see where every ad position sits.
const adPreview = new URLSearchParams(location.search).has('adpreview');
const adsOn = /^ca-pub-\d+$/.test(ADS.client);
const asked = new WeakSet();

function ad(kind) {
  const shape = AD_SHAPE[kind];
  if (adPreview) {
    return `<div class="ad ad-${shape}"><span class="ad-label">廣告</span><div class="ad-demo">${shape === 'banner' ? '橫幅廣告位置' : '大矩形廣告位置'}</div></div>`;
  }
  if (!adsOn || !ADS.slots[kind]) return '';
  return `<div class="ad ad-${shape}"><span class="ad-label">廣告</span><ins class="adsbygoogle" style="display:block" data-ad-client="${ADS.client}" data-ad-slot="${ADS.slots[kind]}" data-ad-format="${shape === 'banner' ? 'horizontal' : 'rectangle'}" data-full-width-responsive="true"></ins></div>`;
}
function fillAds(root) {
  if (!adsOn || adPreview) return;
  root.querySelectorAll('ins.adsbygoogle').forEach(el => {
    if (asked.has(el)) return;
    asked.add(el);
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* blocked */ }
  });
}
if (adsOn && !adPreview) {
  const s = document.createElement('script');
  s.async = true; s.crossOrigin = 'anonymous';
  s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + ADS.client;
  document.head.appendChild(s);
}

// ---------- Android app ----------
// Inside the Android app, window.BCAds is provided by the app itself (Google AdMob).
// In a browser it doesn't exist and these calls do nothing.
const appAds = window.BCAds || null;
function tellApp(fn) {
  try { if (appAds && typeof appAds[fn] === 'function') return appAds[fn](); } catch { /* not in the app */ }
}
// Where the law requires it, the app offers a link to change ad privacy choices.
window.bcAdState = function () {
  const link = document.getElementById('ad-privacy');
  if (link) link.hidden = !tellApp('privacyOptionsRequired');
};

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let posts = [];
let section = '最新';
let shown = 20;
let current = null;
let saved = store.get('saved', []);
let fontSize = store.get('font', 18);

// ---------- feed ----------
function jsonp(path) {
  return new Promise((resolve, reject) => {
    const cb = 'bc' + Date.now() + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = () => { clearTimeout(timer); delete window[cb]; s.remove(); };
    const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, 15000);
    window[cb] = data => { done(); resolve(data); };
    s.onerror = () => { done(); reject(new Error('network')); };
    s.src = `${BLOG}${path}${path.includes('?') ? '&' : '?'}alt=json-in-script&callback=${cb}`;
    document.head.appendChild(s);
  });
}
function firstImg(html) { const m = /<img[^>]+src="([^"]+)"/i.exec(html); return m ? m[1] : ''; }
function sized(url, w) {
  if (!url) return '';
  return url.replace(/\/s\d+(-c)?\//, `/w${w}/`).replace(/\/w\d+-h\d+(-[a-z]+)*\//, `/w${w}/`)
    .replace(/=s\d+(-c)?$/, `=w${w}`).replace(/=w\d+-h\d+(-[a-z]+)*$/, `=w${w}`);
}
function toText(html) { const d = document.createElement('div'); d.innerHTML = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''); return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
function parse(e) {
  const html = e.content?.$t || e.summary?.$t || '';
  return {
    id: e.id.$t,
    title: e.title?.$t || '（無標題）',
    url: (e.link || []).find(l => l.rel === 'alternate')?.href || BLOG,
    date: e.published.$t,
    updated: e.updated?.$t || e.published.$t,
    labels: [...new Set((e.category || []).map(c => canon(c.term)))],
    thumb: e.media$thumbnail?.url || firstImg(html),
    html,
    text: toText(html).slice(0, 4000)
  };
}
async function loadPosts() {
  const all = [];
  let start = 1, total = Infinity;
  while (start <= total) {
    const data = await jsonp(`/feeds/posts/default?max-results=${PAGE}&start-index=${start}`);
    const f = data.feed;
    total = +(f.openSearch$totalResults?.$t || 0);
    const entries = f.entry || [];
    all.push(...entries.map(parse));
    if (!entries.length) break;
    start += entries.length;
  }
  return all.sort((a, b) => b.date.localeCompare(a.date));
}
const signature = list => list.map(p => p.id + '|' + (p.updated || p.date)).join('\n');

// ---------- time ----------
function ago(iso) {
  const t = new Date(iso), s = (Date.now() - t) / 1000;
  if (s < 60) return '剛剛';
  if (s < 3600) return Math.floor(s / 60) + ' 分鐘前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小時前';
  if (s < 86400 * 7) return Math.floor(s / 86400) + ' 天前';
  return `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日`;
}

// ---------- rendering ----------
function labelCounts() {
  const c = {};
  posts.forEach(p => p.labels.forEach(l => { c[l] = (c[l] || 0) + 1; }));
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}
function renderSections() {
  const names = ['最新', ...Object.keys(PINNED), ...labelCounts().map(([l]) => l).filter(l => !(l in PINNED))];
  $('#sections').innerHTML = names.map(n => `<button class="sec${n === section ? ' active' : ''}" data-sec="${esc(n)}">${esc(n)}</button>`).join('');
}
function metaHtml(p) {
  return `<span class="meta">${p.labels[0] ? `<span class="tag">${esc(p.labels[0])}</span>` : ''}<span>${ago(p.date)}</span></span>`;
}
function itemHtml(p) {
  return `<button class="item" data-post="${posts.indexOf(p)}">
    <span class="txt"><h3>${esc(p.title)}</h3>${metaHtml(p)}</span>
    ${p.thumb ? `<img src="${esc(sized(p.thumb, 320))}" alt="" loading="lazy">` : ''}
  </button>`;
}
function tileHtml(p) {
  return `<button class="tile" data-post="${posts.indexOf(p)}"><img src="${esc(sized(p.thumb, 480))}" alt="" loading="lazy">
    <h3>${esc(p.title)}</h3>${metaHtml(p)}</button>`;
}
// Home page layout: one big lead story, two picture stories, then the list.
function layout() {
  const list = section === '最新' ? posts : posts.filter(p => p.labels.includes(section));
  const lead = list[0] && list[0].thumb ? list[0] : null;
  let rest = lead ? list.slice(1) : list;
  let tiles = [];
  if (lead && rest.length >= 3 && rest[0].thumb && rest[1].thumb) { tiles = rest.slice(0, 2); rest = rest.slice(2); }
  return { list, lead, tiles, rest };
}
function rowsHtml(rest, from, to) {
  let html = '';
  for (let i = from; i < Math.min(to, rest.length); i++) {
    html += itemHtml(rest[i]);
    if ((i + 1) % FEED_AD_EVERY === 0 && i + 1 < rest.length) html += ad('feed');
  }
  return html;
}
function renderFeed() {
  const { list, lead, tiles, rest } = layout();
  const feed = $('#feed');
  if (!list.length) { feed.innerHTML = `<div class="empty">${section in PINNED ? esc(section) + '還沒有文章，稍後再來看看。' : '這個分類還沒有文章。'}</div>`; return; }
  feed.innerHTML =
    (lead ? `<button class="hero" data-post="${posts.indexOf(lead)}"><img src="${esc(sized(lead.thumb, 960))}" alt="">
      <span class="cap"><h2>${esc(lead.title)}</h2><span class="meta">${lead.labels[0] ? `<span>${esc(lead.labels[0])}</span>` : ''}<span>${ago(lead.date)}</span></span></span></button>` : '')
    + (tiles.length ? `<div class="pair">${tiles.map(tileHtml).join('')}</div>` : '')
    + ad('top')
    + (rest.length ? `<div class="list" id="rows">${rowsHtml(rest, 0, shown)}</div>` : '')
    + (rest.length > shown ? '<button class="more" id="more">載入更多</button>' : '');
  fillAds(feed);
}
function showMore() {
  const { rest } = layout();
  const rows = $('#rows'); if (!rows) return;
  rows.insertAdjacentHTML('beforeend', rowsHtml(rest, shown, shown + 20));
  shown += 20;
  if (shown >= rest.length) $('#more')?.remove();
  fillAds(rows);
}
function renderCats() {
  const counts = labelCounts();
  const cats = [...Object.keys(PINNED).map(n => [n, (counts.find(([l]) => l === n) || [n, 0])[1]]), ...counts.filter(([l]) => !(l in PINNED))];
  $('#cats').innerHTML = cats.map(([l, n]) => `<button class="cat" data-cat="${esc(l)}">${esc(l)}<span>${n} 篇</span></button>`).join('')
    || '<div class="empty">還沒有分類。</div>';
}
function renderSaved() {
  const list = posts.filter(p => saved.includes(p.id));
  $('#saved').innerHTML = list.length ? `<div class="list">${list.map(itemHtml).join('')}</div>`
    : '<div class="empty">還沒有收藏。打開文章，按 ☆ 收藏。</div>';
}
function runSearch() {
  const q = $('#q').value.trim().toLowerCase();
  if (!q) { $('#results').innerHTML = ''; return; }
  const list = posts.filter(p => p.title.toLowerCase().includes(q) || p.text.toLowerCase().includes(q) || p.labels.some(l => l.toLowerCase().includes(q)));
  $('#results').innerHTML = list.length ? `<p class="meta count">找到 ${list.length} 篇</p><div class="list">${list.map(itemHtml).join('')}</div>`
    : '<div class="empty">找不到相關文章。</div>';
}

// ---------- article ----------
const EMBED_OK = /^https:\/\/(www\.)?(youtube\.com|youtube-nocookie\.com|player\.bilibili\.com|www\.facebook\.com|player\.vimeo\.com)\//;
// Shopping links do not belong here: Shopee only approved the owner's Facebook and Instagram, and its terms
// bar links on media that also shows 4D results. Removes the link with its product box and "commission" label.
// To bring them back, delete this function's call.
const SHOP = 'a[href*="shopee."],a[href*="shp.ee"]';
function dropShopLinks(root) {
  const AD = /购物推广|購物推廣|联盟链接|聯盟連結/;
  root.querySelectorAll(SHOP).forEach(a => {
    if (!root.contains(a)) return;
    let box = a.parentElement;
    while (box && box !== root && !AD.test(box.textContent)) box = box.parentElement;
    if (box && box !== root && box.textContent.trim().length < 700 && ![...box.querySelectorAll('a[href]')].some(x => !x.matches(SHOP))) { box.remove(); return; }
    const p = a.closest('p');
    (a.closest('li') || (p && p.textContent.trim().length < 120 ? p : a)).remove();
  });
  [...root.querySelectorAll('p,div,span,strong,small,em,li,h2,h3,h4,aside,section')].reverse().forEach(e => {
    const t = e.textContent.trim();
    if (root.contains(e) && t.length < 160 && (/我可能?[获獲]得?佣金/.test(t) || /^Shopee 推[广廣]$/.test(t)) && !e.querySelector('a[href],img')) e.remove();
  });
}
function clean(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,link,meta,form,object,embed').forEach(n => n.remove());
  dropShopLinks(doc.body);
  doc.querySelectorAll('*').forEach(el => {
    [...el.attributes].forEach(a => {
      if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      else if (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name);
    });
    if (el.tagName === 'A') { el.target = '_blank'; el.rel = 'noopener'; }
    if (el.tagName === 'IMG') { el.loading = 'lazy'; el.removeAttribute('width'); el.removeAttribute('height'); el.src = sized(el.getAttribute('src'), 1200); }
    if (el.tagName === 'IFRAME') {
      if (!EMBED_OK.test(el.getAttribute('src') || '')) el.remove();
      else { el.removeAttribute('width'); el.removeAttribute('height'); el.classList.add('embed'); el.setAttribute('allowfullscreen', ''); }
    }
  });
  // A long article gets one ad half-way down, between two blocks of the post.
  let box = doc.body;
  while (box.children.length === 1 && box.firstElementChild.tagName === 'DIV') box = box.firstElementChild;
  const blocks = [...box.children];
  if (blocks.length >= 6) blocks[Math.floor(blocks.length / 2) - 1].insertAdjacentHTML('afterend', ad('articleMid'));
  return doc.body.innerHTML;
}
function related(p) {
  const same = posts.filter(x => x !== p && x.labels.some(l => p.labels.includes(l)));
  const others = posts.filter(x => x !== p && !same.includes(x));
  return [...same, ...others].slice(0, 6);
}
function openPost(i, push = true) {
  const p = posts[i]; if (!p) return;
  const wasOpen = !$('#reader').hidden;
  current = p;
  const more = related(p);
  const body = $('#reader-body');
  body.innerHTML = `<h1>${esc(p.title)}</h1>
    <div class="meta">${p.labels.map(l => `<span class="tag">${esc(l)}</span>`).join('')}<span>${ago(p.date)}</span></div>
    ${ad('articleTop')}
    <div class="content">${clean(p.html)}</div>
    <a class="orig" href="${esc(p.url)}" target="_blank" rel="noopener">在部落格開啟原文 ›</a>
    ${p.html.includes('t.me/eatguanews') ? '' : `<a class="tg" href="${TELEGRAM}" target="_blank" rel="noopener"><span>想更快看到大馬新聞？</span><b>加入 Telegram 頻道</b></a>`}
    ${ad('articleEnd')}
    ${more.length ? `<section class="related"><h2>更多文章</h2><div class="list">${more.slice(0, 3).map(itemHtml).join('')}${more.length > 3 ? ad('related') : ''}${more.slice(3).map(itemHtml).join('')}</div></section>` : ''}`;
  fillAds(body);
  $('#save').classList.toggle('on', saved.includes(p.id));
  $('#save').textContent = saved.includes(p.id) ? '★' : '☆';
  $('#reader').hidden = false; $('#reader').scrollTop = 0;
  document.body.style.overflow = 'hidden';
  // Going from one article to the next replaces the entry, so Back always returns to the list.
  if (push) history[wasOpen ? 'replaceState' : 'pushState']({ post: i }, '', '#post-' + i);
}
function closePost() {
  const wasOpen = !$('#reader').hidden;
  $('#reader').hidden = true; document.body.style.overflow = ''; current = null;
  if (wasOpen) tellApp('articleClosed'); // the app may show a full-screen ad between articles
}
window.addEventListener('popstate', e => {
  if (e.state && Number.isInteger(e.state.post)) openPost(e.state.post, false); else closePost();
});
function setFont(px) {
  fontSize = Math.max(14, Math.min(26, px)); store.set('font', fontSize);
  document.documentElement.style.setProperty('--font', fontSize + 'px');
}

// ---------- navigation ----------
function show(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('#sections').hidden = view !== 'home';
  if (view === '4d' && window.BC4D) window.BC4D.mount($('#fourd'));
  if (view === 'cats') renderCats();
  if (view === 'saved') renderSaved();
  if (view === 'search') setTimeout(() => $('#q').focus(), 50);
  window.scrollTo(0, 0);
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2200);
}

document.addEventListener('click', e => {
  const t = e.target;
  const tab = t.closest('.tabs button'); if (tab) return show(tab.dataset.view);
  const sec = t.closest('[data-sec]');
  if (sec) { section = sec.dataset.sec; shown = 20; renderSections(); renderFeed(); $(`[data-sec="${CSS.escape(section)}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); window.scrollTo(0, 0); return; }
  const cat = t.closest('[data-cat]');
  if (cat) { section = cat.dataset.cat; shown = 20; show('home'); renderSections(); renderFeed(); return; }
  const post = t.closest('[data-post]'); if (post) return openPost(+post.dataset.post);
  if (t.closest('#more')) return showMore();
});
$('#close').onclick = () => history.back();
$('#font-up').onclick = () => setFont(fontSize + 2);
$('#font-down').onclick = () => setFont(fontSize - 2);
$('#save').onclick = () => {
  if (!current) return;
  const on = !saved.includes(current.id);
  saved = on ? [current.id, ...saved] : saved.filter(id => id !== current.id);
  store.set('saved', saved);
  $('#save').classList.toggle('on', on); $('#save').textContent = on ? '★' : '☆';
  toast(on ? '已收藏' : '已取消收藏');
};
$('#share').onclick = async () => {
  if (!current) return;
  try {
    if (navigator.share) await navigator.share({ title: current.title, url: current.url });
    else { await navigator.clipboard.writeText(current.url); toast('已複製連結'); }
  } catch { /* cancelled */ }
};
$('#q').addEventListener('input', runSearch);
$('#search-form').onsubmit = e => { e.preventDefault(); runSearch(); $('#q').blur(); };

async function refresh(spin = false) {
  if (spin) $('#refresh').classList.add('spin');
  try {
    const fresh = await loadPosts();
    // Redraw only when the blog actually changed, so the page (and its ads) don't reload for nothing.
    const changed = signature(fresh) !== signature(posts);
    if (changed && current) current = fresh.find(p => p.id === current.id) || current;
    posts = fresh;
    store.set('posts', posts);
    if (changed) { renderSections(); renderFeed(); }
    else if (spin) toast('已是最新');
  } catch {
    if (!posts.length) $('#feed').innerHTML = '<div class="error">無法載入文章，請檢查網路連線後再試。</div>';
    else toast('離線中，顯示上次載入的文章');
  } finally { $('#refresh').classList.remove('spin'); }
}
$('#refresh').onclick = async () => {
  if (!$('#view-4d').classList.contains('active')) return refresh(true);
  $('#refresh').classList.add('spin');
  try { await window.BC4D?.refresh(); } finally { $('#refresh').classList.remove('spin'); }
};
$('#ad-privacy').onclick = e => { e.preventDefault(); tellApp('showPrivacyOptions'); };

// ---------- start ----------
setFont(fontSize);
window.bcAdState();
const startView = location.hash === '#4d' ? '4d' : '';
history.replaceState(null, '', location.pathname + (adPreview ? '?adpreview' : ''));
posts = store.get('posts', []).map(p => ({ ...p, labels: [...new Set((p.labels || []).map(canon))] }));
if (posts.length) { renderSections(); renderFeed(); }
if (startView) show(startView);
refresh();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
