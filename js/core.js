'use strict';
/* NaNa studio — спільні помічники: база, час (Київ), вікна, підказки */
const SB_URL = 'https://arkwtpihdaqnwhdcjpqf.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3d0cGloZGFxbndoZGNqcHFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM3NDQwMzAsImV4cCI6MjEwOTMyMDAzMH0.5Zr3uZYUb00QxkbiQzexuEAfrab4tML8yAkcrpzNguY';
const sb = supabase.createClient(SB_URL, SB_KEY);
const TZ = 'Europe/Kyiv';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const money = (n) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(Math.round(+n || 0)) + ' ₴';
const num = (n) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 }).format(+n || 0);
const plural = (n, a, b, c) => { n = Math.abs(n) % 100; const d = n % 10; return n > 10 && n < 20 ? c : d === 1 ? a : d >= 2 && d <= 4 ? b : c; };
const durTxt = (m) => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h ? h + ' год' + (r ? ' ' + r + ' хв' : '') : r + ' хв'; };
const ls = { get(k, d) { try { const v = localStorage.getItem('nana.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('nana.' + k, JSON.stringify(v)); } catch (e) {} } };

/* ---------- тема: світла / темна / як у системі (зберігається на цьому пристрої) ---------- */
const THEMES = { auto: ['🖥', 'Як у системі'], light: ['☀️', 'Світла'], dark: ['🌙', 'Темна'] };
const themeNow = () => { const t = ls.get('theme', 'auto'); return THEMES[t] ? t : 'auto'; };
const _darkMq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
function applyTheme(t = themeNow()) {
  const r = document.documentElement; if (t === 'auto') delete r.dataset.theme; else r.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && !!_darkMq?.matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => (m.content = dark ? '#1F1F1D' : '#4E4E4C'));
}
function setTheme(t) { ls.set('theme', t); applyTheme(t); }
_darkMq?.addEventListener?.('change', () => applyTheme());
applyTheme();
function themeSheet(onChange) {
  const s = sheet({ title: 'Тема оформлення', body: `<p class="mut sm" style="margin:0 0 12px">Запамʼятовується на цьому пристрої.</p><div class="chips">${Object.entries(THEMES).map(([k, [ic, n]]) =>
    `<button class="chip ${themeNow() === k ? 'on' : ''}" data-th="${k}" title="Тема: ${n}">${ic} ${n}</button>`).join('')}</div>` });
  $$('[data-th]', s.el).forEach((b) => (b.onclick = () => { setTheme(b.dataset.th); onChange && onChange(b.dataset.th); $$('[data-th]', s.el).forEach((x) => x.classList.toggle('on', x === b)); }));
}

/* ---------- час салону: Europe/Kyiv ---------- */
const _kfmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function kParts(d) {
  const o = {}; _kfmt.formatToParts(d instanceof Date ? d : new Date(d)).forEach((x) => (o[x.type] = x.value));
  return { day: `${o.year}-${o.month}-${o.day}`, min: +o.hour * 60 + +o.minute, hm: `${o.hour}:${o.minute}` };
}
function kOffset(ms) { const t = Math.floor(ms / 60000) * 60000; const p = kParts(new Date(t)); const [y, m, d] = p.day.split('-').map(Number); return (Date.UTC(y, m - 1, d, 0, p.min) - t) / 60000; }
function kDate(day, min) {   // день (YYYY-MM-DD) + хвилини від 00:00 за Києвом → Date
  const [y, m, d] = day.split('-').map(Number); const g = Date.UTC(y, m - 1, d, 0, min);
  let off = kOffset(g); let t = g - off * 60000; const off2 = kOffset(t); if (off2 !== off) t = g - off2 * 60000; return new Date(t);
}
let clockSkew = 0;     // різниця з часом сервера
const nowMs = () => Date.now() + clockSkew;
const today = () => kParts(new Date(nowMs())).day;
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const isoDow = (day) => { const [y, m, d] = day.split('-').map(Number); return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1; };
const toMin = (s) => { if (!s) return 0; const [h, m] = String(s).split(':'); return +h * 60 + +m; };
const toHM = (m) => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const fmtDay = (day, o = { weekday: 'short', day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', ...o }).format(new Date(day + 'T12:00:00Z'));
const fmtT = (iso) => kParts(iso).hm;
const dayOf = (iso) => kParts(iso).day;
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const WD = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const WDL = ['', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', 'Пʼятниця', 'Субота', 'Неділя'];
const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
function relDay(day) {
  const t = today(); const n = daysBetween(t, day);
  if (n === 0) return 'Сьогодні'; if (n === 1) return 'Завтра'; if (n === -1) return 'Вчора';
  return fmtDay(day, { weekday: 'short', day: 'numeric', month: 'short' });
}
function ageOf(bd) { if (!bd) return null; const t = today(); let a = +t.slice(0, 4) - +bd.slice(0, 4); if (t.slice(5) < bd.slice(5)) a--; return a; }
function sinceTxt(d) {
  if (!d) return ''; const t = today(); let m = (+t.slice(0, 4) - +d.slice(0, 4)) * 12 + (+t.slice(5, 7) - +d.slice(5, 7)); if (+t.slice(8) < +d.slice(8)) m--;
  if (m < 1) return 'менше місяця'; const y = Math.floor(m / 12), r = m % 12;
  return (y ? y + ' ' + plural(y, 'рік', 'роки', 'років') : '') + (y && r ? ' ' : '') + (r ? r + ' міс.' : '');
}

/* ---------- телефон і контакти ---------- */
function normPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (/^0\d{9}$/.test(d)) return '+38' + d; if (/^380\d{9}$/.test(d)) return '+' + d;
  if (/^3800\d{9}$/.test(d)) return '+380' + d.slice(4); if (/^80\d{9}$/.test(d)) return '+3' + d; if (/^380/.test(d)) return null; if (d.length >= 10 && d.length <= 15) return '+' + d; return null;
}
// поля телефону (усі type="tel"):
// • при натисканні вже стоїть +380 — далі лише решта цифр; якщо нічого не дописали — поле знову порожнє
// • під час набору пробіли ставляться самі: +380 97 111 22 33
// • червона рамка: забагато цифр — одразу, замало — коли виходиш з поля (і зникає, щойно номер правильний)
const isTel = (el) => !!el?.matches?.('input[type="tel"]');
function phoneTyping(v) {
  const d = v.replace(/\D/g, '');
  if (!/^\+?\s*380/.test(v.trim()) || !/^380/.test(d)) return v;   // інші формати (закордонні, 0XX…) не чіпаємо
  const r = d.slice(3), g = [r.slice(0, 2), r.slice(2, 5), r.slice(5, 7), r.slice(7, 9), r.slice(9)].filter(Boolean);
  return '+380' + (g.length ? ' ' + g.join(' ') : '');
}
function phoneCheck(el, leaving) {
  const d = el.value.replace(/\D/g, ''), ua = /^380/.test(d), empty = !d || d === '380';
  let bad = '';
  if (ua && d.length > 12) bad = 'Забагато цифр: після +380 має бути 9';
  else if (!empty && (leaving || el.dataset.pbad)) bad = ua ? (d.length < 12 ? 'Замало цифр: після +380 має бути 9' : '') : (normPhone(el.value) ? '' : 'Перевірте номер');
  if (bad) { el.classList.add('err'); el.dataset.pbad = '1'; el.title = bad; }
  else if (el.dataset.pbad || (!empty && normPhone(el.value))) { el.classList.remove('err'); delete el.dataset.pbad; el.removeAttribute('title'); }
}
function caretAfterDigits(el, n) { let i = 0, k = 0; const v = el.value; while (i < v.length && k < n) { if (/\d/.test(v[i])) k++; i++; } try { el.setSelectionRange(i, i); } catch (x) { /* деякі браузери */ } }
document.addEventListener('focusin', (e) => { const el = e.target;
  if (!isTel(el) || el.disabled || el.readOnly) return;
  el.value = el.value ? phoneTyping(el.value) : '+380'; el.dataset.pd = el.value.replace(/\D/g, '');
  requestAnimationFrame(() => { try { el.setSelectionRange(el.value.length, el.value.length); } catch (x) { /* деякі браузери */ } }); });
document.addEventListener('input', (e) => { const el = e.target; if (!isTel(el)) return;
  let v = el.value; const pos = el.selectionStart ?? v.length; let before = v.slice(0, pos).replace(/\D/g, '').length;
  const d = v.replace(/\D/g, ''), prev = el.dataset.pd ?? d;
  if ((e.inputType || '').startsWith('delete') && d === prev && d.length) {   // стерли лише пробіл — стираємо й сусідню цифру
    const k = e.inputType === 'deleteContentForward' ? before : before - 1;
    if (k >= 0) { let i = -1, n = -1; while (n < k && ++i < v.length) if (/\d/.test(v[i])) n++; if (n === k) { v = v.slice(0, i) + v.slice(i + 1); if (k < before) before--; } }
  }
  const f = phoneTyping(v);
  if (f !== el.value) { el.value = f; caretAfterDigits(el, before); }
  el.dataset.pd = el.value.replace(/\D/g, '');
  phoneCheck(el, false); });
document.addEventListener('focusout', (e) => { const el = e.target; if (!isTel(el)) return;
  if (/^\+?380$/.test(el.value.replace(/\s/g, ''))) el.value = '';
  phoneCheck(el, true); });
document.addEventListener('paste', (e) => { const el = e.target;
  if (!isTel(el) || el.value.replace(/\s/g, '') !== '+380') return;
  const n = normPhone(e.clipboardData?.getData('text') || ''); if (!n) return;
  e.preventDefault(); el.value = phoneTyping(n); el.dispatchEvent(new Event('input', { bubbles: true })); });
// чи є вже інший клієнт з таким номером: показує попередження з кнопкою (обрати / відкрити картку)
function phoneDupWatch(input, box, { exceptId = null, label, onPick }) {
  let tmr, seq = 0;
  input.addEventListener('input', () => {
    clearTimeout(tmr); box.innerHTML = ''; const n = normPhone(input.value); if (!n) return; const my = ++seq;
    tmr = setTimeout(async () => {
      let rq = sb.from('clients').select('id,name,phone,contact,instagram').eq('phone', n).limit(1); if (exceptId) rq = rq.neq('id', exceptId);
      const { data } = await rq; if (my !== seq || !data?.length) return; const x = data[0];
      box.innerHTML = `<div class="dup">⚠️ Цей номер уже є в базі: <b>${esc(x.name)}</b><button type="button" class="btn sm" title="${esc(label)}: ${esc(x.name)}">${esc(label)}</button></div>`;
      $('button', box).onclick = () => onPick(x);
    }, 250);
  });
}
// випадаючий список під полем замість системного (select лишається «джерелом правди»: value, onchange)
function niceSelect(sel) {
  if (!sel || sel._nice) return sel?._nice;
  const wrap = document.createElement('div'); wrap.className = 'nsel';
  sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel); sel.classList.add('nsel-native'); sel.tabIndex = -1;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'inp nsel-btn'; if (sel.id) btn.dataset.for = sel.id;
  const list = document.createElement('div'); list.className = 'nsel-list hide'; list.setAttribute('role', 'listbox');
  wrap.append(btn, list);
  const parts = (t) => { const i = t.indexOf(' — '); return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t, '']; };
  const sync = () => { const o = sel.selectedOptions[0]; const [a, b] = parts(o ? o.textContent : '');
    btn.innerHTML = `<span class="nm ${!o || !o.value ? 'ph' : ''}">${esc(a)}</span>${b ? `<span class="sub">${esc(b)}</span>` : ''}<i class="ar">▾</i>`;
    btn.disabled = sel.disabled || !sel.options.length; };
  const close = () => { list.classList.add('hide'); wrap.classList.remove('open'); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const pick = (v) => { sel.value = v; close(); sel.dispatchEvent(new Event('change', { bubbles: true })); btn.focus(); };
  const draw = (q = '') => {
    const ql = q.trim().toLowerCase(), opts = [...sel.options].filter((o) => o.value && (!ql || o.textContent.toLowerCase().includes(ql)));
    const groups = []; opts.forEach((o) => { const g = o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : ''; let G = groups.find((x) => x.g === g); if (!G) groups.push((G = { g, o: [] })); G.o.push(o); });
    const many = [...sel.options].filter((o) => o.value).length > 8;
    list.innerHTML = (many ? `<input class="inp nsel-q" placeholder="Пошук…" value="${esc(q)}">` : '') + (groups.map((G) => (G.g && groups.length > 1 ? `<div class="nsel-g">${esc(G.g)}</div>` : '') + G.o.map((o) => { const [a, b] = parts(o.textContent);
      return `<div class="nsel-o ${o.selected ? 'on' : ''}" role="option" data-v="${esc(o.value)}" title="${esc(o.textContent)}"><span class="nm">${esc(a)}</span>${b ? `<span class="sub">${esc(b)}</span>` : ''}</div>`; }).join('')).join('')
      || `<div class="nsel-e">${esc([...sel.options].find((o) => !o.value)?.textContent || 'Немає варіантів')}</div>`);
    $$('[data-v]', list).forEach((d) => (d.onclick = () => pick(d.dataset.v)));
    const qi = $('.nsel-q', list); if (qi) { qi.oninput = () => { draw(qi.value); const n = $('.nsel-q', list); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }; }
  };
  btn.onclick = () => { if (!list.classList.contains('hide')) return close();
    draw(); list.classList.remove('hide'); wrap.classList.add('open'); document.addEventListener('mousedown', outside, true);
    const on = $('.nsel-o.on', list); if (on) on.scrollIntoView({ block: 'nearest' }); $('.nsel-q', list)?.focus(); };
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !list.classList.contains('hide')) { e.stopPropagation(); close(); btn.focus(); } }, true);
  // програмна зміна value / списку → оновити кнопку
  for (const k of ['value', 'selectedIndex']) { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, k);
    Object.defineProperty(sel, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); sync(); } }); }
  new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  sel.addEventListener('change', sync); sync();
  return (sel._nice = { sync, close });
}
// Instagram: з посилання (instagram.com/nick/?igsh=…), «@nick» або «nick» → nick; '' — якщо не схоже на нікнейм
function igNick(v) {
  let s = String(v || '').trim(); const m = s.match(/instagram\.com\/(?:_u\/)?([A-Za-z0-9._]+)/i); if (m) s = m[1];
  s = s.replace(/^@/, '').replace(/[/?#].*$/, ''); return /^[A-Za-z0-9._]{1,30}$/.test(s) && !/^(p|reel|reels|stories|explore)$/i.test(s) ? s : '';
}
// імʼя й прізвище клієнта зберігаються разом у clients.name: «Софія Сова» → ['Софія', 'Сова']
const splitName = (v) => { const p = String(v || '').trim().split(/\s+/).filter(Boolean); return [p[0] || '', p.slice(1).join(' ')]; };
const joinName = (f, l) => [String(f || '').trim(), String(l || '').trim()].filter(Boolean).join(' ');
const igUrl = (v) => { const n = igNick(v); return n ? 'https://instagram.com/' + n : ''; };
const igDm = (v) => { const n = igNick(v); return n ? 'https://ig.me/m/' + n : ''; };   // одразу відкрити директ
// маленьке посилання-іконка на профіль (у списках, картках)
const igLink = (v, txt = false) => { const u = igUrl(v); return u ? `<a class="ig-l" href="${esc(u)}" target="_blank" rel="noopener" title="Відкрити Instagram @${esc(igNick(v))}" onclick="event.stopPropagation()">${IC.ig}${txt ? `<span>@${esc(igNick(v))}</span>` : ''}</a>` : ''; };
function fmtPhone(p) { const m = String(p || '').match(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/); return m ? `+380 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : p || ''; }
const IC = {
  tg: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.4-1.8.9l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.2L6 13.5l-4.9-1.5c-1.1-.3-1.1-1.1.2-1.6l19.2-7.4c.9-.3 1.7.2 1.4 1.3z"/></svg>',
  vb: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.4 2C9 2 4.6 2.4 3.1 5.3 2 7.5 2.1 10.8 2.2 12.6c.1 2 .6 5.3 3.2 6.6v2.5c0 .8.9 1.2 1.5.6l2.2-2.3c1 .1 2 .1 2.9 0 2.6-.2 6.7-.8 8.2-3.6 1.1-2.2 1-5.4.9-7.2-.1-2-.6-5.3-3.2-6.6C16.8 2.3 13.8 2 11.4 2zm.2 1.6c2.2 0 4.8.3 6.2 1.1 1.9 1 2.3 3.6 2.4 5.3.1 1.6.2 4.5-.7 6.3-1.1 2.1-4.6 2.6-6.8 2.8-.9.1-2 .1-3-.1l-2.6 2.6v-3c-2.1-.9-2.6-3.6-2.7-5.4-.1-1.6-.2-4.5.7-6.3 1.1-2.2 4.3-3.3 6.5-3.3zM8.3 6.2c-.3 0-.6.1-.9.4-.5.5-1.1 1.2-.8 2.2.6 2 2.4 4.6 4.9 6.3 1.1.7 2.2 1.3 3.1 1.4.8 0 1.5-.6 1.8-1.2.2-.4 0-.8-.3-1l-1.6-1.1c-.4-.3-.9-.2-1.2.2l-.4.5c-.2.2-.5.3-.8.1-1-.6-2.1-1.7-2.7-2.7-.2-.3-.1-.6.1-.8l.5-.4c.4-.3.5-.8.2-1.2L9.1 6.6c-.2-.3-.5-.4-.8-.4zm4.1.1c-.3 0-.3.5 0 .5 2.2.1 3.9 1.8 4 4 0 .3.5.3.5 0-.1-2.5-2-4.4-4.5-4.5zm.2 1.3c-.3 0-.3.5 0 .5 1.3.1 2.3 1.1 2.4 2.4 0 .3.5.3.5 0-.1-1.6-1.4-2.8-2.9-2.9zm.2 1.3c-.3 0-.3.5 0 .5.6 0 1 .5 1.1 1.1 0 .3.5.3.5 0 0-.9-.8-1.6-1.6-1.6z"/></svg>',
  call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
  ig: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s7-6.3 7-12a7 7 0 0 0-14 0c0 5.7 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4.5" width="18" height="17" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.7.7 2.8 2.4 3 5.2"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 21h18"/><rect x="5" y="11" width="3.5" height="7" rx="1"/><rect x="10.3" y="6" width="3.5" height="12" rx="1"/><rect x="15.6" y="13" width="3.5" height="5" rx="1"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/><path d="M6 6V5a2 2 0 0 1 2-2h9"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>',
  cash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/></svg>',
  task: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12.2 2.8 2.8L16.2 9.4"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  fwd: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  filter: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  out: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
};
const CONTACTS = { telegram: ['Telegram', IC.tg], viber: ['Viber', IC.vb], call: ['Дзвінок', IC.call], instagram: ['Instagram', IC.ig] };
function contactLinks(c) {   // кнопки «зателефонувати / написати»
  const p = String(c.phone || '').replace(/[^\d+]/g, '');
  const pref = c.contact === 'instagram' && !c.instagram ? 'call' : c.contact || 'call';   // клієнту так зручніше — кнопка виділена
  const cls = (k) => (k === pref ? 'btn sm pri' : 'btn sm'), tip = (k, t) => esc(t + (k === pref ? ' — клієнту так зручніше' : ''));
  let h = `<a class="${cls('call')}" href="tel:${esc(p)}" title="${tip('call', 'Зателефонувати клієнту')}">${IC.call}<span>Дзвінок</span></a>`;
  h += `<a class="${cls('viber')}" href="viber://chat?number=${encodeURIComponent(p)}" title="${tip('viber', 'Відкрити чат у Viber')}">${IC.vb}<span>Viber</span></a>`;
  h += `<a class="${cls('telegram')}" href="https://t.me/${esc(p)}" target="_blank" rel="noopener" title="${tip('telegram', 'Відкрити чат у Telegram за номером')}">${IC.tg}<span>Telegram</span></a>`;
  if (c.instagram) h += `<a class="${cls('instagram')}" href="${esc(igUrl(c.instagram))}" target="_blank" rel="noopener" title="${tip('instagram', 'Профіль в Instagram')}">${IC.ig}<span>Instagram</span></a>`;
  return `<div class="contact-btns">${h}</div>`;
}
function avatar(p, cls = '') {
  const ini = (x) => (String(x || '').match(/\p{L}/u) || [''])[0];
  const n = (ini(p.first_name || p.name) || '?') + ini(p.last_name);
  return p.photo_url ? `<img class="ava ${cls}" src="${esc(p.photo_url)}" alt="" loading="lazy">` : `<span class="ava ${cls}">${esc(n.toUpperCase())}</span>`;
}
const fullName = (s) => [s.first_name, s.last_name].filter(Boolean).join(' ');
const STATUS = { booked: 'Записано', done: 'Завершено', cancel: 'Скасовано', noshow: 'Не прийшов(ла)' };
const ROLE = { owner: 'Власниця', admin: 'Адміністратор', master: 'Майстер' };

/* ---------- сповіщення внизу ---------- */
function toast(msg, kind = 'ok', ms = 3200) {
  let w = $('#toasts'); if (!w) { w = document.createElement('div'); w.id = 'toasts'; document.body.appendChild(w); }
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.innerHTML = `<span>${esc(msg)}</span>`; w.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, ms);
}
const errMsg = (e) => { const m = (e && (e.message || e.error_description || e.error)) || String(e || 'Помилка');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Немає звʼязку з сервером. Перевірте інтернет і спробуйте ще раз.';
  if (/JWT|expired/i.test(m)) return 'Сесія завершилась — увійдіть ще раз.';
  if (/permission denied|row-level security/i.test(m)) return 'Недостатньо прав для цієї дії.';
  return m.replace(/^CHECK:/, ''); };

/* ---------- вікна ---------- */
const sheets = [];
function sheet({ title = '', body = '', foot = '', wide = false, onClose = null }) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>
    <div class="sh-h"><h2>${title}</h2><button class="btn ghost ico sm" data-x title="Закрити вікно (Esc)">${IC.x}</button></div>
    <div class="sh-b">${body}</div>${foot ? `<div class="sh-f">${foot}</div>` : ''}</div>`;
  document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  const api = { el: ov.firstElementChild, ov, guard: null, close() {
    if (!ov.isConnected) return; ov.remove(); sheets.splice(sheets.indexOf(api), 1);
    if (!sheets.length) document.body.style.overflow = ''; hideTip(); onClose && onClose(); },
    async tryClose() { if (api._asking) return; if (api.guard) { api._asking = true; const ok = await api.guard().finally(() => (api._asking = false)); if (!ok) return; } api.close(); } };
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) api._down = true; });
  ov.addEventListener('click', (e) => { if (e.target === ov && api._down) api.tryClose(); api._down = false; });
  $('[data-x]', ov).onclick = () => api.tryClose();
  sheets.push(api);
  setTimeout(() => { const f = $('.sh-b [autofocus]', ov); if (f && matchMedia('(min-width:760px)').matches) f.focus(); }, 60);
  return api;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheets.length) sheets[sheets.length - 1].tryClose(); });
