/* 4D results widget for the B.C.LOWY blog and app.
   One file, used in three places: the blog's 4D page, the strip on top of the blog, and the app's 4D tab.
     <div class="bc4d" data-view="full"></div>    all operators, past dates
     <div class="bc4d" data-view="strip"></div>   short summary that links to the 4D page
     <script async src="https://moneyisjesus.github.io/bclowy/4d.js"></script>
   Results: 4dlivetoday.com free JSON API (CC BY 4.0, credit shown under the results).
   Only operators licensed in Malaysia or Singapore are listed. Unlicensed ones (Grand Dragon,
   9 Lotto, Perdana...) are left out on purpose: publishing their results is an offence in
   Malaysia (Common Gaming Houses Act 1953, s.4A). */
(function () {
  'use strict';
  if (window.BC4D) { window.BC4D.scan(); return; }

  const API = 'https://4dlivetoday.com/api/v1';
  const PAGE = 'https://bclowychinese.blogspot.com/p/4d.html';
  const DREAM = 'https://bclowychinese.blogspot.com/p/4d-dream-numbers.html';
  const OPS = [
    { id: 'magnum', zh: '萬能', en: 'Magnum 4D', bg: '#f7c600', ink: '#1b1600', at: 1140 },
    { id: 'damacai', zh: '大馬彩', en: 'Da Ma Cai 1+3D', bg: '#1d4fa3', ink: '#fff', at: 1140 },
    { id: 'toto', zh: '多多', en: 'Sports Toto 4D', bg: '#c8201c', ink: '#fff', at: 1140 },
    { id: 'sg', zh: '新加坡', en: 'Singapore 4D', bg: '#0c6fb8', ink: '#fff', at: 1110 },
    { id: 'sabah88', zh: '沙巴 88', en: 'Sabah 88 4D', bg: '#0b7a3b', ink: '#fff', at: 1140 },
    { id: 'stc', zh: '山打根', en: 'Sandakan STC 4D', bg: '#6b2f8a', ink: '#fff', at: 1140 },
    { id: 'cashsweep', zh: '大萬', en: 'Sarawak Cash Sweep', bg: '#006f7d', ink: '#fff', at: 1140 }
  ];
  const BY = Object.fromEntries(OPS.map(o => [o.id, o]));
  const LIVE_FROM = 18 * 60 + 25, LIVE_TO = 21 * 60 + 30; // Malaysia time
  const DRAW_WEEKDAYS = [0, 2, 3, 6]; // Sun, Wed, Sat, and Tue for special draws

  // ---------- small helpers ----------
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('bc4d:' + k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('bc4d:' + k, JSON.stringify(v)); } catch { /* blocked or full */ } }
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const is4 = n => /^\d{4}$/.test(n || '');
  const pad2 = n => String(n).padStart(2, '0');
  // Malaysia is UTC+8 all year, so this needs no time-zone data from the phone.
  function my() {
    const d = new Date(Date.now() + 8 * 3600e3);
    return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  const utc = iso => new Date(iso + 'T00:00:00Z');
  const addDays = (iso, n) => new Date(utc(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
  const WEEK = '日一二三四五六';
  const fmt = iso => { const d = utc(iso); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WEEK[d.getUTCDay()]}）`; };
  const fmtY = iso => utc(iso).getUTCFullYear() + '年' + fmt(iso);
  const clock = t => { const d = new Date(t + 8 * 3600e3); return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()); };

  async function call(path) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(API + path, { signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return (await res.json()).data;
    } finally { clearTimeout(timer); }
  }
  const mine = list => OPS.map(o => (list || []).find(r => r.operator === o.id)).filter(Boolean);
  const ten = a => { const x = (Array.isArray(a) ? a : []).slice(0, 10); while (x.length < 10) x.push(''); return x; };
  const complete = r => [r.first, r.second, r.third, ...ten(r.special), ...ten(r.consolation)].every(is4);

  // ---------- shared live data ----------
  const live = { rows: [], today: null, t: 0, failed: false, busy: false };
  const views = new Set();
  const saved = store.get('latest');
  if (saved && Array.isArray(saved.rows)) Object.assign(live, saved);

  async function loadSchedule() {
    const today = my().date;
    if (live.today && live.today.date === today) return;
    try {
      const list = (await call('/schedule')).schedule || [];
      const day = list.find(s => s.date === today);
      live.today = { date: today, special: !!day && day.kind === 'special', ops: day ? day.operators.map(o => o.id) : [] };
    } catch { live.today = null; } // fall back to the normal weekdays
  }
  function drawsToday(id) {
    const today = my().date;
    if (live.today && live.today.date === today) return live.today.ops.includes(id);
    return [0, 3, 6].includes(utc(today).getUTCDay());
  }
  const liveNow = () => { const m = my().min; return m >= LIVE_FROM && m <= LIVE_TO && OPS.some(o => drawsToday(o.id)); };
  const waiting = () => { const today = my().date; return OPS.some(o => drawsToday(o.id) && !live.rows.some(r => r.operator === o.id && r.date === today && complete(r))); };

  // Tonight's result is in but the source is still double-checking it, so a number could be corrected.
  const checking = () => { const today = my().date; return live.rows.some(r => r.date === today && r.status === 'verifying'); };

  async function load() {
    if (live.busy) return;
    live.busy = true;
    try {
      const [data] = await Promise.all([call('/latest'), loadSchedule()]);
      const rows = mine(data.results);
      if (!rows.length) throw new Error('empty');
      Object.assign(live, { rows, t: Date.now(), failed: false });
      store.set('latest', { rows, t: live.t, today: live.today });
    } catch { live.failed = true; }
    live.busy = false;
    views.forEach(v => v.draw());
    plan();
  }
  // Every minute while tonight's results are still coming in, otherwise every 15 minutes. Paused in the background.
  let timer = null;
  function plan() {
    clearTimeout(timer);
    if (document.hidden || !views.size) return;
    timer = setTimeout(load, liveNow() && (waiting() || checking()) ? 60e3 : live.failed ? 60e3 : 15 * 60e3);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && views.size && Date.now() - live.t > 45e3) load(); else plan();
  });

  // ---------- state of one operator tonight ----------
  function state(op, r) {
    const { date, min } = my();
    if (r && r.date === date) {
      if (!complete(r)) return { cls: 'live', text: '開彩中' };
      if (r.status === 'verifying') return { cls: 'wait', text: '核實中' };
      return { cls: 'done', text: '今日成績' };
    }
    if (!drawsToday(op.id)) return null;
    if (min < op.at) return { cls: 'wait', text: `今晚 ${op.at === 1110 ? '6:30' : '7:00'} 開彩` };
    if (min <= LIVE_TO) return { cls: 'live', text: '等待今晚成績' };
    return { cls: 'wait', text: '今日成績未更新' };
  }

  // ---------- drawing ----------
  const num = (n, tag = 'span', cls = '') => `<${tag} class="${cls}${is4(n) ? '' : ' blank'}">${is4(n) ? n : '----'}</${tag}>`;
  function card(op, r, st) {
    const head = `<header style="background:${op.bg};color:${op.ink}"><div><h3>${op.zh}</h3><p>${op.en}</p></div>
      <div class="when"><b>${r ? fmt(r.date) : ''}</b><p>${r && r.draw_no ? '第 ' + esc(r.draw_no) + ' 期' : ''}</p></div></header>`;
    if (!r) return `<article>${head}<p class="none">暫無成績</p></article>`;
    return `<article>${head}
      ${st ? `<p class="st ${st.cls}">${st.text}${st.cls !== 'done' && r.date !== my().date ? `<span>以下是${fmt(r.date)}的成績</span>` : ''}</p>` : ''}
      <dl class="top"><div><dt>首獎</dt>${num(r.first, 'dd', 'n1')}</div><div><dt>二獎</dt>${num(r.second, 'dd')}</div><div><dt>三獎</dt>${num(r.third, 'dd')}</div></dl>
      <h4>特別獎</h4><div class="grid">${ten(r.special).map(n => num(n)).join('')}</div>
      <h4>安慰獎</h4><div class="grid">${ten(r.consolation).map(n => num(n)).join('')}</div>
      <button class="share" data-share="${op.id}">分享成績</button>
    </article>`;
  }
  const CREDIT = `<p class="credit">成績來源：<a href="https://4dlivetoday.com" target="_blank" rel="noopener">4dlivetoday.com</a>，整理自各公司官網（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>）。僅供參考，以官方公佈為準。本站不售賣彩票。只限成年人，請理性購彩。</p>`;

  const CSS = `
:host{display:block;--card:#fff;--ink:#17181a;--mute:#5f646b;--line:#dfe2e6;--cell:#f3f4f6;--red:#c62828;--live:#b71c1c;--wait:#6a4b00;--waitbg:#fff3d1;--livebg:#fde7e6;--done:#0b5e2e;--donebg:#e3f4e9;
 color:var(--ink);font:15px/1.5 system-ui,-apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",Roboto,sans-serif;text-align:left;container-type:inline-size}
:host([hidden]){display:none}
@media (prefers-color-scheme:dark){:host([data-theme=auto]){--card:#1d1e21;--ink:#ededee;--mute:#a3a7ae;--line:#33353a;--cell:#292b2f;--red:#ef5350;--live:#ff9a94;--livebg:#43201f;--wait:#ffd675;--waitbg:#3b3012;--done:#8be0ab;--donebg:#17351f}}
*{box-sizing:border-box}h2,h3,h4,p,dl,dd{margin:0}
button,input{font:inherit;color:inherit}button{cursor:pointer}a{color:var(--red)}
:focus-visible{outline:2px solid var(--red);outline-offset:2px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 10px}
.bar h2{font-size:20px;line-height:1.3;font-weight:800;margin-right:auto}
.sub{color:var(--mute);font-size:13px;margin:0 0 12px;min-height:20px}
.sub b{color:var(--live)}
.dates{display:flex;gap:6px;align-items:center}
.dates button,.dates input{height:44px;border:1px solid var(--line);border-radius:8px;background:var(--card);padding:0 12px}
.dates button{min-width:44px;font-weight:700}.dates input{width:150px;padding:0 8px;color-scheme:light dark}
:host(:not([data-theme=auto])) .dates input{color-scheme:light}
.dates button:disabled{opacity:.35;cursor:default}
.dream{display:block;margin:0 0 14px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);text-decoration:none}.dream b{color:var(--red);margin-right:6px}
.cards{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
@container (min-width:540px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (min-width:900px){.cards{grid-template-columns:repeat(3,minmax(0,1fr))}}
article{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;gap:8px;padding:9px 12px}
header h3{font-size:18px;line-height:1.3;font-weight:800}header p{font-size:12.5px;line-height:1.4}
.when{text-align:right;font-size:14px;line-height:1.65;white-space:nowrap}
.st{font-size:13.5px;font-weight:700;padding:6px 12px;display:flex;flex-wrap:wrap;gap:0 8px}
.st span{font-weight:400}
.st.live{color:var(--live);background:var(--livebg)}.st.wait{color:var(--wait);background:var(--waitbg)}.st.done{color:var(--done);background:var(--donebg)}
.top{display:grid;grid-template-columns:repeat(3,1fr);padding:12px 8px 10px;text-align:center}
.top dt{font-size:13px;color:var(--mute)}
.top dd{font-size:27px;line-height:1.2;font-weight:800;font-variant-numeric:tabular-nums}
.top .n1{color:var(--red)}
h4{font-size:13px;font-weight:600;color:var(--mute);padding:2px 12px 5px}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;padding:0 12px 10px}
.grid span{background:var(--cell);border-radius:5px;text-align:center;padding:4px 0;font-size:15.5px;font-weight:600;font-variant-numeric:tabular-nums}
.blank{color:var(--mute);font-weight:400!important}
.share{margin:auto 12px 12px;height:44px;border-radius:8px;border:1px solid var(--line);background:none;font-weight:600}
.none,.msg{padding:28px 12px;text-align:center;color:var(--mute)}
.credit{font-size:12.5px;line-height:1.6;color:var(--mute);margin:14px 0 0}
.credit a{color:inherit}
.strip{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.strip .hd{display:flex;align-items:baseline;gap:4px 10px;flex-wrap:wrap;padding:9px 12px;border-bottom:1px solid var(--line)}
.strip h2{font-size:17px;font-weight:800}.strip .hd p{font-size:13px;color:var(--mute)}.strip .hd p b{color:var(--live)}
.rows{display:grid;grid-template-columns:minmax(0,1fr)}
.r{display:grid;grid-template-columns:74px repeat(3,1fr);align-items:center;padding:7px 12px;border-bottom:1px solid var(--line);text-align:center;font-variant-numeric:tabular-nums;font-weight:700;font-size:18px}
.r .nm{justify-self:start;font-size:13.5px;line-height:1;padding:6px 8px;border-radius:5px;white-space:nowrap}
.r .n1{color:var(--red)}.r small{grid-column:1/-1;text-align:left;font-size:12.5px;font-weight:400;color:var(--mute);padding-top:3px}
.r.more{display:none}
.dm{border-top:1px solid var(--line)}.go{display:block;padding:12px;text-align:center;font-weight:700;text-decoration:none}
@container (min-width:620px){.rows{grid-template-columns:repeat(2,minmax(0,1fr))}.r.more{display:grid}.go{grid-column:auto;align-self:center}}
@media (prefers-reduced-motion:no-preference){.pulse{animation:p 1.4s infinite alternate}@keyframes p{to{opacity:.45}}}`;

  function shareText(op, r) {
    return `${op.zh} ${op.en}\n${fmtY(r.date)}${r.draw_no ? ' 第 ' + r.draw_no + ' 期' : ''}\n首獎 ${r.first}\n二獎 ${r.second}\n三獎 ${r.third}\n特別獎 ${ten(r.special).filter(is4).join(' ')}\n安慰獎 ${ten(r.consolation).filter(is4).join(' ')}`;
  }
  async function share(op, r, btn) {
    const text = shareText(op, r);
    try {
      if (navigator.share) { await navigator.share({ text, url: PAGE }); return; }
      await navigator.clipboard.writeText(text + '\n' + PAGE);
      btn.textContent = '已複製';
    } catch (e) { if (e && e.name === 'AbortError') return; btn.textContent = '無法分享'; }
    setTimeout(() => { btn.textContent = '分享成績'; }, 2000);
  }
  function stampHtml() {
    const s = live.t ? `更新於 ${my().date === new Date(live.t + 8 * 3600e3).toISOString().slice(0, 10) ? '' : fmt(new Date(live.t + 8 * 3600e3).toISOString().slice(0, 10)) + ' '}${clock(live.t)}（馬來西亞時間）` : '';
    if (live.failed) return `暫時連不上成績來源${live.t ? '，顯示上次的成績。' + s : ''}`;
    if (liveNow() && waiting()) return `<b class="pulse">開彩中</b>，每分鐘自動更新。${s}`;
    return s;
  }

  // ---------- full view ----------
  function full(root, el) {
    root.innerHTML = `<style>${CSS}</style><div class="bar"><h2></h2><div class="dates"><button data-go="-1" aria-label="上一期">‹</button><input type="date" min="1992-01-01" aria-label="選擇日期"><button data-go="1" aria-label="下一期">›</button><button data-go="0">最新</button></div></div><p class="sub" aria-live="polite"></p><a class="dream" href="${DREAM}" target="_top"><b>昨晚夢見什麼？</b>輸入「狗」「蛇」，查千字圖 4D 號碼 ›</a><div class="cards"></div>${CREDIT}`;
    const $ = s => root.querySelector(s);
    const input = $('input');
    let day = null, rows = [], turn = 0; // day = null means "latest"
    const newest = () => live.rows.reduce((a, r) => r.date > a ? r.date : a, '') || my().date;
    function draw() {
      input.max = my().date;
      $('[data-go="1"]').disabled = !day; $('[data-go="0"]').disabled = !day;
      if (day) return;
      input.value = newest(); rows = live.rows;
      $('h2').textContent = '最新 4D 成績';
      $('.sub').innerHTML = stampHtml();
      $('.cards').innerHTML = live.rows.length
        ? OPS.map(o => { const r = live.rows.find(x => x.operator === o.id); return card(o, r, state(o, r)); }).join('')
        : `<p class="msg">${live.failed ? '無法載入成績，請稍後再試。' : '載入中…'}</p>`;
    }
    async function open(date, step) {
      const me = ++turn;
      if (date > my().date) return latest();
      day = date; input.value = date; draw();
      $('h2').textContent = fmtY(date); $('.sub').textContent = '載入中…';
      try {
        let list = mine((await call('/results/' + date)).results);
        // The arrows skip days without a draw.
        for (let i = 0; !list.length && step && i < 6 && me === turn; i++) {
          do { date = addDays(date, step); } while (!DRAW_WEEKDAYS.includes(utc(date).getUTCDay()));
          if (date > my().date) return latest();
          list = mine((await call('/results/' + date)).results);
        }
        if (me !== turn) return;
        day = date; rows = list; input.value = date;
        $('h2').textContent = fmtY(date); $('.sub').textContent = list.length ? '' : '這一天沒有開彩。';
        $('.cards').innerHTML = list.map(r => card(BY[r.operator], r, null)).join('');
      } catch { if (me === turn) { $('.sub').textContent = '無法載入這一天的成績，請再試一次。'; $('.cards').innerHTML = ''; } }
    }
    function latest() { turn++; day = null; draw(); }
    root.addEventListener('click', e => {
      const go = e.target.closest('[data-go]');
      if (go) {
        const n = +go.dataset.go;
        if (!n) return latest();
        let d = day || newest();
        do { d = addDays(d, n); } while (!DRAW_WEEKDAYS.includes(utc(d).getUTCDay()));
        return open(d, n);
      }
      const s = e.target.closest('[data-share]');
      if (s) { const r = rows.find(x => x.operator === s.dataset.share); if (r) share(BY[r.operator], r, s); }
    });
    input.addEventListener('change', () => { if (/^\d{4}-\d\d-\d\d$/.test(input.value)) open(input.value, 0); else latest(); });
    return { draw, latest };
  }

  // ---------- strip view ----------
  function strip(root, el) {
    const link = el.dataset.link || PAGE;
    function draw() {
      if (!live.rows.length) { el.hidden = live.failed; root.innerHTML = `<style>${CSS}</style><div class="strip"><p class="msg">4D 成績載入中…</p></div>`; return; }
      el.hidden = false;
      const top = live.rows.reduce((a, r) => r.date > a ? r.date : a, '');
      const on = liveNow() && waiting();
      root.innerHTML = `<style>${CSS}</style><section class="strip" aria-label="4D 成績"><div class="hd"><h2>4D 成績</h2><p>${on ? '<b class="pulse">開彩中</b> ' : ''}${fmt(top)}</p></div><div class="rows">${OPS.map((o, i) => {
        const r = live.rows.find(x => x.operator === o.id); if (!r) return '';
        return `<div class="r${i > 2 ? ' more' : ''}"><span class="nm" style="background:${o.bg};color:${o.ink}">${o.zh}</span>${num(r.first, 'span', 'n1')}${num(r.second)}${num(r.third)}${r.date !== top ? `<small>${fmt(r.date)}的成績</small>` : ''}</div>`;
      }).join('')}<a class="go" href="${esc(link)}">看完整成績和過往成績 ›</a></div><a class="go dm" href="${DREAM}">夢見什麼？查千字圖 4D 號碼 ›</a></section>`;
    }
    return { draw };
  }

  // ---------- the blog's articles ----------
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

  // ---------- start ----------
  function mount(el) {
    if (el.bc4d) return el.bc4d;
    const isStrip = el.dataset.view === 'strip';
    // The strip would only repeat what the 4D page already shows.
    if (isStrip && /\/p\/4d(_\d+)?\.html$/.test(location.pathname)) { el.hidden = true; return null; }
    const root = el.attachShadow({ mode: 'open' });
    const v = el.bc4d = (isStrip ? strip : full)(root, el);
    views.add(v); v.draw();
    if (Date.now() - live.t > 45e3 || !live.rows.length || !live.today) load(); else plan();
    return v;
  }
  const onBlog = /(^|\.)blogspot\./.test(location.hostname);
  if (onBlog) { // hidden at once, then removed when the page has loaded
    const css = document.createElement('style'); css.textContent = SHOP + '{display:none!important}'; document.head.append(css);
  }
  const scan = () => {
    if (onBlog) dropShopLinks(document.body);
    document.querySelectorAll('.bc4d:not([data-lazy])').forEach(mount);
  };
  window.BC4D = { mount, scan, refresh: load };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
})();
