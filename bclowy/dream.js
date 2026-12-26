/* Search and winning history for the blog's dream-number page (dream-page.html is the page itself). */
(function () {
  'use strict';
  const root = document.getElementById('bcd'); if (!root || root.dataset.on) return; root.dataset.on = 1;
  const API = 'https://4dlivetoday.com/api/v1/numbers/';
  // The blog theme indents lists; keep these flush with the card.
  const css = document.createElement('style'); css.textContent = '#bcd ul{padding:0;margin:8px 0 0}#bcd li{padding:5px 0;margin:0;text-indent:0}'; root.prepend(css);
  const OPS = { magnum: '万能', damacai: '大马彩', toto: '多多', sg: '新加坡', sabah88: '沙巴 88', stc: '山打根', cashsweep: '大万' };
  const TIER = { '1st': '头奖', '2nd': '二奖', '3rd': '三奖', special: '特别奖', consolation: '安慰奖' };
  const q = root.querySelector('#bcd-q'), msg = root.querySelector('#bcd-m'), tail = root.querySelector('#bcd-t'), pop = root.querySelector('.pop');
  const HINT = msg.textContent;
  const items = [...root.querySelectorAll('section')].map((el, i) => ({ el, i, k: el.dataset.k, v: el.dataset.v, d: el.dataset.d.split(' '), home: el.parentNode }));
  const best = document.createElement('div'); best.className = 'g'; best.hidden = true; pop.after(best);

  // 0 = no match; higher = better. English and Malay match from the start of a word, so "cat" does not find "catching".
  function score(it, t) {
    if (/^\d+$/.test(t)) return it.d.includes(t) ? 9 : t.length < 3 ? 0 : it.d.some(n => n.endsWith(t) || n.startsWith(t)) ? 4 : 0;
    const names = it.k.split(/[\s/]+/);
    if (names[0] === t) return 10;
    if (names.includes(t)) return 9;
    if (/^[a-z-]+$/.test(t)) return names.some(n => n.startsWith(t)) ? 6 : t.length > 4 && names.some(n => n.length > 2 && t.startsWith(n)) ? 5 : 0;
    if (it.v.split(' ').includes(t)) return 8;
    if (it.v.includes(t)) return 6;
    if (it.k.includes(t)) return 5;
    return names.some(n => /[^\x00-\x7f]/.test(n) && t.includes(n)) ? 3 : 0;
  }
  function run() {
    const t = q.value.trim().toLowerCase().replace(/^(我)?(昨晚)?(做梦)?(梦见|梦到|夢見|夢到|发梦|發夢)/, '').replace(/^(i )?(dream(ed|t)?|mimpi)( (of|about))? (a |an |the )?/, '').trim();
    items.forEach(it => { if (it.el.parentNode === best) it.home.append(it.el); });
    items.forEach(it => it.home.append(it.el)); // restore the original order
    const on = !!t;
    root.querySelectorAll('.c').forEach(c => { c.hidden = on; });
    tail.hidden = on; best.hidden = !on;
    if (!on) { msg.textContent = HINT; return; }
    let hit = items.map(it => [score(it, t), it]).filter(x => x[0]);
    if (!hit.length && / /.test(t)) { const w = t.split(/\s+/); hit = items.map(it => [Math.max(...w.map(x => x.length > 1 ? score(it, x) : 0)), it]).filter(x => x[0] > 5); }
    hit.sort((a, b) => b[0] - a[0] || a[1].i - b[1].i);
    hit.slice(0, 20).forEach(x => best.append(x[1].el));
    msg.textContent = hit.length ? `找到 ${hit.length} 个。点 4D 号码，看它开过几次。` : `没有“${q.value.trim()}”。换一个更简单的词试试，例如“狗”。`;
  }
  let wait; q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(run, 120); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); q.blur(); } });

  async function history(b) {
    const card = b.closest('section'), n = b.dataset.n;
    let box = card.querySelector('.h');
    if (box && box.dataset.n === n) { box.remove(); return; }
    if (!box) { box = document.createElement('p'); box.className = 'h'; box.setAttribute('aria-live', 'polite'); card.append(box); }
    box.dataset.n = n; box.textContent = `正在查 ${n}…`;
    try {
      const res = await fetch(API + n); if (!res.ok) throw 0;
      const list = (await res.json()).data.results.filter(r => OPS[r.operator]).sort((a, c) => c.date.localeCompare(a.date));
      if (box.dataset.n !== n) return;
      if (!list.length) { box.textContent = `${n} 还没有开过。`; return; }
      const first = list.filter(r => r.tier === '1st').length, l = list[0];
      box.textContent = `${n} 开过 ${list.length} 次，其中头奖 ${first} 次。最近一次：${l.date}，${OPS[l.operator]}${TIER[l.tier] || ''}。`;
    } catch { if (box.dataset.n === n) box.textContent = '暂时查不到开彩记录，请稍后再试。'; }
  }
  root.querySelectorAll('b[data-n]').forEach(b => { b.setAttribute('role', 'button'); b.tabIndex = 0; b.title = '看开彩记录'; });
  root.addEventListener('click', e => {
    const p = e.target.closest('[data-q]'); if (p) { q.value = p.dataset.q; run(); return; }
    const b = e.target.closest('b[data-n]'); if (b) history(b);
  });
  root.addEventListener('keydown', e => { const b = e.target.closest('b[data-n]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); history(b); } });
})();