// хрестик «очистити» в усіх полях пошуку (.search): з'являється, коли щось введено; один натиск — стерти все
function srchSync(box) {
  const i = box.querySelector('input'); if (!i) return;
  let x = box.querySelector('.sx');
  if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'sx'; x.title = 'Стерти пошук'; x.setAttribute('aria-label', 'Стерти пошук'); x.textContent = '✕'; box.appendChild(x); box.dataset.sx = '1'; }
  x.hidden = !i.value;
}
document.addEventListener('input', (e) => { const b = e.target.closest && e.target.closest('.search'); if (b) srchSync(b); }, true);
document.addEventListener('click', (e) => { const x = e.target.closest && e.target.closest('.search .sx'); if (!x) return;
  const i = x.parentElement.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); x.hidden = true; });
new MutationObserver(() => document.querySelectorAll('.search:not([data-sx])').forEach(srchSync)).observe(document.documentElement, { childList: true, subtree: true });
// перегляд фото на весь екран: гортання (стрілки, свайп, клавіші ← →), натиск — збільшити вдвічі, ✕ / Esc / тап повз — закрити
// повернуте фото окремою картинкою (сам файл не змінюється): так на повному екрані працюють і розмір, і збільшення
async function rotImg(url, deg) {
  const b = await fetch(url).then((r) => (r.ok ? r : Promise.reject(new Error('HTTP ' + r.status)))).catch(() => fetch(url, { cache: 'reload' })).then((r) => r.blob()), u = URL.createObjectURL(b);
  try {
    const im = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = u; });
    const side = deg % 180 !== 0, c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = side ? im.height : im.width; c.height = side ? im.width : im.height;
    g.translate(c.width / 2, c.height / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(im, -im.width / 2, -im.height / 2);
    return URL.createObjectURL(await new Promise((ok, bad) => c.toBlob((x) => (x ? ok(x) : bad(new Error('blob'))), 'image/jpeg', 0.92)));
  } finally { URL.revokeObjectURL(u); }
}
// зберегти фото собі. На iPhone покласти файл у галерею може лише системне віконце («Зберегти зображення»); на інших — звичайне завантаження
async function saveFile(f) {
  let sys = false; try { sys = isIOS() && !!navigator.canShare && navigator.canShare({ files: [f] }); } catch (e) { /* */ }
  if (sys) {
    try { await navigator.share({ files: [f] }); }   // лише файл: з підписом iPhone зберіг би ще й текст
    catch (e) { if (e?.name === 'NotAllowedError') toast('Фото готове. Натисніть «Завантажити» ще раз', '', 5000); else if (!/AbortError|InvalidStateError/.test(e?.name)) throw e; }
    return;
  }
  const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 6e4); toast('Фото завантажено');
}
// save: (i) → назва файлу — є кнопка «Завантажити» (зберігає так, як показано, з поворотом); action: { label, title, danger, fn(i) }; rotate: { deg(i) — 0/90/180/270, set(i, deg) — є кнопка «Повернути» }
function lightbox(urls, start = 0, { captions = null, action = null, rotate = null, save = null } = {}) {
  urls = (urls || []).filter(Boolean); if (!urls.length) return;
  let i = Math.max(0, Math.min(start, urls.length - 1));
  const many = urls.length > 1;
  const el = document.createElement('div'); el.className = 'lbx'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Перегляд фото');
  el.innerHTML = `<div class="lbx-sc"><img alt=""></div>
    <button class="lbx-x" title="Закрити (Esc)" aria-label="Закрити">✕</button>
    ${many ? `<button class="lbx-p" title="Попереднє фото (←)" aria-label="Попереднє">‹</button><button class="lbx-n" title="Наступне фото (→)" aria-label="Наступне">›</button>` : ''}
    <div class="lbx-f">${captions ? '<div class="lbx-t"></div>' : ''}<div class="lbx-b">${save ? '<button class="btn pri lbx-s" title="Зберегти це фото собі. На iPhone далі виберіть «Зберегти зображення»">⬇ Завантажити</button>' : ''}${rotate?.set ? '<button class="btn lbx-r" title="Повернути фото на чверть оберту праворуч">↻ Повернути</button>' : ''}${action ? `<button class="btn ${action.danger ? 'red' : 'pri'} lbx-a" title="${esc(action.title || action.label)}">${esc(action.label)}</button>` : ''}</div>${many ? '<div class="lbx-c"></div>' : ''}</div>`;
  document.body.appendChild(el); const prevOv = document.body.style.overflow; document.body.style.overflow = 'hidden';
  const img = el.querySelector('img'), sc = el.querySelector('.lbx-sc'), cnt = el.querySelector('.lbx-c'), cap = el.querySelector('.lbx-t');
  const turned = {}; let tick = 0;   // вже повернуті картинки цього перегляду
  const paint = async () => { const my = ++tick, d = rotate ? rotate.deg(i) || 0 : 0, tk = i + '|' + d; if (!d) { img.style.opacity = ''; img.src = urls[i]; return; }
    if (!turned[tk]) { img.style.opacity = '.3'; const u = await rotImg(urls[i], d).catch(() => null); if (u && !el.isConnected) return URL.revokeObjectURL(u); if (u) turned[tk] = u; }
    if (my !== tick) return; img.style.opacity = ''; img.src = turned[tk] || urls[i]; if (!turned[tk]) toast('Не вдалося показати фото повернутим. Перевірте інтернет', 'bad', 5000); };
  // файл готуємо одразу, як фото показалось: iPhone відкриває своє віконце лише відразу після натиску
  const files = {}, fileOf = (k) => { const d = rotate ? rotate.deg(k) || 0 : 0, tk = k + '|' + d;
    return (files[tk] ||= (async () => { let u = d ? turned[tk] : urls[k];
      if (!u) { u = await rotImg(urls[k], d); if (turned[tk]) { URL.revokeObjectURL(u); u = turned[tk]; } else if (el.isConnected) turned[tk] = u; }
      const get = (o) => fetch(u, o).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status))));
      return new File([await get().catch(() => get({ cache: 'reload' }))], save(k), { type: 'image/jpeg' }); })().catch((e) => { delete files[tk]; throw e; })); };
  if (save) {
    img.addEventListener('load', () => { if (el.isConnected) fileOf(i).catch(() => {}); });
    el.querySelector('.lbx-s').onclick = async (e) => { e.stopPropagation(); const b = e.currentTarget, k = i;
      try { const f = await busy(b, () => fileOf(k)); if (f) await saveFile(f); } catch (er) { toast('Фото не збережено. Перевірте інтернет і спробуйте ще раз', 'bad', 5000); } };
  }
  const show = (k) => { i = (k + urls.length) % urls.length; el.classList.remove('zoom'); paint(); if (cnt) cnt.textContent = `${i + 1} / ${urls.length}`; if (cap) cap.textContent = captions[i] || ''; };
  const close = () => { el.remove(); Object.values(turned).forEach((u) => URL.revokeObjectURL(u)); document.body.style.overflow = prevOv; document.removeEventListener('keydown', key, true); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (many && e.key === 'ArrowRight') show(i + 1); else if (many && e.key === 'ArrowLeft') show(i - 1); };
  document.addEventListener('keydown', key, true);
  el.querySelector('.lbx-x').onclick = close;
  if (rotate?.set) el.querySelector('.lbx-r').onclick = (e) => { e.stopPropagation(); el.classList.remove('zoom'); rotate.set(i, ((rotate.deg(i) || 0) + 90) % 360); paint(); };
  if (action) el.querySelector('.lbx-a').onclick = (e) => { e.stopPropagation(); close(); action.fn(i); };
  if (many) { el.querySelector('.lbx-p').onclick = (e) => { e.stopPropagation(); show(i - 1); }; el.querySelector('.lbx-n').onclick = (e) => { e.stopPropagation(); show(i + 1); }; }
  sc.onclick = (e) => { if (e.target === img) { el.classList.toggle('zoom'); if (el.classList.contains('zoom')) { const r = img.getBoundingClientRect(); sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) * ((e.clientX - r.left) / r.width || .5); sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * ((e.clientY - r.top) / r.height || .5); } } else close(); };
  let sx = null;
  sc.addEventListener('touchstart', (e) => { sx = e.touches.length === 1 && !el.classList.contains('zoom') ? e.touches[0].clientX : null; }, { passive: true });
  sc.addEventListener('touchend', (e) => { if (sx == null || !many) return; const d = e.changedTouches[0].clientX - sx; if (Math.abs(d) > 45) show(i + (d < 0 ? 1 : -1)); sx = null; });
  show(i);
}
async function resizeImg(file, max) {   // зменшити фото, зберігаючи пропорції
  const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
}
// «Є незбережені зміни»: 'save' | 'discard' | null (лишитись)
function saveAsk() {
  return new Promise((res) => {
    let done = null;
    const s = sheet({ title: 'Зберегти зміни?', body: '<p class="mut" style="margin:0">У вікні є незбережені зміни.</p>',
      foot: `<button class="btn" data-c title="Повернутися до вікна">Скасувати</button><button class="btn red" data-d title="Закрити й забути зміни">Не зберігати</button><button class="btn pri" data-s title="Зберегти й закрити">💾 Зберегти</button>`,
      onClose: () => res(done) });
    $('[data-c]', s.el).onclick = () => s.close();
    $('[data-d]', s.el).onclick = () => { done = 'discard'; s.close(); };
    $('[data-s]', s.el).onclick = () => { done = 'save'; s.close(); };
  });
}
function confirmBox(text, { ok = 'Так', cancel = 'Скасувати', danger = false, sub = '' } = {}) {
  return new Promise((res) => {
    let done = false;
    const s = sheet({ title: esc(text), body: sub ? `<p class="mut" style="margin:0">${sub}</p>` : '<p class="mut" style="margin:0">Підтвердіть дію.</p>',
      foot: `<button class="btn" data-c title="Нічого не змінювати">${esc(cancel)}</button><button class="btn ${danger ? 'red' : 'pri'}" data-o title="Підтвердити">${esc(ok)}</button>`,
      onClose: () => { if (!done) res(false); } });
    $('[data-c]', s.el).onclick = () => s.close();
    $('[data-o]', s.el).onclick = () => { done = true; s.close(); res(true); };
  });
}
// незбережені зміни: кнопка збереження стає «💾 Зберегти зміни» й пульсує (.dirty); reset() — після збереження
function watchDirty(root, btn, { label = '💾 Зберегти зміни', skip = [], sheet: sh = null, onChange = null } = {}) {
  if (!root || !btn) return { reset() {}, upd() {}, isDirty: () => false };
  const base = btn.textContent;
  const snap = () => $$('input,select,textarea', root).filter((x) => !skip.includes(x.id) && x.type !== 'file')
      .map((x) => (x.type === 'checkbox' || x.type === 'radio' ? x.checked : x.value)).join('\u0001')
    + '|' + $$('.chip', root).map((c) => (c.classList.contains('on') ? '1' : '0') + c.textContent.trim()).join(',');
  let s0 = snap();
  let last = s0;
  const upd = () => { if (!btn.isConnected || btn.disabled) return; const now = snap(), d = now !== s0; btn.classList.toggle('dirty', d); btn.textContent = d ? label : base;
    if (onChange && now !== last) { last = now; onChange(d); } };
  root.addEventListener('input', upd); root.addEventListener('change', upd); root.addEventListener('click', () => setTimeout(upd, 0));
  const isDirty = () => btn.isConnected && snap() !== s0;
  if (sh) sh.guard = async () => {   // закриття вікна з незбереженим → «Зберегти / Не зберігати / Скасувати»
    if (!isDirty()) return true;
    const a = await saveAsk(); if (a === 'discard') return true; if (a !== 'save') return false;
    btn.click(); await new Promise((r) => setTimeout(r, 50));
    for (let i = 0; i < 300 && btn.isConnected && btn.disabled; i++) await new Promise((r) => setTimeout(r, 100));
    return !isDirty();   // збереглося → закрити (якщо вікно ще відкрите); помилка → лишитись
  };
  return { reset: () => { s0 = last = snap(); btn.classList.remove('dirty'); btn.textContent = base; }, upd, isDirty };
}
async function busy(btn, fn) {   // кнопка «крутиться», поки йде запит
  if (btn && btn.disabled) return; const h = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span style="opacity:.7">Зачекайте…</span>'; }
  try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = h; } }
}

/* ---------- підказки при наведенні (і довгим натиском на телефоні) ---------- */
let tipEl, tipFor, tipTimer;
function showTip(el) {
  const t = el.dataset.tip; if (!t) return;
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.id = 'tip'; document.body.appendChild(tipEl); }
  tipEl.textContent = t; tipFor = el; tipEl.classList.add('on');
  const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  let x = r.left + r.width / 2 - w / 2; x = Math.max(8, Math.min(x, innerWidth - w - 8));
  let y = r.top - h - 8; if (y < 6) y = r.bottom + 8;
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
}
function hideTip() { if (tipEl) tipEl.classList.remove('on'); tipFor = null; clearTimeout(tipTimer); }
function prepTip(el) { if (el.title) { el.dataset.tip = el.title; if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.title); el.removeAttribute('title'); } }
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[title],[data-tip]'); if (!el) { if (tipFor) hideTip(); return; }
  prepTip(el); if (tipFor === el) return; clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(el), 280);
});
document.addEventListener('mouseout', (e) => { if (tipFor && !tipFor.contains(e.relatedTarget)) hideTip(); else if (!e.relatedTarget) hideTip(); });
document.addEventListener('touchstart', (e) => {
  const el = e.target.closest('[title],[data-tip]'); if (!el) return; prepTip(el);
  clearTimeout(tipTimer); tipTimer = setTimeout(() => { showTip(el); setTimeout(hideTip, 2200); }, 550);
}, { passive: true });
document.addEventListener('touchend', () => clearTimeout(tipTimer), { passive: true });
document.addEventListener('scroll', hideTip, true);
document.addEventListener('click', () => setTimeout(hideTip, 10));

/* ---------- QR-код (бібліотека вантажиться лише коли потрібна) ---------- */
let _qrLib;
function loadQr() {
  if (window.qrcode) return Promise.resolve();
  return _qrLib ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
}
async function qrSvg(text, cell = 6) { await loadQr(); const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true }); }

/* ---------- застосунок на телефоні (іконка на головному екрані) ---------- */
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
window.addEventListener('appinstalled', () => { installEvt = null; toast('Застосунок встановлено — шукайте іконку NaNa на екрані телефона', 'ok', 5000); });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
// панель персоналу встановлюється окремим застосунком «NaNa CRM», що відкривається одразу на календарі
function setManifest(staff) { const l = document.getElementById('mf'), h = staff ? 'manifest-staff.webmanifest' : 'manifest.webmanifest'; if (l && l.getAttribute('href') !== h) l.setAttribute('href', h);
  const t = document.getElementById('mt'); if (t) t.setAttribute('content', staff ? 'NaNa CRM' : 'NaNa'); }
async function installApp(staff = true) {
  if (isStandalone()) return toast('Ви вже в застосунку 🙂');
  if (installEvt) { const e = installEvt; installEvt = null; e.prompt(); await e.userChoice.catch(() => null); return; }
  const what = staff ? 'панель салону' : 'сторінку запису';
  const steps = isIOS()
    ? [`Відкрийте ${what} у <b>Safari</b> (саме цю сторінку).`, 'Натисніть кнопку <b>«Поділитися»</b> — квадрат зі стрілкою вгору внизу екрана.', 'Прогорніть і оберіть <b>«На екран „Додому“»</b>.', 'Натисніть <b>«Додати»</b> — на екрані зʼявиться іконка NaNa.']
    : [`Відкрийте ${what} в <b>Chrome</b> (саме цю сторінку).`, 'Натисніть меню <b>⋮</b> угорі праворуч.', 'Оберіть <b>«Додати на головний екран»</b> або <b>«Установити застосунок»</b>.', 'Підтвердіть — на екрані зʼявиться іконка NaNa.'];
  sheet({ title: 'Встановити на телефон', body: `<p class="mt0">Сайт працюватиме як звичайний застосунок: іконка на екрані, відкривається на весь екран, без адресного рядка${staff ? ', одразу на календарі' : ''}.</p>
    <ol class="inst">${steps.map((x) => `<li>${x}</li>`).join('')}</ol>
    ${staff ? '<div class="hint">Після встановлення один раз увійдіть у застосунку своїм логіном і паролем (або за посиланням швидкого входу).</div>' : ''}` });
}

/* ---------- маршрути ---------- */
function siteBase() { return location.href.replace(/#.*$/, ''); }
/* власна адреса студії (з 23.12.2026). Старі адреси працюють далі: з pages.dev клієнтів і тих, хто ще не увійшов, перекидає на нову;
   хто вже увійшов у СРМ, має майбутній запис на цьому телефоні або відкрив сайт з іконки — бачить смужку з кнопкою. GitHub — запасна, без перекидання */
const HOME_URL = 'https://nanastudio.com.ua/';
const OWN_HOST = /^((www\.)?nanastudio\.com\.ua|nana-studio\.pages\.dev|natichkapyptyk-arch\.github\.io)$/;
function onOldSite() { return OWN_HOST.test(location.hostname) && !/nanastudio\.com\.ua$/.test(location.hostname); }
// основа посилань, якими діляться (запис, вхід персоналу, QR): завжди нова адреса, без ?v=
function shareBase() { return onOldSite() ? HOME_URL : location.origin + location.pathname.replace(/index\.html$/, ''); }
const isStaffHash = () => /^#\/?(staff|team\/|pw\/)/.test(location.hash);
function homeUrl() {   // та сама сторінка на новій адресі; звідки прийшла клієнтка — не губимо
  const q = new URLSearchParams(location.search); q.delete('v'); q.delete('u');
  if (!isStaffHash() && !q.get('from') && !q.get('utm_source')) try { const o = JSON.parse(localStorage.getItem('nana_ref') || 'null'); if (o && o.r && Date.now() - o.t < 30 * 864e5) q.set('from', o.r); } catch (e) { /* приватний режим */ }
  const s = q.toString(); return HOME_URL + (s ? '?' + s : '') + location.hash;
}
async function moveHome() {
  if (!onOldSite()) return;
  let signed = false; try { signed = Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)); } catch (e) { /* */ }
  const booked = (ls.get('visits', []) || []).some((x) => x.until > Date.now());
  if (/pages\.dev$/.test(location.hostname) && !signed && !booked && !isStandalone() && !/^#\/?pw\//.test(location.hash)) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
    try { const r = await fetch(HOME_URL + 'img/fav-32.png', { cache: 'no-store', signal: c.signal }); if (r.ok) { location.replace(homeUrl()); return; } }   // нова адреса точно відкривається на цьому телефоні
    catch (e) { /* не відкривається — лишаємось тут */ } finally { clearTimeout(t); }
  }
  movedBar();
}
function movedBar() {
  try { if (sessionStorage.getItem('nana_moved')) return; } catch (e) { /* */ }
  const staff = isStaffHash() || isStandalone() && ls.get('app') === 'staff', el = document.createElement('div');
  el.className = 'moved';
  el.innerHTML = `<span>${staff ? 'СРМ переїхала' : 'Ми переїхали'} на <b>nanastudio.com.ua</b>${staff ? ' <i>— один раз увійдіть там своїм логіном</i>' : ''}</span>
    <a class="btn sm" href="${HOME_URL}" ${isStandalone() ? 'target="_blank" rel="noopener"' : ''} title="Відкрити цю саму сторінку на новій адресі">Перейти</a><button class="x" aria-label="Сховати" title="Сховати до наступного відкриття">✕</button>`;
  $('a', el).addEventListener('click', (e) => { e.currentTarget.href = homeUrl(); });
  $('.x', el).onclick = () => { el.remove(); try { sessionStorage.setItem('nana_moved', '1'); } catch (e) { /* */ } };
  document.body.insertBefore(el, document.getElementById('app'));
}
/* «Доступне оновлення»: СРМ відкрита, а на сайті вже новіша версія (`?v=` в index.html) → смужка з кнопкою «Оновити».
   Перевіряємо, коли повернулись у програму, і раз на 2 хв, поки вона на екрані. Клієнтам на сторінці запису не показуємо */
const verOf = (t) => +((/js\/core\.js\?v=(\d+)/.exec(t || '') || [])[1] || 0);
const MY_VER = verOf(document.querySelector('script[src*="js/core.js"]')?.getAttribute('src'));
let updAt = 0, updHide = { v: 0, till: 0 };
const updSeen = async () => { const r = await fetch(location.pathname, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return verOf(await r.text()); };   // версія, яка зараз на сайті
// щойно викладену версію сайт кілька десятків секунд роздає впереміш зі старими файлами: якщо номеру менше пів години, показуємо смужку через 75 с після того, як уперше його побачили
let updNew = { v: 0, at: 0 };
function updFresh(v) {
  const t = String(v), age = nowMs() - kDate(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`, +t.slice(8, 10) * 60 + +t.slice(10, 12)).getTime();
  if (t.length !== 12 || !(age < 18e5)) return false;
  if (updNew.v !== v) { updNew = { v, at: Date.now() }; setTimeout(() => updCheck(true), 75e3); }
  return Date.now() - updNew.at < 7e4;
}
async function updCheck(again) {
  if (!MY_VER || document.hidden || !document.getElementById('st-main') || document.querySelector('.upd') || (again !== true && Date.now() - updAt < 15e3)) return;
  updAt = Date.now(); let v = 0;
  try { v = await updSeen(); }
  catch (e) { if (again !== true) setTimeout(() => updCheck(true), 5000); return; }   // телефон щойно прокинувся, інтернету ще немає — спробуємо ще раз
  if (v > MY_VER && !updFresh(v) && !(updHide.v === v && Date.now() < updHide.till) && !document.querySelector('.upd')) updBar(v);
}
function updBar(v) {
  const el = document.createElement('div'); el.className = 'upd'; el.setAttribute('role', 'status');
  el.innerHTML = `<b>Доступне оновлення</b><button type="button" class="btn sm" title="Завантажити нову версію програми — ви лишитесь на цій самій сторінці">Оновити</button><button type="button" class="x" aria-label="Пізніше" title="Нагадати за годину">✕</button>`;
  $('.x', el).onclick = () => { updHide = { v, till: Date.now() + 36e5 }; el.remove(); };
  const b = $('.btn', el); b.onclick = async () => {
    const g = leaveGuard;
    if (g && g.dirty()) { const a = await leaveBox(); if (a === 'stay' || (a === 'save' && !(await g.save()))) return; leaveGuard = null; }
    b.disabled = true; b.textContent = 'Оновлюю…';
    try { const r = await fetch(siteBase(), { cache: 'reload' }); if (!r.ok) throw new Error('HTTP ' + r.status); }
    catch (e) { b.disabled = false; b.textContent = 'Оновити'; return toast('Не вдалося оновити. Перевірте інтернет і спробуйте ще раз', 'bad'); }
    try { sessionStorage.setItem('nana_upd', v); } catch (e) { /* */ }
    location.reload();
  };
  document.body.appendChild(el);
}
// рядок «Версія 28.12, 17:05 · перевірити оновлення» — внизу меню; видно, чи програма найновіша
const verLine = () => { const t = String(MY_VER); return t.length === 12 ? `<button type="button" class="ver-ln" data-ver title="Перевірити, чи є новіша версія програми">Версія ${t.slice(6, 8)}.${t.slice(4, 6)}, ${t.slice(8, 10)}:${t.slice(10)} · <u>перевірити оновлення</u></button>` : ''; };
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-ver]'); if (!b || b.disabled) return; b.disabled = true;
  try { const v = await updSeen(); if (v > MY_VER) { while (sheets.length) sheets[sheets.length - 1].close(); if (!document.querySelector('.upd')) updBar(v); } else toast('У вас найновіша версія програми'); }
  catch (x) { toast('Не вдалося перевірити. Перевірте інтернет і спробуйте ще раз', 'bad'); } finally { b.disabled = false; }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) updCheck(); });
['pageshow', 'focus', 'online'].forEach((t) => window.addEventListener(t, () => updCheck()));
setInterval(updCheck, 12e4);
/* «Що нового» — один раз після оновлення (або коли програму закрили й відкрили вже новою).
   Новий рядок додавати лише про те, що люди помітять: [версія з index.html, текст, кому]. Кому: нічого — усім, 'boss' — власницям і адміну, 'owner' — лише власницям.
   Файл відкритий для всіх в інтернеті: без сум, імен клієнтів і внутрішніх домовленостей */
const NEWS = [
  [202612281510, 'Стовпчики в календарі можна міняти місцями: затисніть імʼя вгорі сітки й потягніть убік.'],
  [202612281655, 'Натисніть на вільне місце в сітці, і зʼявиться вибір часу по 15 хвилин.'],
  [202612281659, 'Коли виходить оновлення, внизу зʼявляється смужка з кнопкою «Оновити». Закривати програму більше не треба.'],
  [202612281705, 'Нові, перенесені й скасовані записи зʼявляються в календарі самі.'],
  [202612281717, 'Зранку календар сам показує сьогоднішній день.'],
  [202612281727, 'Обід чи перерву можна поставити прямо із сітки: натисніть на вільне місце й виберіть «Закрити час».'],
  [202612281733, 'Фото з «Фотозвітності» можна зберегти собі: відкрийте фото й натисніть «Завантажити».', 'owner'],
  [202612281749, 'У вікні «Новий запис» час тепер по 15 хвилин. Точний, наприклад 13:20, впишіть у поле «Або свій час».'],
  [202612281758, 'Якщо в майстрині немає часу на послугу, клієнтка в онлайн-записі бачить, хто ще її робить і коли найближче віконце.', 'boss'],
  [202612281803, 'В онлайн-записі майстри, до яких можна записатись, тепер угорі списку. Ті, в кого немає вільного часу, — нижче.', 'boss'],
  [202612281809, 'Колаж «до і після» для Instagram: кнопка під фото візиту, коли є обидва фото. Два знімки поруч з логотипом студії.', 'owner'],
  [202612281822, 'В онлайн-записі день вважається вільним, лише якщо в ньому є час на основну послугу. Додаткові послуги окремо записати не можна.', 'boss'],
  [202612281835, 'Клієнтка переносить запис у «Моєму записі» — додаткові послуги переносяться разом з основною.'],
  [202612281901, 'Кнопка «Перенести» в записі: додаткові послуги тепер теж переносяться разом з основною. Якщо не треба, вимкніть «Перенести разом».'],
];
let updDone = false; try { const u = +sessionStorage.getItem('nana_upd'); sessionStorage.removeItem('nana_upd'); updDone = !!u && MY_VER >= u; } catch (e) { /* */ }
// з якої версії показувати: з останньої баченої на цьому пристрої; хто щойно входить уперше — старих новин не бачить
let newsFrom = (() => { const v = +ls.get('ver', 0); if (v) return v; try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)) ? 202612281500 : MY_VER; } catch (e) { return MY_VER; } })();
function showNews(can = () => true) {   // викликає Staff.open, коли сторінку вже видно
  if (!newsFrom || !MY_VER || sheets.length) return;
  const l = NEWS.filter(([v, , who]) => v > newsFrom && v <= MY_VER && can(who)).map((x) => x[1]).reverse(); newsFrom = 0; ls.set('ver', MY_VER);
  if (!l.length) { if (updDone) toast('Програму оновлено'); return; }
  const s = sheet({ title: 'Що нового', body: `<ul class="news">${l.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`, foot: '<button type="button" class="btn pri" data-ok title="Закрити">Зрозуміло</button>' });
  $('[data-ok]', s.el).onclick = () => s.close();
}
// попередня сторінка — щоб кнопка «назад» у картці вела туди, звідки прийшли (календар, персонал…)
let curHash = location.hash, prevHash = ''; let firstRoute = true;
function go(h) { if (location.hash === h) route(); else location.hash = h; }
// незбережені зміни: сторінка ставить leaveGuard = { hash, dirty(), save() } — перед переходом спитаємо
let leaveGuard = null;
function leaveBox() {
  return new Promise((res) => {
    const s = sheet({ title: 'Зміни не збережено', body: '<p style="margin:0">Ви змінили дані, але не натиснули «Зберегти». Що зробити?</p>',
      foot: `<button class="btn" data-lv="stay" title="Повернутись до редагування">Залишитись</button><button class="btn red" data-lv="drop" title="Вийти, зміни пропадуть">Не зберігати</button><button class="btn pri" data-lv="save" title="Зберегти зміни й перейти далі">Зберегти й вийти</button>`,
      onClose: () => res(s._v || 'stay') });
    $$('[data-lv]', s.el).forEach((b) => (b.onclick = () => { s._v = b.dataset.lv; s.close(); }));
  });
}
window.addEventListener('beforeunload', (e) => { if (leaveGuard && leaveGuard.dirty()) { e.preventDefault(); e.returnValue = ''; } });
async function route() {
  if (leaveGuard && location.hash !== leaveGuard.hash) {
    const g = leaveGuard;
    if (g.dirty()) {
      const target = location.hash;
      history.replaceState(null, '', g.hash || '#');   // лишаємось на картці, поки не вирішили
      const v = await leaveBox();
      if (v === 'stay' || leaveGuard !== g) return;
      if (v === 'save' && !(await g.save())) return;
      leaveGuard = null; location.hash = target; return;
    }
  }
  leaveGuard = null;
  if (location.hash !== curHash) { prevHash = curHash; curHash = location.hash; }
  hideTip(); while (sheets.length) sheets[sheets.length - 1].close();
  let h = decodeURIComponent(location.hash.replace(/^#/, ''));
  // іконка на головному екрані: хто вже заходив у панель персоналу — одразу в календар, а не на сторінку запису.
  // Лише при відкритті програми: перехід на «Сторінку онлайн-запису» зсередини (#/book, #/) не повертає в календар.
  const first = firstRoute; firstRoute = false;
  if (isStandalone()) {
    if (h === 'staff' || h.startsWith('/staff')) ls.set('app', 'staff');
    else if (first && (h === '' || h === '/') && ls.get('app') === 'staff') { location.replace('#/staff/cal'); return; }
  }
  if (h === '/book' || h === 'book') { history.replaceState(null, '', '#/'); curHash = '#/'; h = '/'; }
  setManifest(h === 'staff' || h.startsWith('/staff') || h.startsWith('/team/'));
  if (h === '/works' || h === 'works') return Client.works();
  if (h.startsWith('/v/')) return Client.visit(h.slice(3));
  if (h.startsWith('/team/')) return Staff.quick(h.slice(6));
  if (h.startsWith('/pw/')) return Staff.pwLink(h.slice(4));
  if (h === 'staff' || h.startsWith('/staff')) return Staff.open(h.replace(/^\/?staff\/?/, ''));
  return Client.book();
}
window.addEventListener('hashchange', route);
