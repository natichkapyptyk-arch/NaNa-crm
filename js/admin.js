'use strict';
/* NaNa studio — дашборд, заробіток, послуги, персонал, налаштування */
const Admin = (() => {
  const S = () => Staff.S;
  const isBoss = () => Staff.isBoss();
  const money$ = () => Staff.seesMoney();   // бачить гроші (власниця / адмін з доступом)

  async function qAll(make) {   // більше 1000 рядків — частинами
    let out = [], i = 0;
    for (;;) { const { data, error } = await make().range(i, i + 999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; i += 1000; }
    return out;
  }
  const one = (x) => (Array.isArray(x) ? x[0] || null : x);
  // скільки візитів у списку записів: кілька послуг клієнтки за один день — один візит
  const visN = (l) => new Set(l.map((a, i) => (a?.client_id ? a.client_id + '|' + dayOf(a.starts_at) : 'x' + i))).size;
  const payVis = (l) => visN(l.map((p) => one(p.appointments)));

  /* ---------- вибір періоду ---------- */
  function monthRange(m) { const [y, mo] = m.split('-').map(Number); const a = new Date(Date.UTC(y, mo - 1, 1)).toISOString().slice(0, 10); const b = addDays(new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10), -1); return [a, b]; }
  const curMonth = () => today().slice(0, 7);
  const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
  // тиждень — з понеділка по неділю (для щотижневих виплат зарплати)
  const weekOf = (d) => addDays(d, 1 - isoDow(d));
  const weekSt = (mon) => ({ mode: 'week', month: mon.slice(0, 7), from: mon, to: addDays(mon, 6) });
  function weekLabel(mon) {
    const sun = addDays(mon, 6);
    return mon.slice(0, 7) === sun.slice(0, 7) ? `${+mon.slice(8)} – ${fmtDay(sun, { day: 'numeric', month: 'long' })}`
      : `${fmtDay(mon, { day: 'numeric', month: 'short' })} – ${fmtDay(sun, { day: 'numeric', month: 'short' })}`;
  }
  const daySt = (d) => ({ mode: 'day', month: d.slice(0, 7), from: d, to: d });
  const dayLabel = (d) => fmtDay(d, { weekday: 'short', day: 'numeric', month: 'long' });
  // підпис періоду виплати: «пт, 11 грудня» / «тиждень 7 – 13 грудня» / «1 – 15 груд.»
  function perText(from, to) {
    if (from === to) return dayLabel(from);
    if (isoDow(from) === 1 && to === addDays(from, 6)) return 'тиждень ' + weekLabel(from);
    return `${fmtDay(from, { day: 'numeric', month: 'short' })} – ${fmtDay(to, { day: 'numeric', month: 'short' })}`;
  }
  function periodState(key, def) {
    const st = ls.get('per.' + key, null);
    if (st && st.from && st.to) return st;
    if (def === 'week') return weekSt(weekOf(today()));
    const [from, to] = monthRange(curMonth()); return { mode: 'month', month: curMonth(), from, to };
  }
  function periodBar(key, st, onChange, opts = {}) {
    const [y, m] = (st.month || curMonth()).split('-'), wk = st.mode === 'week', dy = st.mode === 'day', w0 = weekOf(today());
    const label = st.mode === 'month' ? `${MONTHS[+m - 1]} ${y}` : wk ? weekLabel(st.from) : dy ? dayLabel(st.from) : `${fmtDay(st.from, { day: 'numeric', month: 'short' })} — ${fmtDay(st.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const html = `<div class="per">
      <button class="btn ico sm" data-pm="-1" title="${dy ? 'Попередній день' : wk ? 'Попередній тиждень' : 'Попередній місяць'}">${IC.back}</button>
      <b style="min-width:130px;text-align:center;${wk || dy ? '' : 'text-transform:capitalize'}" title="Обраний період">${esc(label)}</b>
      <button class="btn ico sm" data-pm="1" title="${dy ? 'Наступний день' : wk ? 'Наступний тиждень' : 'Наступний місяць'}">${IC.fwd}</button>
      ${opts.day ? `<button class="chip ${dy && st.from === today() ? 'on' : ''}" data-pq="dcur" title="Лише сьогодні">Сьогодні</button>
      <button class="chip ${dy && st.from === addDays(today(), -1) ? 'on' : ''}" data-pq="dprev" title="Лише вчора">Вчора</button>` : ''}
      ${opts.week ? `<button class="chip ${wk && st.from === w0 ? 'on' : ''}" data-pq="wcur" title="Цей тиждень: з понеділка по неділю">Цей тиждень</button>
      <button class="chip ${wk && st.from === addDays(w0, -7) ? 'on' : ''}" data-pq="wprev" title="Минулий тиждень: з понеділка по неділю">Минулий тиждень</button>` : ''}
      <button class="chip ${st.mode === 'month' && st.month === curMonth() ? 'on' : ''}" data-pq="cur" title="Поточний місяць">Цей місяць</button>
      <button class="chip ${st.mode === 'month' && st.month === shiftMonth(curMonth(), -1) ? 'on' : ''}" data-pq="prev" title="Минулий місяць">Минулий</button>
      <button class="chip ${st.mode === 'd7' ? 'on' : ''}" data-pq="d7" title="Останні 7 днів">7 днів</button>
      <button class="chip ${st.mode === 'd30' ? 'on' : ''}" data-pq="d30" title="Останні 30 днів">30 днів</button>
      <span class="row" style="gap:6px" title="Свій період: з якої по яку дату"><input class="inp" type="date" data-pf value="${st.from}" style="min-height:36px;padding:5px 8px;width:auto"> — <input class="inp" type="date" data-pt value="${st.to}" style="min-height:36px;padding:5px 8px;width:auto"></span></div>`;
    const bind = (root) => {
      const set = (n) => { ls.set('per.' + key, n); onChange(n); };
      $$('[data-pm]', root).forEach((b) => (b.onclick = () => { if (dy) return set(daySt(addDays(st.from, +b.dataset.pm))); if (wk) return set(weekSt(addDays(st.from, 7 * +b.dataset.pm)));
        const mm = shiftMonth(st.mode === 'month' ? st.month : st.from.slice(0, 7), +b.dataset.pm); const [f, t] = monthRange(mm); set({ mode: 'month', month: mm, from: f, to: t }); }));
      $$('[data-pq]', root).forEach((b) => (b.onclick = () => { const q = b.dataset.pq;
        if (q === 'dcur' || q === 'dprev') set(daySt(q === 'dcur' ? today() : addDays(today(), -1)));
        else if (q === 'wcur' || q === 'wprev') set(weekSt(q === 'wcur' ? w0 : addDays(w0, -7)));
        else if (q === 'cur' || q === 'prev') { const mm = q === 'cur' ? curMonth() : shiftMonth(curMonth(), -1); const [f, t] = monthRange(mm); set({ mode: 'month', month: mm, from: f, to: t }); }
        else { const n = q === 'd7' ? 6 : 29; set({ mode: q, month: today().slice(0, 7), from: addDays(today(), -n), to: today() }); } }));
      const pf = $('[data-pf]', root), pt = $('[data-pt]', root);
      const cust = () => { if (pf.value && pt.value && pf.value === pt.value && opts.day) set(daySt(pf.value));
        else if (pf.value && pt.value && pf.value <= pt.value) set({ mode: 'custom', month: pf.value.slice(0, 7), from: pf.value, to: pt.value }); else if (pf.value > pt.value) toast('Дата «з» має бути раніше за «по»', 'bad'); };
      pf.onchange = cust; pt.onchange = cust;
    };
    return { html, bind };
  }
  const tsRange = (from, to) => [kDate(from, 0).toISOString(), kDate(addDays(to, 1), 0).toISOString()];
  // чайові за період (update-38) — за днем закриття візиту, як і оплати: [{ id запису, staff_id, amount, method }]; null — база ще без чайових
  // у виторг і відсоток не входять, у зарплату — повністю
  // byVisit — за днем самого візиту (каса дня у вікні візитів)
  async function tipsLoad(f, t, staffId, byVisit) {
    const col = byVisit ? 'appointments.starts_at' : 'appointments.payments.paid_at';
    try {
      const l = await qAll(() => { let q = sb.from('tips').select('*,appointments!inner(starts_at,payments!inner(staff_id,paid_at))').gt('amount', 0).gte(col, f).lt(col, t);
        if (staffId) q = q.eq('appointments.payments.staff_id', staffId); return q.order('appointment_id'); });
      return l.map((x) => ({ id: x.appointment_id, amount: +x.amount, method: x.method || '', staff_id: one(one(x.appointments)?.payments)?.staff_id }));
    } catch (e) { if (/PGRST20[05]|42P01/.test(e?.code || '')) return null; throw e; }
  }
  const tipOf = (l, id) => (l || []).reduce((a, x) => a + (id == null || x.staff_id === id ? x.amount : 0), 0);   // усього або однієї майстрині
  const tipMap = (l) => Object.fromEntries((l || []).map((x) => [x.id, x.amount]));   // за записом
  const tipWay = (l) => (l || []).reduce((o, x) => ((o[x.method] = (o[x.method] || 0) + x.amount), o), {});   // за способом; '' — спосіб не вказано
  // знижки при оплаті за період (update-20): сума знижки = ціна послуги − оплачено; null — якщо база ще без знижок
  async function discLoad(from, to) {
    const [f, t] = tsRange(from, to);
    try {
      const l = await qAll(() => sb.from('payments').select('amount,discount_pct,discount_note,paid_at,staff_id,appointments(price,service_id,client_id,clients(name))')
        .not('discount_pct', 'is', null).eq('demo', false).gte('paid_at', f).lt('paid_at', t).order('paid_at', { ascending: false }));
      return l.map((p) => { const a = one(p.appointments) || {};
        return { amount: +p.amount, pct: +p.discount_pct, note: p.discount_note, paid_at: p.paid_at, staff_id: p.staff_id, service_id: a.service_id, client_id: a.client_id,
          client: one(a.clients)?.name, off: Math.max(0, Math.round((+a.price || 0) - +p.amount)) }; });
    } catch (e) { return null; }
  }
  /* ---------- повторні / повернуті клієнти ---------- */
  const BACK_DAYS = 90;   // «повернутий» — перерва понад 3 місяці
  // { client_id: [дні візитів по порядку] } із завершених записів (кілька послуг в один день — один візит)
  function histDays(rows) {
    const by = {};
    rows.forEach((a) => { if (!a.client_id) return; const d = dayOf(a.starts_at), l = by[a.client_id] || (by[a.client_id] = []); if (l[l.length - 1] !== d) l.push(d); });
    return by;
  }
  // перший візит клієнта в періоді, перед яким уже був інший візит: перерва ≤ 90 днів — повторний, більше — повернутий
  function retOf(by, from, to) {
    const rep = [], back = [];
    Object.entries(by).forEach(([id, days]) => {
      const i = days.findIndex((d, k) => k > 0 && d >= from && d <= to); if (i < 1) return;
      const x = { id, prev: days[i - 1], cur: days[i], gap: daysBetween(days[i - 1], days[i]) };
      (x.gap > BACK_DAYS ? back : rep).push(x);
    });
    return { rep, back };
  }
  const gapTxt = (n) => (n >= 60 ? `${Math.floor(n / 30)} міс.` : n >= 14 ? `${Math.floor(n / 7)} тиж.` : `${n} ${plural(n, 'день', 'дні', 'днів')}`) + ' перерви';

  /* ---------- доступні години (для завантаженості) ---------- */
  function availMinutes(mids, from, to, over, blocks) {
    let tot = 0; const per = {};
    for (const mid of mids) {
      let m = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) {
        const h = Staff.hoursFor(mid, d, over); if (h) m += h[1] - h[0];
      }
      blocks.filter((b) => b.staff_id === mid).forEach((b) => (m -= (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 6e4));
      per[mid] = Math.max(0, m); tot += per[mid];
    }
    return { tot, per };
  }

  /* ================= ДАШБОРД ================= */
  let dashGrp = '';   // яка група плиток відкрита: '' / 'fin' / 'cl' — не згортається при зміні періоду
  async function dash(main) {
    const st = periodState('dash');
    const pb = periodBar('dash', st, () => dash(main));
    main.innerHTML = `<div class="pg-h"><h1>Дашборд</h1></div>${pb.html}<div id="d-body"><div class="spin"></div></div>`;
    pb.bind(main);
    /* ---- джерела записів: Instagram, Google Maps… (visits.ref, ставить сторінка онлайн-запису) ---- */
    const SRC = { insta: ['📸', 'Instagram'], gmaps: ['📍', 'Google Maps'], google: ['🔎', 'Google пошук'], facebook: ['👍', 'Facebook'], tiktok: ['🎵', 'TikTok'],
      telegram: ['✈️', 'Telegram-бот'], direct: ['🔗', 'Пряме посилання'], unknown: ['❔', 'Без позначки'], staff: ['🏠', 'Записали в салоні'] };
    const SRC_ORD = Object.keys(SRC);
    const srcOf = (v) => (v.source === 'staff' ? 'staff' : v.ref || 'unknown');
    const srcIc = (k) => (SRC[k] || ['🌐'])[0], srcNm = (k) => (SRC[k] || [null, k])[1];
    const srcSort = (a, b) => ((SRC_ORD.indexOf(a) + 1 || 50) - (SRC_ORD.indexOf(b) + 1 || 50)) || a.localeCompare(b);
    // фотозвітність (update-36): завершені візити без фото «до» чи «після» — рахуємо з дня, коли її увімкнули; візити власниць — ні, у них фото не просимо
    const photoVis = async (from, to) => { const since = S().settings.photo_since || from, [f, t] = tsRange(from < since ? since : from, to); if (to < since) return [];
      const rows = await qAll(() => sb.from('appointments').select('id,client_id,staff_id,service_id,starts_at,photo_skip,clients(name),appt_photos(kind)').eq('status', 'done').eq('demo', false).gte('starts_at', f).lt('starts_at', t).order('starts_at', { ascending: false }));
      const G = {}; rows.filter((a) => Staff.phNeed(a.staff_id)).forEach((a) => { const k = `${a.client_id}|${a.staff_id}|${dayOf(a.starts_at)}`, g = G[k] = G[k] || { a, sv: [], before: 0, after: 0, why: '' };
        g.sv.unshift(Staff.svcById(a.service_id)?.name || ''); g.a = a; (a.appt_photos || []).forEach((p) => g[p.kind]++); if (a.photo_skip) g.why = a.photo_skip; });
      return Object.values(G).map((g) => ({ ...g, miss: Staff.phMiss(g) })); };
    // усі фото до / після за період, зібрані по приходах (клієнтка + майстриня + день), нові вгорі; посилання на самі фото беремо пізніше, порціями
    const photoAll = async (from, to) => { const [f, t] = tsRange(from, to);
      const rows = await qAll(() => sb.from('appt_photos').select('*,appointments!inner(client_id,staff_id,starts_at,photo_skip,clients(name))').gte('appointments.starts_at', f).lt('appointments.starts_at', t).order('created_at').order('id'));
      const G = {}; rows.forEach((r) => { const a = one(r.appointments); if (!a) return; const k = Staff.phKey(a), g = G[k] = G[k] || { k, x: { ...a, id: r.appointment_id }, name: one(a.clients)?.name || '—', rows: [], why: '' }; g.rows.push(r); if (a.photo_skip) g.why = a.photo_skip; });
      return Object.values(G).sort((p, q) => Date.parse(q.x.starts_at) - Date.parse(p.x.starts_at)); };
    const visitsRange = async (from, to) => { const [f, t] = tsRange(from, to);
      const q = (cols) => qAll(() => sb.from('visits').select(cols).eq('demo', false).gte('created_at', f).lt('created_at', t).order('created_at', { ascending: false }));
      const base = 'id,created_at,source,client_id,clients(name,phone),appointments(starts_at,status,service_id,staff_id,price)';
      try { return await q(base + ',ref'); } catch (e) { return q(base); } };   // база ще без колонки ref — усі онлайн «без позначки»
    const recSheet = (start = '') => { let cur = start;
      perSheet({ load: async (from, to) => { const list = await visitsRange(from, to); return { title: `Записи: ${list.length}`, list,
          html: `<div class="hint mb">Записи, <b>створені</b> за період, і звідки прийшла клієнтка. Посилання для Instagram і Google Maps з позначкою — у «Налаштуваннях» → «Посилання на запис».</div><div class="chips scroll mb" id="rs-c"></div><div id="rs-l"></div>` }; },
        after: (s, r) => { const list = r.list, by = {}; list.forEach((v) => (by[srcOf(v)] = by[srcOf(v)] || []).push(v));
          const keys = Object.keys(by).sort(srcSort); if (cur && !by[cur]) cur = '';
          const draw = () => {
            $('#rs-c', s.el).innerHTML = `<button class="chip ${cur ? '' : 'on'}" data-rs="" title="Усі записи за період">Усі · ${list.length}</button>` +
              keys.map((k) => `<button class="chip ${cur === k ? 'on' : ''}" data-rs="${esc(k)}" title="Лише ${esc(srcNm(k))}">${srcIc(k)} ${esc(srcNm(k))} · ${by[k].length}</button>`).join('');
            const l = cur ? by[cur] : list;
            $('#rs-l', s.el).innerHTML = l.map((v) => { const ap = (v.appointments || []).slice().sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1)), a0 = ap[0], c = one(v.clients) || {};
              const stt = ap.every((a) => a.status === 'cancel') ? 'cancel' : ap.some((a) => a.status === 'booked') ? 'booked' : a0?.status || 'booked';
              return `<div class="m-row click" data-cl="${v.client_id}" title="Відкрити картку клієнта"><span class="src-ic" title="${esc(srcNm(srcOf(v)))}">${srcIc(srcOf(v))}</span>
                <div class="grow"><div class="b sm ell">${esc(c.name || '—')} <span class="xs mut" style="font-weight:600">${esc(fmtPhone(c.phone || ''))}</span></div>
                <div class="xs mut ell">${esc(ap.map((a) => Staff.svcById(a.service_id)?.name || '').join(', '))}${a0 ? ` · на ${esc(relDay(dayOf(a0.starts_at)))}, ${fmtT(a0.starts_at)}` : ''}</div>
                <div class="xs mut">створено ${dt(v.created_at)}, ${fmtT(v.created_at)} · ${esc(srcNm(srcOf(v)))}</div></div>
                <div class="r"><span class="pill ${stt}">${STATUS[stt]}</span><div class="sm b" style="margin-top:4px">${money(ap.reduce((t, a) => t + +a.price, 0))}</div></div></div>`; }).join('') || '<div class="empty">За цей період записів немає</div>';
            $$('[data-rs]', s.el).forEach((b) => (b.onclick = () => { cur = b.dataset.rs; draw(); }));
            $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => Staff.clientSheet(x.dataset.cl)));
          };
          draw(); } });
    };
    const [f, t] = tsRange(st.from, st.to);
    // попередній період: стільки ж днів (для місяця — ті самі дні попереднього місяця)
    const upto = st.to > today() ? today() : st.to, len = Math.max(1, daysBetween(st.from, upto) + 1);
    let pFrom, pTo;
    if (st.mode === 'month') { pFrom = monthRange(shiftMonth(st.month, -1))[0]; pTo = addDays(pFrom, len - 1); const pe = monthRange(shiftMonth(st.month, -1))[1]; if (pTo > pe) pTo = pe; }
    else { pFrom = addDays(st.from, -len); pTo = addDays(st.from, -1); }
    const [pf, pt] = tsRange(pFrom, pTo);
    const [ap, pays, prevPays, prevAp, exp, over, blocks, cls, hist, vis, phv, pics, tips] = await Promise.all([
      qAll(() => sb.from('appointments').select('id,visit_id,client_id,staff_id,service_id,starts_at,ends_at,price,status,demo,visits(source),clients(name)').gte('starts_at', f).lt('starts_at', t).order('starts_at')),
      qAll(() => sb.from('payments').select('id,appointment_id,staff_id,amount,method,commission,paid_at,appointments(starts_at,service_id,client_id,clients(name))').gte('paid_at', f).lt('paid_at', t).order('paid_at', { ascending: false })),
      qAll(() => sb.from('payments').select('amount,appointments(client_id,starts_at)').gte('paid_at', pf).lt('paid_at', pt)),
      qAll(() => sb.from('appointments').select('status,client_id,starts_at').gte('starts_at', pf).lt('starts_at', pt)),
      qAll(() => sb.from('expenses').select('*').gte('day', st.from).lte('day', st.to).order('day', { ascending: false })),
      qAll(() => sb.from('day_overrides').select('*').gte('day', st.from).lte('day', st.to)),
      qAll(() => sb.from('blocks').select('*').gte('starts_at', f).lt('starts_at', t)),
      qAll(() => sb.rpc('clients_stats')),
      qAll(() => sb.from('appointments').select('client_id,starts_at').eq('status', 'done').lt('starts_at', t).order('starts_at')),
      visitsRange(st.from, st.to).catch(() => []),
      S().settings.photo_on ? photoVis(st.from, st.to).catch(() => null) : null,
      S().settings.photo_on ? photoAll(st.from, st.to).catch(() => null) : null,
      tipsLoad(f, t)]);
    const body = $('#d-body'); if (!body) return;
    const rev = pays.reduce((a, p) => a + +p.amount, 0), prevRev = prevPays.reduce((a, p) => a + +p.amount, 0);
    const comm = pays.reduce((a, p) => a + +p.commission, 0), expSum = exp.reduce((a, x) => a + +x.amount, 0);
    const tipAll = tipOf(tips), tipBy = tipMap(tips), tipHow = Object.fromEntries((tips || []).map((x) => [x.id, x.method])), tipW = tipWay(tips);
    const visits = payVis(pays), prevVisits = payVis(prevPays);
    const avg = visits ? rev / visits : 0, prevAvg = prevVisits ? prevRev / prevVisits : 0;
    const done = visN(ap.filter((a) => a.status === 'done')), prevDone = visN(prevAp.filter((a) => a.status === 'done'));
    const cancel = ap.filter((a) => a.status === 'cancel').length, noshow = ap.filter((a) => a.status === 'noshow').length;
    const live = ap.filter((a) => a.status !== 'cancel');
    const online = ap.filter((a) => one(a.visits)?.source === 'online').length;
    const stale = cls.filter((c) => c.last_visit && !c.next_visit && daysBetween(dayOf(c.last_visit), today()) >= S().settings.stale_days).length;
    const newCl = cls.filter((c) => { const d = dayOf(c.created_at); return d >= st.from && d <= st.to; }).length;
    const ms = Staff.masters();
    const av = availMinutes(ms.map((m) => m.id), st.from, upto, over, blocks.filter((b) => dayOf(b.starts_at) <= upto));
    const busyMin = (mid) => live.filter((a) => (!mid || a.staff_id === mid) && dayOf(a.starts_at) <= upto).reduce((s, a) => s + (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4, 0);
    const load = av.tot ? Math.round((busyMin() / av.tot) * 100) : 0;
    const delta = (a, b) => { if (!b) return ''; const p = Math.round(((a - b) / b) * 100); return `<div class="d ${p >= 0 ? 'up' : 'dn'}" title="Порівняно з ${esc(fmtDay(pFrom, { day: 'numeric', month: 'short' }))} – ${esc(fmtDay(pTo, { day: 'numeric', month: 'short' }))}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}% до ${st.mode === 'month' ? 'тих самих днів минулого місяця' : 'попер. періоду'}</div>`; };
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
    // повторні й повернуті клієнти (за завершеними візитами; візит = день, коли клієнт був у салоні)
    const visDays = histDays(hist);
    const ret = retOf(visDays, st.from, st.to), prevRet = retOf(visDays, pFrom, pTo);
    const seenCl = new Set(ap.filter((a) => a.status === 'done').map((a) => a.client_id)).size;

    // по днях і способах оплати
    const methods = [...new Set([...(S().settings.pay_methods || []), ...pays.map((p) => p.method)])];
    const colors = ['#E4EA20', '#8E930C', '#C9CE5E', '#5B8DD6', '#E06A5A', '#4FB07A'];   // жовті відтінки першими
    const byMethod = methods.map((m, i) => ({ m, c: colors[i % colors.length], sum: pays.filter((p) => p.method === m).reduce((a, p) => a + +p.amount, 0), n: pays.filter((p) => p.method === m).length })).filter((x) => x.n);
    const byMonth = len > 62; const buckets = [];
    if (byMonth) { for (let m = st.from.slice(0, 7); m <= st.to.slice(0, 7); m = shiftMonth(m, 1)) buckets.push(m); }
    else for (let d = st.from; d <= st.to; d = addDays(d, 1)) buckets.push(d);
    const keyOf = (iso) => (byMonth ? dayOf(iso).slice(0, 7) : dayOf(iso));
    const bsum = buckets.map((k) => byMethod.map((x) => pays.filter((p) => p.method === x.m && keyOf(p.paid_at) === k).reduce((a, p) => a + +p.amount, 0)));
    const bmax = Math.max(1, ...bsum.map((v) => v.reduce((a, b) => a + b, 0)));
    const bars = buckets.map((k, i) => { const tot = bsum[i].reduce((a, b) => a + b, 0);
      return `<div class="b" style="height:${(tot / bmax) * 100}%" title="${esc(byMonth ? MONTHS[+k.slice(5) - 1] + ' ' + k.slice(0, 4) : fmtDay(k, { weekday: 'short', day: 'numeric', month: 'short' }))}: ${money(tot)}${byMethod.map((x, j) => bsum[i][j] ? `\n${x.m}: ${money(bsum[i][j])}` : '').join('')}">
        ${byMethod.map((x, j) => (bsum[i][j] ? `<i style="height:${(bsum[i][j] / (tot || 1)) * 100}%;background:${x.c}"></i>` : '')).join('')}</div>`; }).join('');
    const step = Math.ceil(buckets.length / 10);
    const xl = buckets.map((k, i) => `<span>${i % step === 0 ? (byMonth ? MONTHS[+k.slice(5) - 1].slice(0, 3) : +k.slice(8)) : ''}</span>`).join('');

    // майстри
    const mrows = ms.map((m) => { const mp = pays.filter((p) => p.staff_id === m.id); const r = mp.reduce((a, p) => a + +p.amount, 0);
      const cm = mp.reduce((a, p) => a + +p.commission, 0); const n = visN(ap.filter((a) => a.staff_id === m.id && a.status === 'done')), pv = payVis(mp);
      const ld = av.per[m.id] ? Math.round((busyMin(m.id) / av.per[m.id]) * 100) : 0;
      return { m, r, cm, tp: tipOf(tips, m.id), n, ld, avg: pv ? r / pv : 0 }; }).sort((a, b) => b.r - a.r);
    // послуги
    const sv = {}; pays.forEach((p) => { const id = one(p.appointments)?.service_id; if (!id) return; sv[id] = sv[id] || { n: 0, r: 0 }; sv[id].n++; sv[id].r += +p.amount; });
    const svTop = Object.entries(sv).sort((a, b) => b[1].r - a[1].r).slice(0, 8); const svMax = Math.max(1, ...svTop.map((x) => x[1].r));
    // категорії (з оплат): скільки й на яку суму
    const ct = {}; pays.forEach((p) => { const c = Staff.svcById(one(p.appointments)?.service_id)?.category || 'Інше'; ct[c] = ct[c] || { n: 0, r: 0 }; ct[c].n++; ct[c].r += +p.amount; });
    const ctList = Object.entries(ct).sort((a, b) => b[1].r - a[1].r); const ctMax = Math.max(1, ...ctList.map((x) => x[1].r));
    // дні тижня
    const wd = [0, 0, 0, 0, 0, 0, 0, 0]; live.forEach((a) => wd[isoDow(dayOf(a.starts_at))]++); const wdMax = Math.max(1, ...wd);
    // години
    const hrs = {}; live.forEach((a) => { const h = Math.floor(kParts(a.starts_at).min / 60); hrs[h] = (hrs[h] || 0) + 1; });
    const peak = Object.entries(hrs).sort((a, b) => b[1] - a[1])[0];

    // плитки, графіки й таблиці зібрані у дві групи (data-gr): «Фінанси» і «Клієнти»; натиск на групу показує її вміст, «Майстри» — в обох. Те, що потребує уваги всередині, видно й на закритій групі
    const prof = rev - comm - expSum, noPh = phv ? phv.filter((g) => g.miss).length : 0, manyCn = ap.length >= 5 && pct(cancel + noshow, ap.length) >= 15;
    const need = [noPh && `без фото: ${noPh}`, manyCn && `скасовано / не прийшли: ${pct(cancel + noshow, ap.length)}%`, stale && `застарілих клієнтів: ${stale}`].filter(Boolean);
    const grp = (k, t, v, sub, d, note, cls, tip) => `<div class="kpi grp click${cls}" data-g="${k}" role="button" tabindex="0" aria-expanded="false" title="${tip}"><div class="l">${t}</div><div class="v">${v} <span class="gs">${sub}</span></div>${d}${note}</div>`;
    body.innerHTML = `<div class="kpis kgs">
        ${grp('fin', '💰 Фінанси', money(rev), 'виторг', delta(rev, prevRev), prof < 0 ? `<div class="d" style="color:var(--bad)">прибуток у мінусі: ${money(prof)}</div>` : `<div class="d mut">прибуток ${money(prof)}</div>`, prof < 0 ? ' bad' : '', 'Виторг, прибуток, виплати майстрам, знижки, середній чек, графіки й транзакції — показати або згорнути')}
        ${grp('cl', '👥 Клієнти', done, plural(done, 'завершений візит', 'завершені візити', 'завершених візитів'), delta(done, prevDone), need.length ? `<div class="d" style="color:var(--warn)">${need.join(' · ')}</div>` : `<div class="d mut">нових клієнтів: ${newCl}</div>`, need.length ? ' warn' : '', 'Візити, записи, нові й повторні клієнти, скасування, фото, завантаженість, популярні послуги — показати або згорнути')}
      </div>
      <div class="kpis kgr hide" data-gr="fin">
        <div class="kpi main click" data-k="rev" role="button" tabindex="0" title="Показати всі оплати за період"><div class="l">Виторг</div><div class="v">${money(rev)}</div>${delta(rev, prevRev).replace('class="d', 'style="color:#E9EBA0" class="d')}</div>
        <div class="kpi click${rev - comm - expSum < 0 ? ' bad' : ''}" data-k="profit" role="button" tabindex="0" title="${rev - comm - expSum < 0 ? 'Прибуток у мінусі — витрати й виплати більші за виторг. ' : ''}Як рахується прибуток і всі витрати за період"><div class="l">Прибуток салону</div><div class="v">${money(rev - comm - expSum)}</div><div class="d mut" title="Виторг − виплати майстрам − витрати">після виплат і витрат</div></div>
        <div class="kpi click" data-k="comm" role="button" tabindex="0" title="Скільки кожному майстру — у таблиці «Майстри»"><div class="l">До виплати майстрам</div><div class="v">${money(comm + tipAll)}</div><div class="d mut">${tipAll ? `відсотки ${money(comm)} + чайові ${money(tipAll)}` : 'за відсотками з карток'}</div></div>
        <div class="kpi click hide" data-k="disc" id="k-disc" role="button" tabindex="0" title="Знижки при оплаті за період: скільки, на яку суму, хто і за що — відкрити список"><div class="l">Знижки</div><div class="v" id="k-disc-v" style="color:var(--warn)">—</div><div class="d mut" id="k-disc-d"></div></div>
        <div class="kpi click" data-k="avg" role="button" tabindex="0" title="Середній чек кожного майстра — у таблиці «Майстри»"><div class="l">Середній чек</div><div class="v">${money(avg)}</div>${delta(avg, prevAvg)}</div>
        <div class="kpi click" data-k="exp" role="button" tabindex="0" title="Внести витрату (оренда, реклама…) і подивитись усі витрати за період"><div class="l">Витрати</div><div class="v">${money(expSum)}</div><div class="d mut">${exp.length ? `${exp.length} ${plural(exp.length, 'витрата', 'витрати', 'витрат')} · ` : ''}<span style="color:var(--hd)">+ внести</span></div></div>
      </div>
      <div class="kpis kgr hide" data-gr="cl">
        <div class="kpi click" data-k="done" role="button" tabindex="0" title="Список завершених візитів за період"><div class="l">Завершених візитів</div><div class="v">${done}</div>${delta(done, prevDone)}</div>
        <div class="kpi click" data-k="recs" role="button" tabindex="0" title="Записи, створені за період, і звідки прийшли клієнтки (Instagram, Google Maps…) — відкрити список"><div class="l">Записи</div><div class="v">${vis.length}</div>${(() => {
          const by = {}; vis.forEach((v) => (by[srcOf(v)] = (by[srcOf(v)] || 0) + 1));
          const top = Object.keys(by).sort(srcSort).filter((k) => k !== 'unknown' || Object.keys(by).length === 1).slice(0, 3);
          return `<div class="d mut src-d">${top.map((k) => `<span data-src="${esc(k)}" title="${esc(srcNm(k))}: ${by[k]}">${srcIc(k)} ${by[k]}</span>`).join(' · ') || 'за період'}</div>`; })()}</div>
        <div class="kpi click" data-k="newcl" role="button" tabindex="0" title="Список нових клієнтів за період"><div class="l">Нових клієнтів</div><div class="v">${newCl}</div><div class="d mut">онлайн-записів: ${pct(online, ap.length)}%</div></div>
        <div class="kpi click" data-k="rep" role="button" tabindex="0" title="Клієнти, які вже були раніше й прийшли знову в цьому періоді (перерва до ${BACK_DAYS} днів) — відкрити список"><div class="l">Повторні клієнти</div><div class="v">${ret.rep.length}</div>${delta(ret.rep.length, prevRet.rep.length) || `<div class="d mut">${pct(ret.rep.length, seenCl)}% клієнтів періоду</div>`}</div>
        <div class="kpi click" data-k="back" role="button" tabindex="0" title="Клієнти, які не були понад 3 місяці (${BACK_DAYS}+ днів) і повернулись у цьому періоді — відкрити список"><div class="l">Повернуті клієнти</div><div class="v" style="color:var(--ok)">${ret.back.length}</div><div class="d mut">не були 3+ міс. і прийшли</div></div>
        <a class="kpi click${stale ? ' warn' : ''}" href="#/staff/clients/stale" title="Клієнти, які не були понад ${S().settings.stale_days} днів і не мають запису — відкрити список" style="text-decoration:none"><div class="l">Застарілі клієнти</div><div class="v" style="color:var(--warn)">${stale}</div><div class="d mut">не були ${S().settings.stale_days}+ днів →</div></a>
        <div class="kpi click${ap.length >= 5 && pct(cancel + noshow, ap.length) >= 15 ? ' warn' : ''}" data-k="cancel" role="button" tabindex="0" title="${ap.length >= 5 && pct(cancel + noshow, ap.length) >= 15 ? 'Багато скасувань: 15% і більше від усіх записів. ' : ''}Список скасованих записів і неявок за період"><div class="l">Скасовано / не прийшли</div><div class="v">${cancel} / ${noshow}</div><div class="d mut">${pct(cancel + noshow, ap.length)}% від усіх записів</div></div>
        ${phv ? (() => { const n = phv.filter((g) => g.miss).length; return `<div class="kpi click${n ? ' warn' : ''}" data-k="photo" role="button" tabindex="0" title="Завершені візити без фото «до» чи «після» і причина (крім візитів власниць) — відкрити список"><div class="l">Візити без фото</div><div class="v">${n}</div><div class="d mut">${phv.length ? `з ${phv.length} ${plural(phv.length, 'завершеного', 'завершених', 'завершених')}` : 'ще немає завершених'}</div></div>`; })() : ''}
        <div class="kpi click hide" data-k="nudge" id="k-nudge" role="button" tabindex="0" title="Повідомлення з бота «час оновити» / «знижка» за період і скільки клієнток після них записались (протягом 30 днів) — відкрити список"><div class="l">Повернення через бота</div><div class="v" id="k-nudge-v">—</div><div class="d mut" id="k-nudge-d"></div></div>
        <div class="kpi click" data-k="load" role="button" tabindex="0" title="Завантаженість кожного майстра — у таблиці «Майстри»"><div class="l">Завантаженість майстрів</div><div class="v">${load}%</div><div class="d mut" title="Зайнятий час / робочий час за графіком">${durTxt(busyMin())} з ${durTxt(av.tot)}</div></div>
        ${pics ? `<div class="kpi click" data-k="pics" role="button" tabindex="0" title="Фото до і після за період — оберіть майстра й дивіться його роботи"><div class="l">Фотозвітність</div><div class="v">${pics.length}</div><div class="d mut">${plural(pics.length, 'візит', 'візити', 'візитів')} з фото до / після · за майстрами</div></div>` : ''}
      </div>
      <div class="hint grp-h" data-gr="">Натисніть «Фінанси» або «Клієнти» — відкриються плитки, графіки й таблиці.</div>
      <div class="dgrid">
        <div class="card full" data-gr="fin"><div class="row sp"><h3 style="margin:0">Виторг по ${byMonth ? 'місяцях' : 'днях'}</h3><span class="sm mut">наведіть на стовпчик</span></div>
          <div class="bars">${bars}</div><div class="bars-x">${xl}</div>
          <div class="legend">${byMethod.map((x) => `<span><i style="background:${x.c}"></i>${esc(x.m)}</span>`).join('')}</div></div>
        <div class="card" data-gr="fin"><h3>Гроші за способами оплати</h3>${byMethod.map((x) => `<div class="hbar"><div class="t"><span>${esc(x.m)} <span class="mut">· ${x.n} ${plural(x.n, 'оплата', 'оплати', 'оплат')}</span></span><span>${money(x.sum)} · ${pct(x.sum, rev)}%</span></div>
          <div class="tr"><i style="width:${pct(x.sum, rev)}%;background:${x.c}"></i></div>${tipW[x.m] ? `<div class="xs mut" style="margin-top:4px">+ чайові ${money(tipW[x.m])} = отримано <b>${money(x.sum + tipW[x.m])}</b></div>` : ''}</div>`).join('') || '<div class="empty">Оплат за період немає</div>'}
          ${Object.entries(tipW).filter(([m]) => !byMethod.some((x) => x.m === m)).sort((q, w) => !q[0] - !w[0]).map(([m, v]) => `<div class="row sp sm" style="padding:4px 0"><span>${m ? esc(m) + ' <span class="mut">· лише чайові</span>' : 'Чайові <span class="mut">· спосіб не вказано</span>'}</span><b>${money(v)}</b></div>`).join('')}
          ${exp.length || true ? `<div class="sect"><h3>Витрати: ${money(expSum)} <button class="btn sm" id="d-exp" title="Додати витрату (оренда, реклама…)" style="margin-left:auto">${IC.plus} Витрата</button></h3>
            ${expBars(exp)}${exp.length ? '<div class="sm mut b" style="margin:14px 0 2px">Останні витрати</div>' : ''}
            ${exp.slice(0, 6).map((x) => `<div class="row sp sm" style="padding:4px 0"><span>${esc(fmtDay(x.day, { day: 'numeric', month: 'short' }))} · ${esc(x.category)}${x.note ? ' · <span class="mut">' + esc(x.note) + '</span>' : ''}</span><b>${money(x.amount)}</b></div>`).join('') || '<div class="mut sm">Витрат не внесено</div>'}</div>` : ''}</div>
        <div class="card" data-gr="fin"><h3>Виторг за категоріями</h3>${ctList.map(([c, x], i) => `<div class="hbar click" data-ctg="${esc(c)}" title="Показати завершені візити: ${esc(c)}"><div class="t"><span class="ell">${esc(c)} <span class="mut">· ${x.n} ${plural(x.n, 'оплата', 'оплати', 'оплат')}</span></span><span class="nw">${money(x.r)} · ${pct(x.r, rev)}%</span></div><div class="tr"><i style="width:${(x.r / ctMax) * 100}%;background:${ctColors[i % ctColors.length]}"></i></div></div>`).join('') || '<div class="empty">Оплат за період немає</div>'}</div>
        <div class="card full" data-gr="cl"><h3>Популярні послуги</h3>${svTop.map(([id, x]) => `<div class="hbar"><div class="t"><span class="ell">${esc(Staff.svcById(id)?.name || '—')}</span><span class="nw">${x.n} × · ${money(x.r)}</span></div><div class="tr"><i class="y" style="width:${(x.r / svMax) * 100}%"></i></div></div>`).join('') || '<div class="empty">Немає даних</div>'}</div>
        <div class="card" data-gr="cl"><h3>Записи за днями тижня</h3>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<div class="hbar"><div class="t"><span>${WDL[d]}</span><span>${wd[d]}</span></div><div class="tr"><i style="width:${(wd[d] / wdMax) * 100}%"></i></div></div>`).join('')}
          ${peak ? `<div class="hint">Найпопулярніша година: <b>${pad(peak[0])}:00</b></div>` : ''}</div>
        <div class="card" data-gr="cl"><h3>Корисне</h3><div class="col sm">
          <div>🗓 Записів на майбутнє в періоді: <b>${ap.filter((a) => a.status === 'booked' && Date.parse(a.starts_at) > nowMs()).length}</b> на ${money(ap.filter((a) => a.status === 'booked' && Date.parse(a.starts_at) > nowMs()).reduce((s, a) => s + +a.price, 0))}</div>
          <div>🌐 Онлайн записалися: <b>${online}</b> з ${ap.length} (${pct(online, ap.length)}%)</div>
          <div>🔁 Повторні клієнти: <b>${pct(cls.filter((c) => c.visits >= 2).length, cls.filter((c) => c.visits >= 1).length)}%</b> мають 2+ візити</div>
          <div>🎂 Дні народження цього місяця: <b>${cls.filter((c) => c.birthday && c.birthday.slice(5, 7) === today().slice(5, 7)).length}</b></div>
          <div>⏳ Втрачено через неявки: <b>${money(ap.filter((a) => a.status === 'noshow').reduce((s, a) => s + +a.price, 0))}</b></div></div></div>
        <div class="card full" data-gr="fin cl" id="d-masters"><h3>Майстри</h3><div class="tbl-wrap d-only"><table class="tbl"><thead><tr><th>Майстер</th><th class="r">Візити</th><th class="r">Виторг</th><th class="r">Сер. чек</th><th class="r">Завантаж.</th><th class="r">%</th><th class="r">До виплати</th></tr></thead>
          <tbody>${mrows.map((x) => `<tr class="click" data-st="${x.m.id}" title="Відкрити картку майстра"><td><div class="row" style="gap:8px">${avatar(x.m, 's')}<b>${esc(fullName(x.m))}</b></div></td><td class="r">${x.n}</td><td class="r b">${money(x.r)}</td><td class="r">${money(x.avg)}</td><td class="r">${x.ld}%</td><td class="r">${Staff.payPct(x.m.id)}%</td><td class="r b">${money(x.cm + x.tp)}${x.tp ? `<div class="xs mut" style="font-weight:400">чайові ${money(x.tp)}</div>` : ''}</td></tr>`).join('')}
          <tr><td class="b">Разом</td><td class="r b">${done}</td><td class="r b">${money(rev)}</td><td class="r">${money(avg)}</td><td class="r">${load}%</td><td></td><td class="r b">${money(comm + tipAll)}</td></tr></tbody></table></div>
          <div class="m-list">${mrows.map((x) => `<div class="m-row click" data-st="${x.m.id}" title="Відкрити картку майстра">${avatar(x.m, 's')}<div class="grow"><div class="b ell">${esc(fullName(x.m))}</div>
            <div class="xs mut">${x.n} ${plural(x.n, 'візит', 'візити', 'візитів')} · сер. ${money(x.avg)} · завант. ${x.ld}%</div></div>
            <div class="r"><div class="b">${money(x.r)}</div><div class="xs mut">майстру ${money(x.cm)} (${Staff.payPct(x.m.id)}%)${x.tp ? ` + чайові ${money(x.tp)}` : ''}</div></div></div>`).join('')}
            <div class="m-row"><div class="grow b">Разом · ${done} ${plural(done, 'візит', 'візити', 'візитів')}</div><div class="r"><div class="b">${money(rev)}</div><div class="xs mut">майстрам ${money(comm + tipAll)}</div></div></div></div><div class="hint">Візит — один прихід: кілька послуг клієнтки за день у того самого майстра рахуються разом. Якщо за день вона була у двох майстрів, у «Разом» це один візит.</div></div>
        <div class="card full" data-gr="fin" id="d-txcard"><div class="row sp wrap mb"><h3 style="margin:0">Транзакції (${pays.length})</h3><div class="row wrap" style="gap:6px">
          <div class="chips" id="d-mf"><button class="chip on" data-mf="" title="Усі способи оплати">Усі</button>${byMethod.map((x) => `<button class="chip" data-mf="${esc(x.m)}" title="Лише ${esc(x.m)}">${esc(x.m)}</button>`).join('')}</div>
          <button class="btn sm" id="d-csv" title="Завантажити транзакції таблицею для Excel">⬇ CSV</button></div></div><div class="tbl-wrap d-only" style="max-height:480px;overflow:auto"><table class="tbl" id="d-tx"></table></div><div class="m-list" id="d-txm"></div></div>
      </div>`;
    let mf = '';
    const drawTx = () => {
      const list = pays.filter((p) => !mf || p.method === mf);
      $('#d-tx').innerHTML = `<thead><tr><th>Дата</th><th>Клієнт</th><th>Послуга</th><th>Майстер</th><th>Оплата</th><th class="r">Сума</th><th class="r">Майстру</th></tr></thead><tbody>${list.map((p) => { const a = one(p.appointments);
        return `<tr><td class="nw">${esc(fmtDay(dayOf(p.paid_at), { day: 'numeric', month: 'short' }))}, ${fmtT(p.paid_at)}</td><td>${esc(one(a?.clients)?.name || '')}</td><td>${esc(Staff.svcById(a?.service_id)?.name || '')}</td>
          <td>${esc(Staff.byId(p.staff_id)?.first_name || '')}</td><td><span class="pill g">${esc(p.method)}</span></td><td class="r b">${money(p.amount)}</td><td class="r">${money(p.commission)}${tipBy[p.appointment_id] ? `<div class="xs mut">+ чайові ${money(tipBy[p.appointment_id])}${tipHow[p.appointment_id] ? ' · ' + esc(tipHow[p.appointment_id]) : ''}</div>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" class="mut">Немає транзакцій</td></tr>'}
        <tr><td colspan="5" class="b">Разом</td><td class="r b">${money(list.reduce((a, p) => a + +p.amount, 0))}</td><td class="r b">${money(list.reduce((a, p) => a + +p.commission + (tipBy[p.appointment_id] || 0), 0))}</td></tr></tbody>`;
      $('#d-txm').innerHTML = list.slice(0, 200).map((p) => { const a = one(p.appointments);
        return `<div class="m-row"><div class="grow"><div class="b sm ell">${esc(one(a?.clients)?.name || '')} · ${esc(Staff.byId(p.staff_id)?.first_name || '')}</div>
          <div class="xs mut ell">${esc(fmtDay(dayOf(p.paid_at), { day: 'numeric', month: 'short' }))}, ${fmtT(p.paid_at)} · ${esc(Staff.svcById(a?.service_id)?.name || '')}</div></div>
          <div class="r"><div class="b">${money(p.amount)}</div><span class="pill g" style="font-size:11px">${esc(p.method)}</span></div></div>`; }).join('') +
        (list.length > 200 ? `<div class="hint">Показано 200 з ${list.length} — усі в CSV</div>` : '') +
        `<div class="m-row"><div class="grow b">Разом</div><div class="r b">${money(list.reduce((a, p) => a + +p.amount, 0))}</div></div>`;
    };
    drawTx();
    $$('[data-mf]', body).forEach((b) => (b.onclick = () => { mf = b.dataset.mf; $$('[data-mf]', body).forEach((x) => x.classList.toggle('on', x === b)); drawTx(); }));
    $('#d-csv').onclick = () => {
      const rows = [['Дата', 'Час', 'Клієнт', 'Послуга', 'Майстер', 'Спосіб оплати', 'Сума', 'Майстру', ...(tips ? ['Чайові', 'Спосіб чайових'] : [])]].concat(pays.filter((p) => !mf || p.method === mf).map((p) => { const a = one(p.appointments);
        return [dayOf(p.paid_at), fmtT(p.paid_at), one(a?.clients)?.name || '', Staff.svcById(a?.service_id)?.name || '', fullName(Staff.byId(p.staff_id) || {}), p.method, p.amount, p.commission, ...(tips ? [tipBy[p.appointment_id] || 0, tipHow[p.appointment_id] || ''] : [])]; }));
      const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `nana-transakcii-${st.from}_${st.to}.csv`; a.click();
    };
    $$('[data-st]', body).forEach((r) => (r.onclick = () => go('#/staff/team/' + r.dataset.st)));
    $('#d-exp').onclick = () => expenseSheet(() => dash(main));

    // плитки: відкривають список за період або ведуть до потрібного блоку нижче
    const jump = (id) => { const el = $('#' + id, body); if (!el) return; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); };
    const dt = (iso) => esc(fmtDay(dayOf(iso), { day: 'numeric', month: 'short' }));
    // чим платили: 💵 готівка / 💳 картка, QR, Apple Pay…
    const payPill = (p) => (p?.method ? `<span class="pill g pay-m" title="Спосіб оплати">${/готів|cash/i.test(p.method) ? '💵' : /qr|apple|google|карт|card|термінал|переказ/i.test(p.method) ? '💳' : '💰'} ${esc(p.method)}</span>` : '');
    const apList = (list) => list.map((a) => `<div class="m-row click" data-cl="${a.client_id}" title="Відкрити картку клієнта"><div class="grow"><div class="b sm ell">${esc(one(a.clients)?.name || '—')} · ${esc(Staff.byId(a.staff_id)?.first_name || '')}</div>
        <div class="xs mut ell">${dt(a.starts_at)}, ${fmtT(a.starts_at)} · ${esc(Staff.svcById(a.service_id)?.name || '')}</div></div>
        <div class="r">${payPill(one(a.payments))}<span class="pill ${a.status}">${STATUS[a.status]}</span><div class="sm b" style="margin-top:3px">${money(one(a.payments)?.amount ?? a.price)}</div></div></div>`).join('') || '<div class="empty">Немає записів за цей період</div>';
    // ---- вікна дашборду: свій період — день / тиждень / місяць / від–до ----
    const perOf = (mode, anc) => {
      if (mode === 'day') return { mode, from: anc, to: anc };
      if (mode === 'week') { const f = addDays(anc, 1 - isoDow(anc)); return { mode, from: f, to: addDays(f, 6) }; }
      const [f, t] = monthRange(anc.slice(0, 7)); return { mode: 'month', from: f, to: t };
    };
    const perLabel = (P) => (P.mode === 'day' ? fmtDay(P.from, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
      : P.mode === 'month' ? `${MONTHS[+P.from.slice(5, 7) - 1]} ${P.from.slice(0, 4)}`
      : `${fmtDay(P.from, { day: 'numeric', month: 'short' })} — ${fmtDay(P.to, { day: 'numeric', month: 'short', year: 'numeric' })}`);
    const expPer = { from: st.from, to: st.to, label: perLabel({ ...st, mode: st.mode === 'month' ? 'month' : 'range' }) };
    $$('[data-xc]', body).forEach((el) => (el.onclick = () => expCatSheet(el.dataset.xc, expPer, () => dash(main))));
    function perSheet({ load, after = () => {}, foot = '', all = false }) {   // all — додати «Увесь час»
      let P = st.mode === 'month' ? { mode: 'month', from: st.from, to: st.to } : { mode: 'range', from: st.from, to: st.to }, seq = 0;
      const s = sheet({ title: '…', wide: true, body: `<div id="ps-p"></div><div id="ps-b"></div>`, foot });
      const inNow = () => P.from <= today() && today() <= P.to;
      const drawPer = () => {
        $('#ps-p', s.el).innerHTML = `<div class="chips mb">${[['day', 'День'], ['week', 'Тиждень'], ['month', 'Місяць'], ['range', 'Від–до'], ...(all ? [['all', 'Увесь час']] : [])].map(([k, n]) => `<button class="chip ${P.mode === k ? 'on' : ''}" data-pm2="${k}" title="Показати за період: ${n.toLowerCase()}">${n}</button>`).join('')}</div>`
          + (P.mode === 'all' ? '' : P.mode === 'range' ? `<div class="row wrap mb" style="gap:6px"><input class="inp" type="date" data-pf2 value="${P.from}" style="width:auto;min-height:38px;padding:5px 8px" title="З якої дати"> — <input class="inp" type="date" data-pt2 value="${P.to}" style="width:auto;min-height:38px;padding:5px 8px" title="По яку дату"></div>`
            : `<div class="row wrap mb" style="gap:8px"><button class="btn ico sm" data-sh="-1" title="Попередній період">${IC.back}</button><b style="min-width:160px;text-align:center;text-transform:capitalize">${esc(perLabel(P))}</b><button class="btn ico sm" data-sh="1" title="Наступний період">${IC.fwd}</button>${inNow() ? '' : '<button class="chip" data-now title="Повернутись до поточного дня / тижня / місяця">Сьогодні</button>'}</div>`);
        $$('[data-pm2]', s.el).forEach((x) => (x.onclick = () => { const m = x.dataset.pm2; if (m === P.mode) return; const was = P.mode === 'all' ? perOf('month', today()) : P; P = m === 'all' ? { mode: 'all', from: '2020-01-01', to: today() } : m === 'range' ? { mode: 'range', from: was.from, to: was.to } : perOf(m, inNow() ? today() : P.from); run(); }));
        $$('[data-sh]', s.el).forEach((x) => (x.onclick = () => { const n = +x.dataset.sh; P = perOf(P.mode, P.mode === 'day' ? addDays(P.from, n) : P.mode === 'week' ? addDays(P.from, 7 * n) : shiftMonth(P.from.slice(0, 7), n) + '-01'); run(); }));
        const nb = $('[data-now]', s.el); if (nb) nb.onclick = () => { P = perOf(P.mode, today()); run(); };
        const pf = $('[data-pf2]', s.el), pt = $('[data-pt2]', s.el);
        if (pf) pf.onchange = pt.onchange = () => { if (pf.value && pt.value && pf.value <= pt.value) { P = { mode: 'range', from: pf.value, to: pt.value }; run(); } else if (pf.value > pt.value) toast('Дата «з» має бути раніше за «по»', 'bad'); };
      };
      const run = async () => { drawPer(); const my = ++seq; $('#ps-b', s.el).innerHTML = '<div class="spin"></div>';
        try { const r = await load(P.from, P.to); if (my !== seq || !s.ov.isConnected) return;
          $('.sh-h h2', s.el).textContent = r.title; $('#ps-b', s.el).innerHTML = r.html; after(s, r);
          $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => Staff.clientSheet(x.dataset.cl)));
        } catch (e) { if (my === seq) $('#ps-b', s.el).innerHTML = `<div class="empty">${esc(errMsg(e))}</div>`; } };
      run(); return s;
    }
    const apRange = (from, to, statuses) => { const [f, t] = tsRange(from, to);
      return qAll(() => sb.from('appointments').select('id,visit_id,client_id,staff_id,service_id,starts_at,ends_at,price,status,clients(name),payments(amount,method)').in('status', statuses).gte('starts_at', f).lt('starts_at', t).order('starts_at')); };
    // список записів з категоріями: рядок-фільтр угорі, а в «Усі» — розділи по категоріях з кількістю й сумою
    const catOf = (a) => Staff.svcById(a.service_id)?.category || 'Інше';
    const ord = (c) => Math.min(...S().services.filter((x) => x.category === c).map((x) => +x.sort || 0), 9999);
    const sumP = (l) => l.reduce((t, a) => t + +a.price, 0);
    const catSheet = (titleOf, statuses, start = '') => { let cur = start;
      perSheet({ load: async (from, to) => { const [list, tl] = await Promise.all([apRange(from, to, statuses), tipsLoad(...tsRange(from, to), null, true)]); return { title: titleOf(list), list, tl, html: `<div class="chips scroll mb" id="cs-cats"></div><div id="cs-pay"></div><div id="cs-list"></div>` }; },
        after: (s, r) => { const list = r.list, cats = [...new Set(list.map(catOf))].sort((a, b) => ord(a) - ord(b) || a.localeCompare(b, 'uk'));
          if (cur && !cats.includes(cur)) cur = '';
          const draw = () => {
            $('#cs-cats', s.el).innerHTML = `<button class="chip ${!cur ? 'on' : ''}" data-cc="" title="Усі категорії">Усі <span class="n">${list.length}</span></button>`
              + cats.map((c) => `<button class="chip ${cur === c ? 'on' : ''}" data-cc="${esc(c)}" title="Лише ${esc(c)}">${esc(c)} <span class="n">${list.filter((a) => catOf(a) === c).length}</span></button>`).join('');
            const catBlock = (c) => { const l = list.filter((a) => catOf(a) === c);
              return `<div class="s-cat" style="display:flex;justify-content:space-between"><span>${esc(c)} · ${l.length}</span><span>${money(sumP(l))}</span></div>${apList(l)}`; };
            $('#cs-list', s.el).innerHTML = list.length ? (cur ? catBlock(cur) : cats.map(catBlock).join('')) : apList([]);
            // каса: скільки чим заплатили (для звірки наприкінці дня)
            const shown = (cur ? list.filter((a) => catOf(a) === cur) : list).filter((a) => one(a.payments)), paid = shown.map((a) => one(a.payments)), by = {};
            const tl = (r.tl || []).filter((x) => shown.some((a) => a.id === x.id)), tw = tipWay(tl), tAll = tipOf(tl);
            paid.forEach((p) => (by[p.method] = (by[p.method] || 0) + +p.amount)); Object.keys(tw).forEach((m) => { if (m) by[m] = by[m] || 0; });
            const tot = paid.reduce((t, p) => t + +p.amount, 0);
            $('#cs-pay', s.el).innerHTML = paid.length ? `<div class="pay-sum" title="Скільки отримано кожним способом оплати${cur ? ' — лише ' + esc(cur) : ''}">${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([m, v]) => `<span>${payPill({ method: m }).replace('class="pill g pay-m"', 'class="ps-m"')}<b>${money(v)}</b>${tw[m] ? `<span class="mut">+ чайові ${money(tw[m])} =</span><b>${money(v + tw[m])}</b>` : ''}</span>`).join('')}${tw[''] ? `<span class="mut">Чайові, спосіб не вказано: <b>${money(tw[''])}</b></span>` : ''}<span class="ps-tot">Разом <b>${money(tot)}</b>${tAll ? `<span class="mut">+ чайові ${money(tAll)} =</span><b>${money(tot + tAll)}</b>` : ''}</span></div>` : '';
            $$('[data-cc]', s.el).forEach((b) => (b.onclick = () => { cur = b.dataset.cc; draw(); }));
            $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => Staff.clientSheet(x.dataset.cl)));
          };
          draw(); } }); };
    const doneTitle = (l) => { const v = visN(l); return `Завершені візити: ${v}${v !== l.length ? ` · послуг: ${l.length}` : ''}`; };
    // список повторних / повернутих: попередній візит → візит у періоді
    const clById = Object.fromEntries(cls.map((c) => [c.id, c]));
    const retSheet = (kind) => perSheet({ load: async (from, to) => {
        const h = to <= st.to ? visDays : histDays(await qAll(() => sb.from('appointments').select('client_id,starts_at').eq('status', 'done').lt('starts_at', tsRange(to, to)[1]).order('starts_at')));
        const l = retOf(h, from, to)[kind].sort((a, b) => (a.cur < b.cur ? 1 : -1));
        return { title: `${kind === 'rep' ? 'Повторні' : 'Повернуті'} клієнти: ${l.length}`,
          html: `<div class="hint mb">${kind === 'rep' ? `Були в салоні раніше й прийшли знову в цьому періоді (перерва до ${BACK_DAYS} днів).` : `Не були понад 3 місяці (${BACK_DAYS}+ днів) і повернулися в цьому періоді.`}</div>`
            + (l.map((x) => { const c = clById[x.id] || {};
              return `<div class="m-row click" data-cl="${x.id}" title="Відкрити картку клієнта"><span class="ava s ${kind === 'back' ? 'y' : ''}">${esc((c.name || '?')[0])}</span><div class="grow"><div class="b sm ell">${esc(c.name || '—')}</div>
                <div class="xs mut ell">${esc(fmtPhone(c.phone || ''))} · раніше ${dt(x.prev)} → знову ${dt(x.cur)}</div></div>
                <div class="r sm"><div class="b">${gapTxt(x.gap)}</div><div class="xs mut">${c.visits || 0} ${plural(c.visits || 0, 'візит', 'візити', 'візитів')}</div></div></div>`; }).join('') || `<div class="empty">${kind === 'rep' ? 'Повторних' : 'Повернутих'} клієнтів за цей період немає</div>`) }; } });
    const K = {
      exp: () => expenseSheet(() => dash(main), expPer),
      rev: () => jump('d-txcard'), avg: () => jump('d-masters'), load: () => jump('d-masters'), comm: () => jump('d-masters'),
      done: () => catSheet(doneTitle, ['done']),
      cancel: () => catSheet((l) => `Скасовано / не прийшли: ${l.filter((a) => a.status === 'cancel').length} / ${l.filter((a) => a.status === 'noshow').length}`, ['cancel', 'noshow']),
      newcl: () => perSheet({ load: async (from, to) => { const nc = cls.filter((c) => { const d = dayOf(c.created_at); return d >= from && d <= to; }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
        return { title: `Нові клієнти: ${nc.length}`, html: nc.map((c) => `<div class="m-row click" data-cl="${c.id}" title="Відкрити картку клієнта"><span class="ava s y">${esc(c.name[0] || '?')}</span><div class="grow"><div class="b sm ell">${esc(c.name)}</div>
          <div class="xs mut ell">${esc(fmtPhone(c.phone))} · додано ${dt(c.created_at)}</div></div><div class="r sm">${c.visits} ${plural(c.visits, 'візит', 'візити', 'візитів')}</div></div>`).join('') || '<div class="empty">Нових клієнтів за цей період немає</div>' }; } }),
      rep: () => retSheet('rep'), back: () => retSheet('back'), recs: () => recSheet(),
      disc: () => perSheet({ load: async (from, to) => {
          const l = await discLoad(from, to); if (!l) throw new Error('Спершу потрібне оновлення бази 20');
          const sum = l.reduce((t, x) => t + x.off, 0), per = {};
          l.forEach((x) => { const m = (per[x.staff_id] ||= { n: 0, off: 0 }); m.n++; m.off += x.off; });
          return { title: `Знижки: ${money(sum)} · ${l.length} ${plural(l.length, 'оплата', 'оплати', 'оплат')}`,
            html: (l.length ? `<div class="hint mb">${Object.entries(per).sort((a, b) => b[1].off - a[1].off).map(([id, m]) => `${esc(Staff.byId(id)?.first_name || '—')}: ${m.n} · ${money(m.off)}`).join(' · ')}</div>` : '')
              + (l.map((x) => `<div class="m-row click" data-cl="${x.client_id || ''}" title="Відкрити картку клієнта"><span class="ava s y" style="font-size:10.5px;letter-spacing:-.02em">−${x.pct}%</span>
                <div class="grow"><div class="b ell">${esc(x.client || '—')} · ${esc(Staff.svcById(x.service_id)?.name || '')}</div>
                <div class="xs mut ell">${dt(x.paid_at)} · ${esc(Staff.byId(x.staff_id)?.first_name || '')} · ${esc(x.note || 'без коментаря')}</div></div>
                <div class="r sm"><div class="b">−${money(x.off)}</div><div class="xs mut">оплачено ${money(x.amount)}</div></div></div>`).join('') || '<div class="empty">За цей період знижок не було</div>') };
        }, after: (s) => $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => x.dataset.cl && Staff.clientSheet(x.dataset.cl))) }),
      // фотозвітність: майстриня → її фото до / після за період
      pics: () => { let mid = null, L = [], tok = 0;
        const N = (l) => { const p = l.reduce((t, g) => t + g.rows.length, 0); return `${l.length} ${plural(l.length, 'візит', 'візити', 'візитів')} · ${p} фото`; };
        const draw = async (s) => { const my = ++tok, h = $('#pg', s.el); if (!h) return;
          $('.sh-h h2', s.el).textContent = 'Фотозвітність' + (mid ? ' — ' + (Staff.byId(mid)?.first_name || '') : '');
          if (!mid) {
            const ms = [...Staff.masters()]; L.forEach((g) => { const m = Staff.byId(g.x.staff_id); if (m && !ms.includes(m)) ms.push(m); });
            h.innerHTML = '<div class="hint mb">Оберіть майстра, щоб побачити фото до і після.</div>' + ms.map((m) => { const l = L.filter((g) => g.x.staff_id === m.id);
              return `<div class="m-row click" data-pm="${m.id}" role="button" tabindex="0" title="Показати фото: ${esc(fullName(m))}">${avatar(m, 's')}<div class="grow"><div class="b ell">${esc(fullName(m))}</div><div class="xs mut">${l.length ? N(l) : 'за цей період фото немає'}</div></div><div class="r mut">›</div></div>`; }).join('');
            $$('[data-pm]', h).forEach((x) => { x.onclick = () => { mid = x.dataset.pm; draw(s); $('.sh-b', s.el).scrollTop = 0; }; x.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); x.onclick(); } }; });
            return;
          }
          const l = L.filter((g) => g.x.staff_id === mid);
          h.innerHTML = `<div class="row wrap mb" style="gap:10px"><button class="btn sm" data-pback title="Назад до списку майстрів">${IC.back} Усі майстри</button><span class="sm mut" data-pn>${N(l)}</span></div><div data-pl></div><div data-pm3></div>`;
          $('[data-pback]', h).onclick = () => { mid = null; draw(s); };
          const box = $('[data-pl]', h), more = $('[data-pm3]', h);
          if (!l.length) { box.innerHTML = '<div class="empty">За цей період фото немає. Спробуйте «Увесь час».</div>'; return; }
          const page = async (from) => { const part = l.slice(from, from + 20); more.innerHTML = '<div class="spin"></div>';
            try {
              const days = part.map((g) => dayOf(g.x.starts_at)).sort(), [f, t] = tsRange(days[0], days[days.length - 1]);
              const [, sv] = await Promise.all([Staff.phSign(part.flatMap((g) => g.rows)),
                qAll(() => sb.from('appointments').select('client_id,staff_id,service_id,starts_at').eq('staff_id', mid).in('client_id', [...new Set(part.map((g) => g.x.client_id))]).in('status', ['booked', 'done']).gte('starts_at', f).lt('starts_at', t).order('starts_at'))]);
              if (my !== tok || !s.ov.isConnected) return;
              part.forEach((g) => { const el = document.createElement('div'); el.className = 'ph-v';
                const nm = sv.filter((a) => Staff.phKey(a) === g.k).map((a) => Staff.svcById(a.service_id)?.name).filter(Boolean).join(', ');
                el.innerHTML = `<div class="b sm">${esc(fmtDay(dayOf(g.x.starts_at), { day: 'numeric', month: 'long', year: 'numeric' }))} · <button type="button" class="ph-cl" title="Відкрити картку клієнта">${esc(g.name)}</button></div><div class="xs mut">${esc(nm)}</div><div class="ph-why xs hide" data-ps></div><div data-pb></div>`;
                box.appendChild(el); $('.ph-cl', el).onclick = () => Staff.clientSheet(g.x.client_id);
                const upd = () => { const c = b.has(), m = Staff.phMiss(c), p = $('[data-ps]', el); p.classList.toggle('hide', !m || !g.why); p.textContent = `Без фото ${m}: ${g.why}`;
                  if (!c.before && !c.after) { el.remove(); L.splice(L.indexOf(g), 1); } $('[data-pn]', h).textContent = N(L.filter((y) => y.x.staff_id === mid)); };
                const b = Staff.photoBox($('[data-pb]', el), g.x, g.rows, () => upd(), true); upd(); });
              const left = l.length - from - part.length; more.innerHTML = left > 0 ? `<button class="btn wide mt" data-pmore title="Показати старіші візити">Показати ще (лишилось ${left})</button>` : '';
              if (left > 0) $('[data-pmore]', more).onclick = () => page(from + part.length);
            } catch (e) { if (my !== tok) return; more.innerHTML = `<div class="empty">Фото не завантажились: ${esc(errMsg(e))}<div class="mt"><button class="btn" data-pre title="Спробувати ще раз">Спробувати ще раз</button></div></div>`; $('[data-pre]', more).onclick = () => page(from); } };
          await page(0); };
        return perSheet({ all: true, load: async (from, to) => { tok++; L = await photoAll(from, to); return { title: 'Фотозвітність', html: '<div id="pg"></div>' }; }, after: (s) => { draw(s); } }); },
      photo: () => perSheet({ load: async (from, to) => { const all = await photoVis(from, to), l = all.filter((g) => g.miss);
          return { title: `Візити без фото: ${l.length} з ${all.length}`, html: l.map((g) => `<div class="m-row click" data-cl="${g.a.client_id}" title="Відкрити картку клієнта"><div class="grow"><div class="b sm ell">${esc(one(g.a.clients)?.name || '—')} · ${esc(Staff.byId(g.a.staff_id)?.first_name || '')}</div>
            <div class="xs mut ell">${dt(g.a.starts_at)}, ${fmtT(g.a.starts_at)} · ${esc(g.sv.filter(Boolean).join(', '))}</div><div class="ph-why xs">Без фото ${g.miss}: ${esc(g.why || 'причину не вказано')}</div></div></div>`).join('') || '<div class="empty">За цей період усі завершені візити з фото</div>' }; },
        after: (s) => $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => Staff.clientSheet(x.dataset.cl))) }),
      nudge: () => perSheet({ load: async (from, to) => {
          const { data: r, error } = await sb.rpc('nudge_stats', { p_from: from, p_to: to }); if (error) throw error;
          const KN = { renew: '✨ час оновити', promo: '🎁 знижка', back: '💛 скучили' };
          return { title: `Повідомлення з бота: ${r.sent} · записались ${r.booked}`,
            html: `<div class="hint mb">«Час оновити»: ${r.renew} · зі знижкою: ${r.promo} · «скучили» (без знижки): ${r.back}. Записалась — якщо протягом 30 днів після повідомлення зʼявився новий запис.</div>`
              + (r.list.map((x) => `<div class="m-row click" data-cl="${x.client_id}" title="Відкрити картку клієнта"><span class="ava s ${x.booked_at ? 'y' : ''}">${esc((x.name || '?')[0])}</span>
                <div class="grow"><div class="b ell">${esc(x.name)}</div><div class="xs mut ell">${KN[x.kind] || x.kind} · ${dt(x.sent_at)}</div></div>
                <div class="r sm">${x.booked_at ? `<span style="color:var(--ok)">✓ записалась ${dt(x.booked_at)}</span>` : '<span class="mut">ще ні</span>'}</div></div>`).join('') || '<div class="empty">За цей період повідомлень не було</div>') };
        }, after: (s) => $$('[data-cl]', s.el).forEach((x) => (x.onclick = () => Staff.clientSheet(x.dataset.cl))) }),
      profit: () => perSheet({ foot: `<button class="btn pri" id="pf-exp" title="Додати витрату (оренда, реклама…)">${IC.plus} Витрата</button>`,
        load: async (from, to) => { const [f, t] = tsRange(from, to);
          const [pp, ee] = await Promise.all([qAll(() => sb.from('payments').select('amount,commission').gte('paid_at', f).lt('paid_at', t)), qAll(() => sb.from('expenses').select('*').gte('day', from).lte('day', to).order('day', { ascending: false }))]);
          const r = pp.reduce((x, p) => x + +p.amount, 0), c = pp.reduce((x, p) => x + +p.commission, 0), e = ee.reduce((x, p) => x + +p.amount, 0);
          return { title: 'Прибуток салону', html: `<dl class="kv"><dt>Виторг</dt><dd>${money(r)}</dd><dt>Виплати майстрам</dt><dd>− ${money(c)}</dd><dt>Витрати</dt><dd>− ${money(e)}</dd><dt>Прибуток</dt><dd class="b">${money(r - c - e)}</dd></dl>${tips ? '<div class="hint">Чайові сюди не входять: це гроші майстрів, а не виторг салону.</div>' : ''}
            <h3 class="mt">Витрати (${ee.length})</h3>${ee.map((x) => `<div class="m-row"><div class="grow"><div class="b sm ell">${esc(x.category)}</div><div class="xs mut ell">${dt(x.day)}${x.note ? ' · ' + esc(x.note) : ''}</div></div><div class="r b">${money(x.amount)}</div></div>`).join('') || '<div class="mut sm">Витрат не внесено</div>'}` }; },
        after: (s) => { $('#pf-exp', s.el).onclick = () => { s.close(); expenseSheet(() => dash(main)); }; } }),
    };
    const showGrp = () => { $$('[data-g]', body).forEach((x) => { const on = x.dataset.g === dashGrp; x.classList.toggle('on', on); x.setAttribute('aria-expanded', on); }); $$('[data-gr]', body).forEach((x) => x.classList.toggle('hide', !x.dataset.gr.split(' ').includes(dashGrp))); };
    $$('[data-g]', body).forEach((x) => { x.onclick = () => { dashGrp = dashGrp === x.dataset.g ? '' : x.dataset.g; showGrp(); }; x.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); x.onclick(); } }; }); showGrp();
    $$('[data-ctg]', body).forEach((el) => (el.onclick = () => catSheet(doneTitle, ['done'], el.dataset.ctg)));
    discLoad(st.from, st.to).then((l) => {   // update-20; до оновлення бази плитки немає
      const k = $('#k-disc', body); if (!l || !k) return; k.classList.remove('hide');
      const sum = l.reduce((t, x) => t + x.off, 0);
      $('#k-disc-v', body).textContent = money(sum);
      $('#k-disc-d', body).textContent = l.length ? `${l.length} ${plural(l.length, 'оплата', 'оплати', 'оплат')} · у середньому −${Math.round(l.reduce((t, x) => t + x.pct, 0) / l.length)}%` : 'знижок за період не було'; });
    sb.rpc('nudge_stats', { p_from: st.from, p_to: st.to }).then(({ data: r, error }) => {   // update-17; до оновлення бази плитки немає
      const k = $('#k-nudge', body); if (error || !r || !k) return; k.classList.remove('hide');
      $('#k-nudge-v', body).textContent = r.sent ? `${r.booked} з ${r.sent}` : '0';
      $('#k-nudge-d', body).textContent = r.sent ? `записались після повідомлення · ${pct(r.booked, r.sent)}%` : 'повідомлень за період не було'; });
    $$('[data-k]', body).forEach((el) => { el.onclick = (e) => { const sp = e.target.closest('[data-src]'); if (sp && el.dataset.k === 'recs') return recSheet(sp.dataset.src); K[el.dataset.k](); }; el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); K[el.dataset.k](); } }; });
  }
  /* категорії витрат: список для вибору — тут. Нова категорія зберігається разом із першою витратою і далі є у списку в усіх (expUsed); прибрати чи обʼєднати — «Перейменувати» у вікні категорії (expRename).
     Рахуємо за назвою без різниці між великими й малими літерами: «оренда» і «Оренда» — одна категорія */
  const EXP_CATS = ['Оренда', 'Комунальні та інтернет', 'Обладнання та ремонт', 'Реклама', 'Господарські (кава, вода, прибирання)', 'Друковані матеріали'];   // перелік Наталки, 28.12.2026
  const ctColors = ['#E4EA20', '#8E930C', '#4FB07A', '#5B8DD6', '#C9CE5E', '#E06A5A', '#A98BD4', '#E6A94F'];   // без темно-сірого — у темній темі зливався
  let expUsed = [];
  const expKey = (c) => String(c || '').trim().toLowerCase();
  const expAll = () => [...EXP_CATS, ...expUsed];
  const expName = (c) => expAll().find((x) => expKey(x) === expKey(c)) || String(c || '').trim();
  function expKnow(l) {   // нові назви → у список
    l.forEach((c) => { if (expKey(c) && !expAll().some((x) => expKey(x) === expKey(c))) expUsed.push(String(c).trim()); });
    expUsed.sort((a, b) => a.localeCompare(b, 'uk'));
  }
  function expSet(l) {   // l — категорії всіх витрат
    const u = []; l.forEach((c) => { const k = expKey(c); if (k && ![...EXP_CATS, ...u].some((x) => expKey(x) === k)) u.push(String(c).trim()); });
    expUsed = u.sort((a, b) => a.localeCompare(b, 'uk'));
  }
  const expOpt = (l, v) => l.map((c) => `<option value="${esc(c)}"${c === v ? ' selected' : ''}>${esc(c)}</option>`).join('');
  const expOpts = (v) => `<option value="">Оберіть категорію</option>${expOpt(EXP_CATS, v)}${expUsed.length ? `<optgroup label="Додані категорії">${expOpt(expUsed, v)}</optgroup>` : ''}<option value="+"${v === '+' ? ' selected' : ''}>+ Додати нову категорію</option>`;
  // смужки «скільки на яку категорію», найбільша — вгорі; натиск відкриває витрати цієї категорії
  function expBars(l) {
    const by = {}, all = l.reduce((t, r) => t + +r.amount, 0);
    l.forEach((r) => { const x = (by[expKey(r.category)] ||= { c: expName(r.category), n: 0, sum: 0 }); x.n++; x.sum += +r.amount; });
    const a = Object.entries(by).sort((x, y) => y[1].sum - x[1].sum), max = Math.max(1, ...a.map(([, x]) => x.sum));
    return a.map(([k, x], i) => `<div class="hbar click" data-xc="${esc(k)}" title="Показати витрати: ${esc(x.c)}"><div class="t"><span style="min-width:0">${esc(x.c)} <span class="mut nw">· ${x.n} ${plural(x.n, 'витрата', 'витрати', 'витрат')}</span></span><span class="nw">${money(x.sum)} · ${x.sum && x.sum / all < .005 ? '&lt;1' : Math.round((x.sum / (all || 1)) * 100)}%</span></div><div class="tr"><i style="width:${(x.sum / max) * 100}%;background:${ctColors[i % ctColors.length]}"></i></div></div>`).join('');
  }
  const expLoad = (per) => qAll(() => sb.from('expenses').select('*').gte('day', per.from).lte('day', per.to).order('day', { ascending: false }));
  const expRow = (r, cat = true) => { const d = esc(fmtDay(r.day, { day: 'numeric', month: 'short' })), n = r.note ? esc(r.note) : '';
    return `<div class="m-row click" data-ex="${r.id}" title="Змінити або видалити витрату"><div class="grow"><div class="b sm">${cat ? esc(expName(r.category)) : d}</div><div class="xs mut ell">${cat ? d + (n ? ' · ' + n : '') : n || 'без коментаря'}</div></div><div class="r b">${money(r.amount)} <span class="mut" style="font-weight:500">✎</span></div></div>`; };
  // витрати однієї категорії за період (натиск на смужку)
  function expCatSheet(key, per, done) {
    const s = sheet({ title: esc(expName(key)), body: '<div class="spin"></div>', foot: '<button class="btn" data-rn title="Змінити назву категорії в усіх її витратах">✎ Перейменувати</button><button class="btn" data-x2 title="Закрити вікно">Закрити</button>' }), el = $('.sh-b', s.el);
    $('[data-x2]', s.el).onclick = s.close;
    $('[data-rn]', s.el).onclick = () => expRename(key, (k) => { key = k; load(); done(); });
    const load = async () => { try {
      const l = (await expLoad(per)).filter((r) => expKey(r.category) === key);
      $('.sh-h h2', s.el).textContent = expName(l.length ? l[0].category : key);
      el.innerHTML = `<h3 style="margin-top:0">Разом (${esc(per.label)}): ${money(l.reduce((t, r) => t + +r.amount, 0))}</h3>` + (l.map((r) => expRow(r, false)).join('') + (l.length ? '<div class="hint">Натисніть на витрату, щоб виправити або видалити її.</div>' : '<div class="mut sm">За цей період витрат у цій категорії немає</div>'));
      $$('[data-ex]', el).forEach((n) => (n.onclick = () => expenseSheet(() => { load(); done(); }, per, l.find((r) => r.id === n.dataset.ex))));
    } catch (e) { el.innerHTML = `<div class="mut sm">Список не завантажився: ${esc(errMsg(e))}</div>`; } };
    load();
  }
  // перейменувати категорію одразу в усіх витратах (за весь час); якщо така назва вже є — витрати переходять до неї. Назви з EXP_CATS лишаються у списку вибору
  function expRename(key, after) {
    const s = sheet({ title: 'Перейменувати категорію', body: '<div class="spin"></div>', foot: '<button class="btn" data-x2 title="Закрити без змін">Скасувати</button><button class="btn pri hide" id="er-ok" title="Змінити назву в усіх витратах цієї категорії">Перейменувати</button>' });
    const el = $('.sh-b', s.el), ok = $('#er-ok', s.el);
    $('[data-x2]', s.el).onclick = s.close;
    (async () => { try {
      const all = await qAll(() => sb.from('expenses').select('id,category,amount').order('id')); expSet(all.map((r) => r.category));
      const mine = all.filter((r) => expKey(r.category) === key), old = expName(key), n = mine.length, main = EXP_CATS.includes(old), cnt = `${n} ${plural(n, 'витрата', 'витрати', 'витрат')}`;
      if (!n) { el.innerHTML = '<div class="mut sm">Витрат у цій категорії вже немає.</div>'; return; }
      const near = EXP_CATS.find((c) => c !== old && expKey(c).startsWith(key + ' ')) || '';   // «Комунальні» → одразу пропонуємо «Комунальні та інтернет»
      const rest = (l) => l.filter((c) => c !== old);
      el.innerHTML = `<div>Зараз: <b>${esc(old)}</b> <span class="mut">· ${cnt} на ${money(mine.reduce((t, r) => t + +r.amount, 0))} за весь час</span></div>
        <label class="lb" for="er-c">Нова назва</label><select class="inp" id="er-c" title="Оберіть категорію зі списку або впишіть свою назву"><option value="">Оберіть назву</option><option value="+">✎ Вписати свою назву</option>${expOpt(rest(EXP_CATS), near)}${rest(expUsed).length ? `<optgroup label="Додані категорії">${expOpt(rest(expUsed), near)}</optgroup>` : ''}</select>
        <input class="inp hide" id="er-n" maxlength="40" value="${esc(old)}" aria-label="Нова назва категорії" style="margin-top:8px"><div class="hint" id="er-h"></div>`;
      const c = $('#er-c', el), nm = $('#er-n', el);
      const to = () => { if (c.value !== '+') return c.value; const v = nm.value.trim(); return expKey(v) === key && !main ? v : expName(v); };   // та сама назва іншими літерами («матеріали» → «Матеріали») — теж зміна
      const draw = () => { const t = to(), has = t && expKey(t) !== key && expAll().includes(t);
        $('#er-h', el).textContent = !t || t === old ? 'Назва зміниться в усіх витратах цієї категорії, також за минулі місяці.'
          : has ? `Витрати (${n}) перейдуть у категорію «${t}», суми складуться. Розділити їх потім можна буде лише вручну, по одній.${main ? ` «${old}» лишиться у списку: це основна категорія.` : ''}`
          : `Назва зміниться в усіх витратах цієї категорії, також за минулі місяці.${main ? ` «${old}» теж лишиться у списку: це основна категорія.` : ''}`; };
      c.onchange = () => { const on = c.value === '+'; nm.classList.toggle('hide', !on); if (on) { nm.focus(); nm.select(); } draw(); }; nm.oninput = draw; draw();
      nm.onkeydown = (e) => { if (e.key === 'Enter') ok.click(); };
      ok.classList.remove('hide');
      ok.onclick = (e) => busy(e.currentTarget, async () => {
        const t = to(), raw = [...new Set(mine.map((r) => r.category))].filter((x) => x !== t);
        if (!t) return toast(c.value === '+' ? 'Впишіть нову назву' : 'Оберіть нову назву', 'bad');
        if (!raw.length) return toast('Це та сама назва', 'bad');
        for (const x of raw) { const { error } = await sb.from('expenses').update({ category: t }).eq('category', x); if (error) return toast(errMsg(error), 'bad', 5000); }
        expSet([...all.filter((r) => expKey(r.category) !== key).map((r) => r.category), t]);
        s.close(); toast(`«${old}» → «${t}» · ${cnt}`, 'ok', 5000); after(expKey(t));
      });
    } catch (e) { el.innerHTML = `<div class="mut sm">Не завантажилось: ${esc(errMsg(e))}</div>`; } })();
  }
  // per = { from, to, label } — вікно з плитки «Витрати»: форма + список витрат періоду, після збереження лишається відкритим (можна внести кілька підряд)
  // x — наявна витрата (натиск у списку): те саме вікно, але «Змінити витрату» з кнопкою «Видалити»
  function expenseSheet(done, per = null, x = null) {
    const k = x ? 'ex' : 'e', f = (i) => $(`#${k}-${i}`, s.el), lst = per && !x;
    if (x) expKnow([x.category]);
    const s = sheet({ title: x ? 'Змінити витрату' : lst ? 'Витрати' : 'Нова витрата', body: `<div class="two"><div><label class="lb" for="${k}-d">Дата</label><input class="inp" type="date" id="${k}-d" value="${x ? x.day : today()}"></div>
      <div><label class="lb" for="${k}-a">Сума, ₴</label><input class="inp" type="number" id="${k}-a" min="0" step="1" value="${x ? +x.amount : ''}" autofocus></div></div>
      <div class="row sp" style="align-items:flex-end"><label class="lb" for="${k}-c">Категорія</label><button type="button" class="btn sm" id="${k}-cn" style="margin:8px 0 6px" title="Додати категорію, якої немає у списку">${IC.plus} Нова категорія</button></div><select class="inp" id="${k}-c" title="Оберіть зі списку або додайте нову категорію">${expOpts(x ? expName(x.category) : '')}</select><input class="inp hide" id="${k}-cx" maxlength="40" placeholder="Назва нової категорії" aria-label="Назва нової категорії" style="margin-top:8px"><div class="hint hide" id="${k}-ch">Збережеться разом із витратою і далі буде у списку.</div>
      <label class="lb" for="${k}-n">Коментар</label><input class="inp" id="${k}-n" value="${x ? esc(x.note || '') : ''}">${lst ? '<div class="sect" id="e-l"><div class="spin"></div></div>' : ''}`,
      foot: `${x ? `<button class="btn red" id="ex-del" title="Видалити цю витрату">Видалити</button>` : ''}<button class="btn" data-x2 title="${lst ? 'Закрити вікно' : 'Закрити без збереження'}">${lst ? 'Закрити' : 'Скасувати'}</button><button class="btn pri" id="${k}-ok" title="Зберегти витрату">${lst ? 'Зберегти витрату' : 'Зберегти'}</button>` });
    $('[data-x2]', s.el).onclick = lst ? s.tryClose : s.close;
    const own = () => { const on = f('c').value === '+'; ['cx', 'ch'].forEach((i) => f(i).classList.toggle('hide', !on)); f('cn').style.visibility = on ? 'hidden' : ''; if (!on) f('cx').value = ''; return on; };   // «Нова категорія» → поле для назви
    f('c').onchange = () => { if (own()) f('cx').focus(); };
    f('cn').onclick = () => { f('c').value = '+'; own(); f('cx').focus(); };
    let cq = 0; const cats = () => { const q = ++cq; qAll(() => sb.from('expenses').select('category').order('id')).then((l) => { if (q !== cq) return; expSet(l.map((r) => r.category));
      if ($$('optgroup option', f('c')).map((o) => o.value).join('|') !== expUsed.join('|')) f('c').innerHTML = expOpts(f('c').value); }).catch(() => {}); };   // не завантажилось — лишається той список, що є
    if (!lst) cats();
    const list = async () => { const el = $('#e-l', s.el); if (!el) return; cats();
      try { const l = await expLoad(per);
        el.innerHTML = `<h3>Внесено (${esc(per.label)}): ${money(l.reduce((t, r) => t + +r.amount, 0))}</h3>` + (l.length ? `${expBars(l)}<div class="sm mut b" style="margin:16px 0 2px">Усі витрати</div>` : '') + (l.map((r) => expRow(r)).join('') + (l.length ? '<div class="hint">Натисніть на категорію, щоб побачити її витрати або перейменувати її. Натисніть на витрату, щоб виправити або видалити її.</div>' : '<div class="mut sm">За цей період витрат не внесено</div>'));
        $$('[data-xc]', el).forEach((n) => (n.onclick = () => expCatSheet(n.dataset.xc, per, () => { list(); done(); })));
        $$('[data-ex]', el).forEach((n) => (n.onclick = () => expenseSheet(() => { list(); done(); }, per, l.find((r) => r.id === n.dataset.ex))));
      } catch (e) { el.innerHTML = `<div class="mut sm">Список не завантажився: ${esc(errMsg(e))}</div>`; } };
    if (lst) list();
    const gone = () => { s.close(); toast('Цієї витрати вже немає — її видалили раніше', 'bad', 5000); done(); };
    const dirty = watchDirty(s.el, f('ok'), { sheet: s });
    f('ok').onclick = async (e) => { const ok = await busy(e.currentTarget, async () => {
      const amount = +f('a').value, mine = f('c').value === '+', category = mine ? expName(f('cx').value) : f('c').value;
      if (!(amount > 0)) return toast('Вкажіть суму', 'bad');
      if (!category) return toast(mine ? 'Впишіть назву нової категорії' : 'Оберіть категорію', 'bad');
      const row = { day: f('d').value || (x ? x.day : today()), amount, category, note: f('n').value.trim() || null };
      const far = per && (row.day < per.from || row.day > per.to) ? `. Її дата поза періодом «${per.label}», тому в списку її немає` : '';
      if (x) {
        if (!dirty.isDirty()) return s.close();
        const { data, error } = await sb.from('expenses').update(row).eq('id', x.id).select('id'); if (error) return toast(errMsg(error), 'bad');
        if (!data.length) return gone();
        s.close(); toast(`Витрату змінено · ${money(amount)}` + far, 'ok', far ? 6000 : undefined); done(); return;
      }
      const { error } = await sb.from('expenses').insert({ id: crypto.randomUUID(), ...row });
      if (error) return toast(errMsg(error), 'bad');
      expKnow([category]);
      if (!per) { s.close(); toast('Витрату додано'); done(); return; }
      ['a', 'n'].forEach((i) => (f(i).value = '')); f('c').innerHTML = expOpts(''); own();
      toast(`Витрату додано · ${money(amount)}` + far, 'ok', far ? 6000 : undefined); list(); done(); return true;
    }); if (ok) dirty.reset(); };
    if (x) $('#ex-del', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      if (!(await confirmBox('Видалити цю витрату?', { ok: 'Видалити', danger: true, sub: `${esc(x.category)} · ${esc(fmtDay(x.day, { day: 'numeric', month: 'long' }))} · ${money(x.amount)}. Повернути її не можна, але видалення запишеться в журнал змін.` }))) return;
      const { data, error } = await sb.from('expenses').delete().eq('id', x.id).select('id'); if (error) return toast(errMsg(error), 'bad');
      if (!data.length) return gone();
      s.close(); toast(`Витрату видалено · ${money(x.amount)}`); done();
    });
  }

  /* ================= МІЙ ЗАРОБІТОК ================= */
  async function earn(main) { return earnView(main, S().me, 'earn'); }
  // заробіток однієї людини: свій («Мій заробіток») або співробітника (з «Зарплати», key = 'pay' — за тижнями, з виплатами)
  async function earnView(main, me, key) {
    const own = key === 'earn', st = periodState(key, own ? undefined : 'week');
    const L = own ? { h: 'Мій заробіток', pct: 'Мій відсоток', rev: 'Виторг з моїх послуг', fut: 'для мене', list: 'Мої оплачені візити', th: 'Мені' }
      : { h: 'Заробіток', pct: 'Відсоток', rev: 'Виторг з послуг', fut: 'заробіток', list: 'Оплачені візити', th: 'Заробіток' };
    const pb = periodBar(key, st, () => earnView(main, me, key), { week: !own, day: !own });
    main.innerHTML = `<div class="pg-h">${own ? '' : `<a class="btn ico" href="#/staff/salary" title="Назад до списку «Зарплата»">${IC.back}</a>`}<h1>${own ? L.h : esc(fullName(me))}</h1></div>${pb.html}<div id="e-body"><div class="spin"></div></div>`; pb.bind(main);
    const [f, t] = tsRange(st.from, st.to);
    const [pays, ap, outs, tips] = await Promise.all([
      qAll(() => sb.from('payments').select('appointment_id,amount,method,commission,commission_pct,paid_at,appointments(service_id,client_id,starts_at,clients(name))').eq('staff_id', me.id).gte('paid_at', f).lt('paid_at', t).order('paid_at', { ascending: false })),
      qAll(() => sb.from('appointments').select('status,price,starts_at').eq('staff_id', me.id).gte('starts_at', f).lt('starts_at', t)),
      own ? null : payoutsLoad(st.from, st.to, me.id), tipsLoad(f, t, me.id)]);
    const tp = tipOf(tips), tipBy = tipMap(tips), rev = pays.reduce((a, p) => a + +p.amount, 0), my = pays.reduce((a, p) => a + +p.commission, 0) + tp;   // чайові — повністю
    const fut = ap.filter((a) => a.status === 'booked' && Date.parse(a.starts_at) > nowMs());
    const pctNow = Staff.payPct(me.id);
    const eb = $('#e-body'); if (!eb) return;
    eb.innerHTML = `<div class="kpis">
      <div class="kpi main"><div class="l">${L.h}</div><div class="v">${money(my)}</div>${tp ? `<div class="d" style="color:#E9EBA0">від послуг ${money(my - tp)} + чайові ${money(tp)}</div>` : ''}</div>
      <div class="kpi"><div class="l">${L.pct}</div><div class="v">${num(pctNow)}%</div><div class="d mut">${own ? 'від чеку · встановлює власниця' : `від чеку · змінити — <a href="#/staff/team/${me.id}" title="Картка співробітника">у картці</a>`}</div></div>
      <div class="kpi"><div class="l">${L.rev}</div><div class="v">${money(rev)}</div></div>
      <div class="kpi"><div class="l">Візитів</div><div class="v">${payVis(pays)}</div></div>
      <div class="kpi"><div class="l">Ще заплановано</div><div class="v">${fut.length}</div><div class="d mut">≈ ${money(fut.reduce((s, a) => s + +a.price, 0) * pctNow / 100)} ${L.fut}</div></div></div>
      ${outs ? payoutsCard(outs, my, st) : ''}
      ${(() => { const ct = {}; pays.forEach((p) => { const c = Staff.svcById(one(p.appointments)?.service_id)?.category || 'Інше'; ct[c] = ct[c] || { n: 0, r: 0, m: 0 }; ct[c].n++; ct[c].r += +p.amount; ct[c].m += +p.commission; });
        const l = Object.entries(ct).sort((a, b) => b[1].m - a[1].m), mx = Math.max(1, ...l.map((x) => x[1].m));
        return l.length ? `<div class="card mt"><h3>За категоріями</h3>${l.map(([c, x]) => `<div class="hbar"><div class="t"><span class="ell">${esc(c)} <span class="mut">· ${x.n} ${plural(x.n, 'послуга', 'послуги', 'послуг')} · чеки ${money(x.r)}</span></span><span class="nw b">${money(x.m)}</span></div><div class="tr"><i class="y" style="width:${(x.m / mx) * 100}%"></i></div></div>`).join('')}<div class="hint">Праворуч — заробіток за категорією${tp ? ', без чайових' : ''}.</div></div>` : ''; })()}
      <div class="card mt"><h3>${L.list}</h3>
      <div class="m-list">${pays.map((p) => { const a = one(p.appointments); return `<div class="m-row"><div class="grow"><div class="b sm ell">${esc(Staff.svcById(a?.service_id)?.name || '')}</div><div class="xs mut">${esc(fmtDay(dayOf(p.paid_at), { day: 'numeric', month: 'short' }))} · ${esc(one(a?.clients)?.name || '')} · чек ${money(p.amount)}</div></div><div class="r"><div class="b">${money(p.commission)}</div>${tipBy[p.appointment_id] ? `<div class="xs mut">+ чайові ${money(tipBy[p.appointment_id])}</div>` : ''}</div></div>`; }).join('') || '<div class="mut">Ще немає оплат за цей період</div>'}</div>
      <div class="tbl-wrap d-only"><table class="tbl"><thead><tr><th>Дата</th><th>Клієнт</th><th>Послуга</th><th class="r">Чек</th><th class="r">%</th><th class="r">${L.th}</th>${tp ? '<th class="r">Чайові</th>' : ''}</tr></thead><tbody>
      ${pays.map((p) => { const a = one(p.appointments); return `<tr><td class="nw">${esc(fmtDay(dayOf(p.paid_at), { day: 'numeric', month: 'short' }))}</td><td>${esc(one(a?.clients)?.name || '')}</td><td>${esc(Staff.svcById(a?.service_id)?.name || '')}</td><td class="r">${money(p.amount)}</td><td class="r">${num(p.commission_pct)}%</td><td class="r b">${money(p.commission)}</td>${tp ? `<td class="r b">${tipBy[p.appointment_id] ? money(tipBy[p.appointment_id]) : '<span class="mut">—</span>'}</td>` : ''}</tr>`; }).join('') || '<tr><td colspan="6" class="mut">Ще немає оплат за цей період</td></tr>'}
      </tbody></table></div></div>`;
    const pn = $('#po-new', eb); if (pn) pn.onclick = () => payoutSheet(me, st, my, inside(outs, st), () => earnView(main, me, key));
  }

  /* ================= ЗАРПЛАТА — заробіток кожного співробітника і виплати за день / тиждень / період (лише власниці) ================= */
  // виплати, що перетинаються з періодом; null — якщо база ще без виплат (update-31/32)
  async function payoutsLoad(from, to, staffId) {
    try {
      return await qAll(() => { let q = sb.from('salary_payouts').select('id,staff_id,period_from,period_to,amount,paid_on,note').lte('period_from', to).gte('period_to', from);
        if (staffId) q = q.eq('staff_id', staffId); return q.order('period_from').order('paid_on'); });
    } catch (e) { return null; }
  }
  // «за цей період» — виплати повністю всередині періоду (день у тижні — так, тиждень у дні — ні)
  const inside = (l, st) => (l || []).filter((o) => o.period_from >= st.from && o.period_to <= st.to);
  const around = (l, st) => (l || []).filter((o) => !(o.period_from >= st.from && o.period_to <= st.to));
  // більша виплата, у яку весь обраний період уже входить (напр. день у виплаченому тижні) — щоб не заплатити двічі
  const cover = (l, st) => around(l, st).filter((o) => o.period_from <= st.from && o.period_to >= st.to);
  const sumAmt = (l) => (l || []).reduce((a, o) => a + +o.amount, 0);
  const leftOf = (earned, paid) => Math.max(0, Math.round(earned - paid));
  const perWord = (st) => (st.mode === 'day' ? 'за день' : st.mode === 'week' ? 'за тиждень' : 'за період');
  const outRow = (o, del) => `<div class="m-row"><div class="grow"><div class="b sm">✅ ${money(o.amount)} <span class="mut" style="font-weight:400">· за ${esc(perText(o.period_from, o.period_to))}</span></div>
    <div class="xs mut">видано ${esc(fmtDay(o.paid_on, { day: 'numeric', month: 'long' }))}${o.note ? ' · ' + esc(o.note) : ''}</div></div>${del ? `<button class="btn sm ghost" data-del="${o.id}" title="Прибрати цю позначку (якщо позначили помилково)">Прибрати</button>` : ''}</div>`;
  function payoutsCard(all, earned, st) {
    const outs = inside(all, st), other = around(all, st), cov = cover(all, st), paid = sumAmt(outs), left = cov.length ? 0 : leftOf(earned, paid);
    return `<div class="card mt"><div class="row wrap" style="justify-content:space-between"><h3 style="margin:0">Виплати</h3>
        ${cov.length && !outs.length ? '' : left || !outs.length ? `<button class="btn sm pri" id="po-new" title="Позначити, що зарплату ${perWord(st)} видали">${paid ? 'Доплатити' : 'Виплатити'}</button>` : '<button class="btn sm" id="po-new" title="Подивитися або прибрати позначку">Змінити</button>'}</div>
      ${outs.map((o) => outRow(o)).join('') || `<div class="mut sm mt">Ще немає позначених виплат ${perWord(st)}</div>`}
      ${cov.length ? `<div class="hint">✅ Цей період уже входить у виплату: ${cov.map((o) => `${money(o.amount)} за ${esc(perText(o.period_from, o.period_to))}`).join('; ')}.</div>` : ''}
      ${other.length > cov.length ? `<div class="hint">Є також виплати, що лише частково входять у цей період: ${other.filter((o) => !cov.includes(o)).map((o) => `${money(o.amount)} за ${esc(perText(o.period_from, o.period_to))}`).join('; ')}.</div>` : ''}
      ${cov.length && !outs.length ? '' : `<div class="hint">Виплачено ${money(paid)} із ${money(earned)}${left ? ` · <b>лишилось ${money(left)}</b>` : paid ? ' · усе виплачено' : ''}</div>`}</div>`;
  }
  // позначити виплату за обраний період (день, тиждень чи свої дати) або прибрати позначку
  function payoutSheet(p, st, earned, list, done) {
    const paid = sumAmt(list), left = leftOf(earned, paid), per = perText(st.from, st.to);
    const s = sheet({ title: 'Виплата: ' + esc(fullName(p)), body: `
      <p class="mut sm" style="margin:0 0 10px">За <b>${esc(per)}</b> · заробіток ${money(earned)}${paid ? ` · уже виплачено ${money(paid)}` : ''}</p>
      ${list.map((o) => outRow(o, true)).join('')}
      <div class="two ${list.length ? 'mt' : ''}"><div><label class="lb" for="po-a">${paid ? 'Доплатити' : 'Сума'}, ₴</label><input class="inp" type="number" id="po-a" min="0" step="1" inputmode="decimal" value="${left || ''}" autofocus></div>
      <div><label class="lb" for="po-d">Дата виплати</label><input class="inp" type="date" id="po-d" value="${today()}"></div></div>
      <label class="lb" for="po-n">Коментар</label><input class="inp" id="po-n" maxlength="200" placeholder="Необовʼязково: готівкою, на карту…">`,
      foot: `<button class="btn" data-x2 title="Закрити, нічого не змінюючи">Закрити</button><button class="btn pri" id="po-ok" title="Зберегти: зарплату за ${esc(per)} видали">✅ Позначити виплату</button>` });
    $('[data-x2]', s.el).onclick = s.close;
    $('#po-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const amount = +$('#po-a', s.el).value;
      if (!(amount > 0)) return toast('Вкажіть суму виплати', 'bad');
      const { error } = await sb.from('salary_payouts').insert({ id: crypto.randomUUID(), staff_id: p.id, period_from: st.from, period_to: st.to, amount, paid_on: $('#po-d', s.el).value || today(), note: $('#po-n', s.el).value.trim() || null });
      if (error) return toast(errMsg(error), 'bad');
      s.close(); toast(`Виплату ${money(amount)} позначено`); done();
    });
    $$('[data-del]', s.el).forEach((b) => (b.onclick = async () => {
      const o = list.find((x) => x.id === b.dataset.del); if (!o) return;
      if (!(await confirmBox('Прибрати позначку про виплату?', { ok: 'Прибрати', danger: true, sub: `${esc(fullName(p))}: ${money(o.amount)} за ${esc(perText(o.period_from, o.period_to))}, видано ${esc(fmtDay(o.paid_on, { day: 'numeric', month: 'long' }))}. Запис про виплату зникне (це не повертає гроші).` }))) return;
      const { error } = await sb.from('salary_payouts').delete().eq('id', o.id);
      if (error) return toast(errMsg(error), 'bad');
      s.close(); toast('Позначку прибрано'); done();
    }));
  }
  async function salary(main, arg) {
    if (arg) { const p = Staff.byId(arg); if (p) return earnView(main, p, 'pay'); }
    const st = periodState('pay', 'week');
    const pb = periodBar('pay', st, () => salary(main), { week: true, day: true });
    main.innerHTML = `<div class="pg-h"><h1>Зарплата</h1></div>${pb.html}<div id="sl-body"><div class="spin"></div></div>`; pb.bind(main);
    const [f, t] = tsRange(st.from, st.to);
    const [pays, outs, tips] = await Promise.all([
      qAll(() => sb.from('payments').select('staff_id,amount,commission,appointments(client_id,starts_at)').gte('paid_at', f).lt('paid_at', t)),
      payoutsLoad(st.from, st.to), tipsLoad(f, t)]);
    const body = $('#sl-body'); if (!body) return;
    const by = {}, po = {};
    pays.forEach((p) => { const x = (by[p.staff_id] = by[p.staff_id] || { n: 0, r: 0, c: 0, l: [] }); x.l.push(p); x.r += +p.amount; x.c += +p.commission; });
    Object.entries(by).forEach(([id, x]) => { x.n = payVis(x.l); x.t = tipOf(tips, id); x.c += x.t; });   // чайові — повністю, понад відсоток
    (outs || []).forEach((o) => (po[o.staff_id] = po[o.staff_id] || []).push(o));
    // усі, хто працює, і ті, хто вже не працює, але мав оплати чи виплати за цей період
    const rows = S().staff.filter((p) => p.is_active || by[p.id] || po[p.id]).map((p) => { const x = by[p.id] || { n: 0, r: 0, c: 0, t: 0 }, mine = inside(po[p.id], st), paid = sumAmt(mine), cov = cover(po[p.id], st);
        return { p, ...x, paid, left: cov.length ? 0 : leftOf(x.c, paid), outs: mine, cov, other: around(po[p.id], st).filter((o) => !cov.includes(o)) }; })
      .sort((a, b) => b.c - a.c || b.r - a.r || fullName(a.p).localeCompare(fullName(b.p), 'uk'));
    const tot = rows.reduce((a, x) => ({ n: a.n + x.n, r: a.r + x.r, c: a.c + x.c, t: a.t + x.t, paid: a.paid + x.paid, left: a.left + x.left }), { n: 0, r: 0, c: 0, t: 0, paid: 0, left: 0 });
    const status = (x) => {
      if (!outs) return '';
      let h = '';
      if (x.cov.length && !x.paid) h = `<span class="pill done" title="Цей період уже входить у більшу виплату — окремо платити не треба">✅ у виплаті за ${esc(perText(x.cov[0].period_from, x.cov[0].period_to))}</span>`;
      else if (x.paid && !x.left) h = `<span class="pill done" data-po="${x.p.id}" role="button" tabindex="0" title="Подивитися або прибрати позначку">✅ виплачено</span>`;
      else if (x.paid) h = `<span class="pill w" data-po="${x.p.id}" role="button" tabindex="0" title="Доплатити або подивитися виплати">виплачено ${money(x.paid)} · лишилось ${money(x.left)}</span>`;
      else if (x.c > 0) h = `<button class="btn sm pri" data-po="${x.p.id}" title="Позначити, що зарплату ${perWord(st)} видали">Виплатити</button>`;
      if (x.other.length) h += `<span class="xs mut" title="Ця виплата лише частково входить в обраний період">є виплата за ${esc(x.other.map((o) => perText(o.period_from, o.period_to)).join(', '))}</span>`;
      return h;
    };
    body.innerHTML = `<div class="kpis">
        <div class="kpi main"><div class="l">Заробили ${perWord(st)}</div><div class="v">${money(tot.c)}</div>${tot.t ? `<div class="d" style="color:#E9EBA0">від послуг ${money(tot.c - tot.t)} + чайові ${money(tot.t)}</div>` : ''}</div>
        ${outs ? `<div class="kpi"><div class="l">Виплачено</div><div class="v">${money(tot.paid)}</div></div>
        <div class="kpi${tot.left ? ' warn' : ''}"><div class="l">Залишилось виплатити</div><div class="v">${money(tot.left)}</div></div>` : ''}
        <div class="kpi"><div class="l">Виторг з послуг</div><div class="v">${money(tot.r)}</div><div class="d mut">${pays.length} ${plural(pays.length, 'оплата', 'оплати', 'оплат')}</div></div></div>
      ${outs ? '' : '<div class="card mt sm">Щоб позначати виплати, потрібне оновлення бази.</div>'}
      <h3 class="mt">Співробітники</h3>
      ${rows.map((x) => { const pct = Staff.payPct(x.p.id);
        return `<div class="list-row ${x.p.is_active ? '' : 'off'}" data-go="#/staff/salary/${x.p.id}" role="link" tabindex="0" title="Відкрити заробіток і виплати: ${esc(fullName(x.p))}">${avatar(x.p, 's')}
          <div class="grow" style="min-width:0"><div class="nm ell">${esc(fullName(x.p))}${x.p.is_active ? '' : ' <span class="pill cancel">не працює</span>'}</div>
          <div class="sub">${ROLE[x.p.role] || ''}${pct || x.p.is_bookable ? ' · ' + num(pct) + '%' : ''} · ${x.n} ${plural(x.n, 'візит', 'візити', 'візитів')}${x.n ? ' · чеки ' + money(x.r) : ''}${x.t ? ' · чайові ' + money(x.t) : ''}</div></div>
          <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:5px"><div class="b nw">${money(x.c)}</div>${status(x)}</div></div>`; }).join('') || '<div class="card mut">Немає співробітників</div>'}
      <div class="hint">Заробіток — відсоток від кожної оплати${tips ? ' і всі чайові' : ''} ${perWord(st)}, як «До виплати майстрам» у Дашборді. «Виплатити» — позначити, що зарплату ${perWord(st)} видали: можна за день, за тиждень або за свої дати. Натисніть на людину, щоб побачити всі її оплати й виплати.</div>`;
    $$('[data-go]', body).forEach((el) => {
      const go = () => (location.hash = el.dataset.go);
      el.onclick = (e) => { if (!e.target.closest('[data-po]')) go(); };
      el.onkeydown = (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } };
    });
    $$('[data-po]', body).forEach((b) => {
      const open = (e) => { e.stopPropagation(); e.preventDefault(); const x = rows.find((r) => r.p.id === b.dataset.po); if (x) payoutSheet(x.p, st, x.c, x.outs, () => salary(main)); };
      b.onclick = open; b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); };
    });
  }

  /* ================= ЗАВДАННЯ — завдання й нагадування: хто відповідає, до коли, «виконано»; бот нагадує (update-42) ================= */
  const tkMine = (t) => t.task_people.find((p) => p.staff_id === S().me.id);
  const tkCan = (t) => t.created_by === S().me.id || (isBoss() && !t.personal);   // змінити, видалити, позначити за іншу
  const tkName = (id) => { const p = Staff.byId(id); return p ? p.first_name : 'Видалена'; };
  const tkLate = (t) => !!t.day && (t.day < today() || (t.day === today() && !!t.at_time && kDate(t.day, toMin(t.at_time)).getTime() < nowMs()));
  const tkWhen = (t) => (t.day ? relDay(t.day) + (t.at_time ? ` о ${t.at_time.slice(0, 5)}` : '') : 'без дати');
  const tkLow = (s) => s.charAt(0).toLowerCase() + s.slice(1);   // «Завтра» → «завтра» посеред речення
  // чи не вистачає фото результату від цієї відповідальної (update-46); на того, хто поставив завдання, вимога не діє
  const tkNeed = (t, p) => { if (!t.need_photo || p.staff_id === t.created_by || !tkMax()) return false; const u = Staff.byId(p.staff_id)?.user_id; return !u || !tkPhOf(t, p).length; };
  // фото цієї відповідальної; після «Відхилити» — лише нові (час — у назві файлу, 2 хв запасу на різницю годинників; остаточно вирішує база)
  const tkPhOf = (t, p) => { const u = Staff.byId(p.staff_id)?.user_id, from = p.returned_at ? Date.parse(p.returned_at) - 12e4 : 0; return u ? (t.photos || []).filter((x) => x.startsWith(u + '/') && (!from || parseInt(x.split('/')[1], 10) > from)) : []; };
  // перевірка виконання (update-47): виконано, але ще не прийнято; приймає або відхиляє лише той, хто поставив
  const tkWait = (p) => !!p.done_at && p.checked_at === null;
  const tkJudge = (t, p) => tkWait(p) && t.created_by === S().me.id;
  const tkAt = (iso) => `${esc(tkLow(relDay(dayOf(iso))))}, ${fmtT(iso)}`;
  const TK_PH = '📸 Спершу додайте фото результату';
  const tkErr = (e) => (/PGRST20[25]|task_|tasks/.test(`${e.code} ${e.message}`) && /find|exist/i.test(e.message) ? 'Спершу потрібне оновлення бази' : errMsg(e));
  async function tkLoad() {   // усі невиконані + виконані за 30 днів
    const l = await qAll(() => sb.from('tasks').select('*,task_people(*)')
      .or(`done_at.is.null,done_at.gte.${kDate(addDays(today(), -30), 0).toISOString()}`).order('created_at').order('id'));
    const nm = (p) => Staff.S.staff.findIndex((s) => s.id === p.staff_id);
    l.forEach((t) => t.task_people.sort((a, b) => nm(a) - nm(b)));
    // «Переглянути як …»: показуємо лише те, що бачить ця співробітниця
    return isBoss() ? l : l.filter((t) => tkMine(t) || t.created_by === S().me.id);
  }
  async function tasks(main) {
    const boss = isBoss(), me = S().me;
    main.innerHTML = `<div class="pg-h"><h1>Завдання</h1><button class="btn pri" id="tk-new" title="${boss ? 'Поставити завдання або нагадування собі чи іншим' : 'Додати нагадування собі'}">${IC.plus} ${boss ? 'Завдання' : 'Нагадування'}</button></div><div id="tk-body"><div class="spin"></div></div>`;
    const again = () => { Staff.taskBadge(); if (main.isConnected && $('#tk-body', main)) draw(); };
    $('#tk-new', main).onclick = () => taskSheet(null, again);
    async function draw() {
      const body = $('#tk-body', main); let all;
      try { all = await tkLoad(); } catch (e) { body.innerHTML = `<div class="card empty">${esc(tkErr(e))}</div>`; return; }
      if (!body.isConnected) return;
      // чиї завдання: усі / мої / однієї людини (лише власниця й адмін); інші бачать свої
      const ppl = S().staff.filter((p) => p.id !== me.id && all.some((t) => t.task_people.some((x) => x.staff_id === p.id)));
      let who = boss ? ls.get('tk.who', 'all') : me.id; if (who !== 'all' && who !== me.id && !ppl.some((p) => p.id === who)) who = boss ? 'all' : me.id;
      const pOf = (t) => (who === 'all' ? null : t.task_people.find((p) => p.staff_id === who));
      const toChk = (t) => t.created_by === me.id && t.task_people.some(tkWait);   // чекають мого «Прийняти»
      const onChk = (t) => (pOf(t) ? tkWait(pOf(t)) : !t.done_at && t.task_people.every((p) => p.done_at));   // виконано, перевіряє хтось інший
      const isDone = (t) => (who === 'all' ? !!t.done_at : !!pOf(t)?.done_at && !tkWait(pOf(t)));
      const list = all.filter((t) => who === 'all' || pOf(t) || (who === me.id && toChk(t)));
      const openN = (id) => all.filter((t) => (id === 'all' ? !t.done_at : t.task_people.some((p) => p.staff_id === id && !p.done_at) || (id === me.id && toChk(t)))).length;
      const key = (t) => (t.day || '9999') + (t.at_time || '99');
      const open = list.filter((t) => !isDone(t)).sort((a, b) => key(a).localeCompare(key(b))), done = list.filter(isDone)
        .sort((a, b) => String(pOf(b)?.done_at || b.done_at).localeCompare(String(pOf(a)?.done_at || a.done_at)));
      const work = open.filter((t) => !toChk(t) && !onChk(t));
      const G = [['Перевірити', open.filter(toChk)], ['Прострочені', work.filter(tkLate)], ['Сьогодні', work.filter((t) => t.day === today() && !tkLate(t))], ['Далі', work.filter((t) => t.day > today())], ['Без дати', work.filter((t) => !t.day)], ['На перевірці', open.filter((t) => !toChk(t) && onChk(t))]].filter((g) => g[1].length);
      const row = (t) => {
        // кружечок: своє завдання або єдиної відповідальної; коли відповідальних кілька — стан кожної у вікні завдання
        const my = tkMine(t), p = pOf(t) || my || (t.task_people.length === 1 ? t.task_people[0] : null), d = p ? !!p.done_at : !!t.done_at;
        const jd = t.task_people.filter((x) => tkJudge(t, x)), w8 = jd.length > 0 || (p ? tkWait(p) : onChk(t));
        // прийняте повертає лише той, хто поставив; те, що чекає перевірки, — кнопками «Прийняти» / «Відхилити»
        const can = p && !jd.length && !(d && !w8 && 'checked_at' in p && t.created_by !== me.id) && (p === my || (tkCan(t) && !w8));
        const back = t.task_people.filter((x) => !x.done_at && x.returned_at);
        const many = t.task_people.length > 1, onlyMe = !many && my;
        const names = t.task_people.map((x) => `<span class="${x.done_at && !tkWait(x) ? 'ok' : ''}">${tkWait(x) ? '⏳ ' : x.done_at ? '✓ ' : ''}${esc(x.staff_id === me.id ? 'Я' : tkName(x.staff_id))}</span>`).join(', ');
        return `<div class="list-row tk ${isDone(t) ? 'off' : ''}" data-t="${t.id}" role="button" tabindex="0" title="${tkCan(t) ? 'Відкрити, змінити або видалити' : 'Відкрити завдання'}">
          <button type="button" class="tk-c ${w8 ? 'wait' : d ? 'on' : ''}" ${can ? `data-p="${p.id}" data-d="${d ? 1 : 0}"` : 'data-open'} aria-label="${!can ? 'Відкрити завдання' : d ? 'Повернути в роботу' : 'Позначити виконаним'}" title="${can ? (d ? 'Повернути в роботу' : 'Позначити виконаним') + (p === my ? '' : ' за: ' + esc(tkName(p.staff_id))) : w8 ? 'Чекає перевірки' : d ? 'Прийнято' : 'Хто вже виконав'}">${d || w8 ? '✓' : !p && many ? t.task_people.filter((x) => x.done_at).length + '/' + t.task_people.length : ''}</button>
          <div class="grow"><div class="nm">${esc(t.title)}</div>${t.note ? `<div class="sub ell">💬 ${esc(t.note)}</div>` : ''}
            <div class="sub tk-m"><span class="${!isDone(t) && tkLate(t) ? 'late' : ''}">🗓 ${esc(tkWhen(t))}</span>${boss && !(onlyMe && who === me.id) ? `<span>👤 ${names}</span>` : many ? `<span>👤 ${names}</span>` : ''}${t.created_by && t.created_by !== me.id ? `<span>✍️ ${esc(tkName(t.created_by))}</span>` : ''}${t.photos?.length ? `<span title="Фото до завдання">📷 ${t.photos.length}</span>` : ''}${!isDone(t) && t.task_people.some((x) => !x.done_at && tkNeed(t, x)) ? '<span title="Без фото результату завдання не закрити">📸 потрібне фото</span>' : ''}${w8 && !jd.length ? '<span title="Виконано — чекає, поки перевірять">⏳ на перевірці</span>' : ''}</div>
            ${back.map((x) => `<div class="sub tk-bk">↩️ ${x === my ? 'Повернуто' : esc(tkName(x.staff_id)) + ': повернуто'}${x.returned_note ? ' — ' + esc(x.returned_note) : ''}</div>`).join('')}
            ${jd.map((x) => `<div class="tk-rv"><span><b>${esc(tkName(x.staff_id))}</b> — виконано ${tkAt(x.done_at)}</span>${tkBtns(x)}</div>`).join('')}</div></div>`; };
      const showDone = !!S().tkDone;
      body.innerHTML = (boss ? `<div class="chips scroll mb" id="tk-who">${[['all', 'Усі'], [me.id, 'Мої']].concat(ppl.map((p) => [p.id, p.first_name])).map(([k, n]) => `<button class="chip ${who === k ? 'on' : ''}" data-w="${k}" title="${k === 'all' ? 'Завдання всіх' : k === me.id ? 'Лише мої завдання' : 'Лише завдання: ' + esc(n)}">${esc(n)}${openN(k) ? ` <span class="n">${openN(k)}</span>` : ''}</button>`).join('')}</div>` : '')
        + (G.map(([n, l]) => `<h3 class="tk-h ${n === 'Прострочені' ? 'late' : ''}">${n} <span class="mut sm">${l.length}</span></h3>${l.map(row).join('')}`).join('')
          || `<div class="card empty"><div class="big">✅</div>${done.length ? 'Усе виконано' : 'Завдань поки немає'}<div class="sm mt">${boss ? 'Натисніть «+ Завдання»: оберіть, хто відповідає і до коли. Бот напише й нагадає.' : 'Тут будуть завдання від власниці. Собі можна додати нагадування — бот напише одразу й нагадає в потрібний час.'}</div></div>`)
        + (done.length ? `<button class="btn sm mt" id="tk-dn" aria-expanded="${showDone}" title="Виконані за останні 30 днів">${showDone ? 'Сховати' : 'Показати'} виконані · ${done.length}</button><div id="tk-dl" class="mt" ${showDone ? '' : 'hidden'}>${done.map(row).join('')}</div>` : '');
      $$('[data-w]', body).forEach((b) => (b.onclick = () => { ls.set('tk.who', b.dataset.w); draw(); }));
      const dn = $('#tk-dn', body); if (dn) dn.onclick = () => { S().tkDone = !showDone; draw(); };
      $$('.tk', body).forEach((el) => {
        const t = all.find((x) => x.id === el.dataset.t), opn = () => (tkCan(t) ? taskSheet(t, again) : taskView(t, again));
        el.onclick = opn; el.onkeydown = (e) => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); opn(); } };
        tkBind(el, t, again);
        const c = $('.tk-c[data-p]', el); if (c) c.onclick = async (e) => { e.stopPropagation(); if (c.disabled) return; const p = t.task_people.find((x) => x.id === c.dataset.p), dn = c.dataset.d !== '1';
          if (!dn && p !== tkMine(t) && 'checked_at' in p) return tkCheck(t, p, false, again);   // повернути чуже — з поясненням
          if (dn && p === tkMine(t) && tkNeed(t, p)) { taskView(t, again); return toast(TK_PH, '', 4000); }   // одразу туди, де його додати
          c.disabled = true; if (await tkMark(t, p, dn)) again(); else c.disabled = false; };
      });
    }
    await draw();
  }
  async function tkMark(t, p, done) {
    if (done && tkNeed(t, p)) {
      if (p.staff_id === S().me.id) { toast(TK_PH, 'bad', 5000); return false; }
      if (!(await confirmBox('Закрити без фото результату?', { ok: 'Закрити без фото', sub: `${esc(tkName(p.staff_id))}: фото результату ще немає.` }))) return false;
    }
    const { error } = await sb.rpc('task_done', { p_person: p.id, p_done: done });
    if (error) { toast(tkErr(error), 'bad', 5000); return false; }
    p.done_at = done ? new Date(nowMs()).toISOString() : null;
    if ('checked_at' in p) p.checked_at = done && (t.created_by === S().me.id || t.created_by === p.staff_id || !Staff.byId(t.created_by)?.is_active) ? p.done_at : null;   // як у базі: чия робота йде на перевірку
    toast(!done ? 'Повернуто в роботу' : tkWait(p) ? 'Виконано 💛 Чекає перевірки' : 'Виконано 💛'); return true;
  }
  // «Прийняти» / «Відхилити»: кнопки біля кожної, хто виконала
  const tkBtns = (p) => `<span class="tk-rb"><button type="button" class="btn sm okb" data-ok="${p.id}" title="Роботу зроблено — закрити завдання">👍 Прийняти</button><button type="button" class="btn sm" data-no="${p.id}" title="Повернути на доопрацювання">↩️ Відхилити</button></span>`;
  function tkBind(el, t, done) {
    $$('[data-ok],[data-no]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const ok = 'ok' in b.dataset, p = t.task_people.find((x) => x.id === (ok ? b.dataset.ok : b.dataset.no));
      return ok ? busy(b, () => tkCheck(t, p, true, done)) : tkCheck(t, p, false, done); }));
  }
  async function tkCheck(t, p, ok, done) {
    const nm = tkName(p.staff_id);
    const go = async (note) => { const { error } = await sb.rpc('task_check', { p_person: p.id, p_ok: ok, p_note: note }); if (error) { toast(tkErr(error), 'bad', 5000); return false; }
      const now = new Date(nowMs()).toISOString(); Object.assign(p, ok ? { checked_at: now } : { done_at: null, checked_at: null, returned_at: now, returned_note: note });
      toast(ok ? `Прийнято: ${nm} 💛` : `Повернуто: ${nm}`); done(); return true; };
    if (ok) return go(null);
    const s = sheet({ title: 'Відхилити виконання', body: `<p class="mut" style="margin:0">«${esc(t.title)}» повернеться в роботу. ${esc(nm)}: бот напише одразу.</p><label class="lb" for="tk-why">Що треба доробити <span class="mut sm">(необовʼязково)</span></label><textarea class="inp" id="tk-why" maxlength="500" placeholder="Наприклад, протерти ще нижню полицю" autofocus></textarea>`,
      foot: '<button class="btn" data-c title="Нічого не змінювати">Скасувати</button><button class="btn red" data-o title="Повернути завдання на доопрацювання">↩️ Відхилити</button>' });
    $('[data-c]', s.el).onclick = () => s.close();
    $('[data-o]', s.el).onclick = (e) => busy(e.currentTarget, async () => { if (await go($('#tk-why', s.el).value.trim() || null)) s.close(); });
  }
  // фото завдання (update-45): закрите сховище tasks, відкриваються за тимчасовим посиланням. settings.task_photos — скільки можна додати разом.
  // Додають і той, хто поставив завдання, і відповідальна; шлях — <user_id того, хто додав>/<час>-<код>.jpg
  const tkMax = () => +(S().settings?.task_photos ?? 0);
  const tkMyPh = (path) => String(path || '').startsWith(S().me.user_id + '/');
  const tkPhBy = (path) => { const p = S().staff.find((x) => x.user_id && String(path || '').startsWith(x.user_id + '/')); return p ? p.first_name : ''; };
  // мініатюри. onChange — вікно зміни завдання: нові фото лише готуються й зберігаються разом із завданням (можна прибрати будь-яке);
  // live = { t, done } — вікно відповідальної: фото зберігається одразу, прибрати можна лише своє; без обох — тільки перегляд
  function tkPhotos(host, paths, { onChange = null, live = null } = {}) {
    const l = (paths || []).map((path) => ({ path })); let load = 0;
    const canDel = (x) => !!onChange || (!!live && tkMyPh(x.path));
    const cap = () => (live?.t.need_photo && !l.some((x) => tkMyPh(x.path)) ? Math.max(tkMax(), l.length + 1) : tkMax());   // обовʼязкове фото результату — і понад ліміт
    const open = (x) => { const L = l.filter((y) => y.url), del = canDel(x) ? { label: '🗑 Прибрати фото', title: 'Прибрати це фото із завдання', danger: true, fn: (n) => drop(L[n]) } : null;
      lightbox(L.map((y) => y.url), L.indexOf(x), { captions: L.map((y) => (y.path ? tkPhBy(y.path) : S().me.first_name)), action: del }); };
    const drop = async (x) => {
      if (!canDel(x)) return toast('Прибрати можна лише своє фото', 'bad');
      if (live) { if (!(await confirmBox('Прибрати це фото?', { ok: 'Прибрати', danger: true, sub: 'Повернути його не можна.' }))) return;
        const { data, error } = await sb.rpc('task_photo', { p_id: live.t.id, p_drop: [x.path] }); if (error) return toast(tkErr(error), 'bad', 5000);
        live.t.photos = data; tkDrop([x.path]); toast('Фото прибрано'); }
      l.splice(l.indexOf(x), 1); draw(); onChange?.(); live?.done(); };
    const draw = () => {
      host.innerHTML = l.map((x, i) => (x.url ? `<button type="button" class="ph2-i" data-i="${i}" title="${canDel(x) ? 'Відкрити або прибрати фото' : 'Відкрити на весь екран'}"><img src="${esc(x.url)}" alt="Фото ${i + 1} до завдання"></button>`
        : `<span class="ph2-i ph2-w">${x.bad ? '<span class="xs mut">не відкрилось</span>' : '<i class="spin"></i>'}</span>`)).join('') + '<span class="ph2-i ph2-w"><i class="spin"></i></span>'.repeat(load)
        + ((onChange || live) && l.length + load < cap() ? '<label class="ph2-i ph2-add" title="Зробити фото або вибрати з галереї"><input type="file" accept="image/*" multiple hidden><b>📷</b><span>Додати</span></label>' : '');
      $$('[data-i]', host).forEach((b) => (b.onclick = () => open(l[+b.dataset.i])));
      const inp = $('input', host); if (inp) inp.onchange = () => add([...inp.files]);
    };
    const add = async (all) => {
      const fs = all.slice(0, Math.max(0, cap() - l.length - load)); if (fs.length < all.length) toast(`До завдання можна додати не більше ${tkMax()} фото`, '', 4000);
      load += fs.length; draw(); let ok = 0;
      for (const f of fs) {
        const blob = await resizeImg(f, 1600).catch(() => null), x = blob && { blob, url: URL.createObjectURL(blob) };
        if (!x) toast('Цей файл не схожий на фото', 'bad', 5000);
        else if (!live) l.push(x);
        else { let up = null;
          try { up = await tkUpload([x]); const { data, error } = await sb.rpc('task_photo', { p_id: live.t.id, p_add: up.added }); if (error) throw error;
            live.t.photos = data; l.push({ path: up.added[0], url: x.url }); ok++; }
          catch (e) { tkDrop(up?.added); toast('Фото не збережено: ' + tkErr(e), 'bad', 6000); } }
        load--; draw(); onChange?.(); }
      if (live && ok) { toast(ok > 1 ? 'Фото додано: ' + ok : 'Фото додано'); live.done(); }
    };
    draw();
    if (l.length) sb.storage.from('tasks').createSignedUrls(l.map((x) => x.path), 3600).then(({ data }) => { l.forEach((x) => { if (x.path && !x.url) { x.url = data?.find((y) => y.path === x.path)?.signedUrl || ''; x.bad = !x.url; } }); draw(); });
    return { list: () => l, busy: () => load > 0 };
  }
  // нові фото → у сховище (папка того, хто додає); повертає їхні шляхи — щоб записати в завдання або прибрати, якщо не збереглося
  async function tkUpload(list) {
    const nw = list.filter((x) => x.blob); if (!nw.length) return { added: [] };
    const { data: { session } } = await sb.auth.getSession(), st = sb.storage.from('tasks'), P = nw.map(() => `${session?.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`);
    const r = await Promise.all(nw.map((x, i) => st.upload(P[i], x.blob, { contentType: 'image/jpeg' }).catch((error) => ({ error })))), added = P.filter((x, i) => !r[i].error), bad = r.find((x) => x.error);
    if (bad) { tkDrop(added); throw bad.error; }
    return { added };
  }
  const tkDrop = (paths) => { if (paths?.length) sb.storage.from('tasks').remove(paths).catch(() => {}); };   // файли, які вже не належать жодному завданню
  // завдання від власниці очима відповідальної: прочитати й позначити
  function taskView(t, done) {
    const my = tkMine(t), oth = t.task_people.filter((p) => p !== my), add = !!my && tkMax() > 0 && !S().viewAs, must = !!my && !!t.need_photo && my.staff_id !== t.created_by && tkMax() > 0; let ph = null;
    const s = sheet({ title: 'Завдання', body: `<div class="tk-tt">${esc(t.title)}</div>${t.note ? `<p class="tk-note">${esc(t.note)}</p>` : ''}${my && !my.done_at && my.returned_at ? `<div class="tk-back"><b>↩️ Повернуто на доопрацювання</b>${my.returned_note ? `<div>${esc(my.returned_note)}</div>` : ''}</div>` : ''}${my && t.created_by && t.created_by !== my.staff_id && my.checked_at !== undefined && my.done_at ? `<div class="hint tk-st1">${tkWait(my) ? `⏳ Виконано ${tkAt(my.done_at)}. Перевіряє: ${esc(tkName(t.created_by))}.` : '👍 Прийнято'}</div>` : ''}
      <dl class="kv mt"><dt>Термін</dt><dd>${esc(tkWhen(t))}</dd>${t.created_by ? `<dt>Від кого</dt><dd>${esc(tkName(t.created_by))}</dd>` : ''}${oth.length ? `<dt>Разом із</dt><dd>${oth.map((p) => esc(tkName(p.staff_id)) + (tkWait(p) ? ' ⏳' : p.done_at ? ' ✓' : '')).join(', ')}</dd>` : ''}</dl>${t.photos?.length || add ? `<label class="lb">Фото${add && !must ? ' <span class="mut sm">(необовʼязково)</span>' : ''}</label><div class="ph2-g" id="tk-f"></div>${must ? `<div class="hint tk-w" id="tk-nh">📸 Щоб закрити завдання, додайте ${my.returned_at ? 'нове ' : ''}фото результату.</div>` : ''}` : ''}`,
      foot: `<button class="btn" data-c title="Закрити вікно">Закрити</button>${my && !(my.done_at && my.checked_at && t.created_by !== my.staff_id) ? `<button class="btn ${my.done_at ? '' : 'pri'}" data-o title="${my.done_at ? 'Завдання ще не виконано' : 'Позначити виконаним'}">${my.done_at ? 'Повернути в роботу' : '✓ Виконано'}</button>` : ''}` });
    if ($('#tk-f', s.el)) ph = tkPhotos($('#tk-f', s.el), t.photos, { live: add ? { t, done: () => { upd(); done(); } } : null });
    const upd = () => { const h = $('#tk-nh', s.el); if (h) h.hidden = !!my.done_at || !tkNeed(t, my); }; upd();
    $('[data-c]', s.el).onclick = () => s.close();
    const o = $('[data-o]', s.el); if (o) o.onclick = () => busy(o, async () => { if (ph?.busy()) return toast('Зачекайте — фото ще зберігається', 'bad'); if (await tkMark(t, my, !my.done_at)) { s.close(); done(); } });
  }
  // нове завдання (t = null) або зміна наявного; майстриня додає лише нагадування собі
  function taskSheet(t, done) {
    const boss = isBoss(), me = S().me, f = (i) => $('#tk-' + i, s.el), hr = +(S().settings?.task_hour ?? 10);
    const had = t ? t.task_people.map((p) => p.staff_id) : [];
    const ppl = [me, ...S().staff.filter((p) => p.id !== me.id && (p.is_active || had.includes(p.id)))];
    const sel = new Set(t ? had : boss ? [] : [me.id]);
    const chk = !!t && t.task_people.some((p) => tkJudge(t, p)), stEl = '<div class="sect" id="tk-st"></div>';
    const s = sheet({ title: chk ? 'Перевірити завдання' : t ? 'Змінити завдання' : boss ? 'Нове завдання' : 'Нове нагадування', body: `
      ${chk ? stEl : ''}
      <label class="lb" for="tk-t">Що зробити</label><input class="inp" id="tk-t" maxlength="200" value="${t ? esc(t.title) : ''}" placeholder="Наприклад, замовити гель-лаки" autocomplete="off" autofocus>
      ${boss ? `<label class="lb">Хто відповідає</label><div class="chips" id="tk-p">${ppl.map((p) => `<button type="button" class="chip ${sel.has(p.id) ? 'on' : ''}" data-s="${p.id}" aria-pressed="${sel.has(p.id)}" title="${p.id === me.id ? 'Нагадування собі' : esc(fullName(p))}">${p.id === me.id ? 'Я' : esc(p.first_name)}</button>`).join('')}</div>` : ''}
      <div class="tk-do" id="tk-do">Виконати ДО</div>
      <div class="two tk-dt" role="group" aria-labelledby="tk-do"><div><label class="lb" for="tk-d">Дата</label><input class="inp" type="date" id="tk-d" value="${t?.day || ''}"></div>
        <div><label class="lb" for="tk-h">Час</label><input class="inp" type="time" id="tk-h" step="300" value="${t?.at_time ? t.at_time.slice(0, 5) : ''}"></div></div>
      <div class="tk-q"><button type="button" class="btn sm" data-q="0" title="Поставити сьогоднішню дату">Сьогодні</button><button type="button" class="btn sm" data-q="1" title="Поставити завтрашню дату">Завтра</button><button type="button" class="btn sm" data-q="7" title="Дата через тиждень">+7 днів</button><button type="button" class="btn sm" data-q="" title="Прибрати дату й час">Без дати</button></div>
      <div class="hint" id="tk-i" aria-live="polite"></div>
      <label class="lb" for="tk-n">Коментар</label><textarea class="inp" id="tk-n" maxlength="2000" placeholder="Деталі, посилання, що саме купити…">${t ? esc(t.note || '') : ''}</textarea>
      ${tkMax() ? '<label class="lb">Фото <span class="mut sm">(необовʼязково)</span></label><div class="ph2-g" id="tk-f"></div><input type="hidden" id="tk-fk">' : ''}
      ${boss && tkMax() ? `<label class="sw mt" id="tk-nw" title="Без фото результату відповідальна не зможе позначити завдання виконаним"><input type="checkbox" id="tk-nd" ${t?.need_photo ? 'checked' : ''}><i></i><span><span class="b">Потрібне фото результату</span><span class="hint tk-nt">Без нього завдання не закрити</span></span></label>` : ''}
      ${t && !chk ? stEl : ''}`,
      foot: `${t ? '<button class="btn red" id="tk-del" title="Видалити завдання для всіх">Видалити</button>' : ''}<button class="btn" id="tk-x" title="Закрити без збереження">Скасувати</button><button class="btn pri" id="tk-ok" title="${t ? 'Зберегти зміни' : 'Поставити завдання'}">Зберегти</button>` });
    f('x').onclick = () => s.close();
    const keys = () => ph.list().map((x) => x.path || x.url).join(), ph = tkMax() ? tkPhotos(f('f'), t?.photos, { onChange: () => { f('fk').value = keys(); f('fk').dispatchEvent(new Event('input', { bubbles: true })); } }) : null;
    if (ph) f('fk').value = keys();
    const dirty = watchDirty(s.el, f('ok'), { sheet: s, label: t ? '💾 Зберегти зміни' : '💾 Зберегти' });
    const needOk = () => [...sel].some((id) => id !== (t ? t.created_by : me.id));   // собі фото результату не вимагаємо
    const hint = () => {
      let d = f('d').value, h = f('h').value; const fresh = !t || [...sel].some((id) => !had.includes(id));   // бот одразу пише лише новим відповідальним (собі теж)
      const noTg = [...sel].map((id) => Staff.byId(id)).filter((p) => p && (!p.tg_chat_id || p.notify?.tg === false || p.notify?.task === false));
      f('h').disabled = !d; if (!d && h) f('h').value = '';
      if (f('nw')) f('nw').hidden = !needOk();
      const late = d && !f('h').value && kDate(d, hr * 60).getTime() < nowMs();   // сьогодні без часу, а ранкове нагадування вже минуло
      f('i').innerHTML = (fresh ? 'Бот одразу напише про завдання' + (d ? ' і нагадає ' : '. Без дати нагадувань не буде.') : d ? 'Бот нагадає ' : 'Без дати бот не нагадуватиме.')
        + (d ? `<b>${late ? 'завтра' : esc(tkLow(relDay(d)))} о ${esc(f('h').value || toHM(hr * 60))}</b>, якщо ще не виконано.` + (late && d === today() ? ' Щоб нагадав сьогодні, вкажіть час.' : ' Потім — зранку, до трьох днів поспіль.') : '')
        + (noTg.length ? `<div class="tk-w">⚠️ ${noTg.map((p) => esc(p.id === me.id ? 'Ви' : p.first_name)).join(', ')}: повідомлення в боті не прийдуть — Telegram не підключено або вимкнено в картці.</div>` : '');
    };
    $$('[data-s]', s.el).forEach((b) => (b.onclick = () => { const id = b.dataset.s; sel.has(id) ? sel.delete(id) : sel.add(id); b.classList.toggle('on', sel.has(id)); b.setAttribute('aria-pressed', sel.has(id)); hint(); }));
    $$('[data-q]', s.el).forEach((b) => (b.onclick = () => { f('d').value = b.dataset.q === '' ? '' : addDays(today(), +b.dataset.q); f('d').dispatchEvent(new Event('input', { bubbles: true })); }));
    f('d').addEventListener('input', hint); f('h').addEventListener('input', hint); hint(); dirty.reset();
    // хто вже виконав — у вікні наявного завдання
    const state = () => { const el = f('st'); if (!el) return;
      const txt = (p) => (!p.done_at ? (p.returned_at ? 'повернуто на доопрацювання' + (p.returned_note ? ': ' + esc(p.returned_note) : '') : 'ще ні') + (tkNeed(t, p) ? `, ${p.returned_at ? 'нового ' : ''}фото ще немає` : '')
        : 'виконано ' + tkAt(p.done_at) + (tkWait(p) ? ', чекає перевірки' : p.checked_at && p.checked_at !== p.done_at ? ', прийнято' : ''));
      const btn = (p) => (tkJudge(t, p) || (p.done_at && 'checked_at' in p && t.created_by !== me.id && !(tkWait(p) && p.staff_id === me.id)) ? '' : p.done_at && p.staff_id !== me.id && 'checked_at' in p ? `<button type="button" class="btn sm" data-no="${p.id}" title="Повернути на доопрацювання">Повернути</button>`
        : `<button type="button" class="btn sm ${p.done_at ? '' : 'okb'}" data-m="${p.id}" title="${p.done_at ? 'Завдання ще не виконано' : 'Позначити виконаним'}">${p.done_at ? 'Повернути' : '✓ Виконано'}</button>`);
      el.innerHTML = `<h3>${t.task_people.some((p) => tkJudge(t, p)) ? 'Перевірте виконання' : 'Виконання'}</h3>${t.task_people.map((p) => `<div class="row sp tk-r"><span class="${p.done_at ? (tkWait(p) ? '' : 'ok') : 'mut'}"><b>${esc(p.staff_id === me.id ? 'Я' : tkName(p.staff_id))}</b> — ${txt(p)}</span>${btn(p)}</div>${tkJudge(t, p) ? `${tkPhOf(t, p).length ? `<div class="ph2-g" data-ph="${p.id}"></div>` : ''}${tkBtns(p)}` : ''}`).join('')}`;
      $$('[data-ph]', el).forEach((g) => tkPhotos(g, tkPhOf(t, t.task_people.find((x) => x.id === g.dataset.ph))));
      tkBind(el, t, () => { done(); setTimeout(state, 0); });
      $$('[data-m]', el).forEach((b) => (b.onclick = () => busy(b, async () => { const p = t.task_people.find((x) => x.id === b.dataset.m);
        if (!p.done_at && p.staff_id === me.id && tkNeed(t, p)) { if (dirty.isDirty()) return toast('Спершу збережіть зміни', 'bad'); s.close(); taskView(t, done); return toast(TK_PH, '', 4000); }
        if (await tkMark(t, p, !p.done_at)) { done(); setTimeout(state, 0); } }))); };
    state();
    f('ok').onclick = (e) => busy(e.currentTarget, async () => {
      const title = f('t').value.trim(), day = f('d').value || null, time = (day && f('h').value) || null;
      if (!title) { f('t').focus(); return toast('Напишіть, що треба зробити', 'bad'); }
      if (!sel.size) return toast('Оберіть, хто відповідає', 'bad');
      if (t && !dirty.isDirty()) return s.close();
      const moved = !t || day !== t.day || (time || '') !== (t.at_time || '').slice(0, 5);
      if (day && moved && kDate(day, time ? toMin(time) : 1439).getTime() < nowMs()) return toast(day < today() ? 'Ця дата вже минула' : 'Цей час уже минув', 'bad');
      if (ph?.busy()) return toast('Зачекайте — фото ще готується', 'bad');
      const kept = ph ? ph.list().map((x) => x.path) : [], gone = ph ? (t?.photos || []).filter((x) => !kept.includes(x)) : [];   // шлемо лише зміни: фото, яке тим часом додала відповідальна, не зникне
      const need = f('nd') ? f('nd').checked && needOk() : !!t?.need_photo;
      let up = null; if (ph) try { up = await tkUpload(ph.list()); } catch (e2) { return toast('Фото не збережено: ' + errMsg(e2), 'bad', 6000); }
      const { error } = await sb.rpc('task_save', { p_id: t ? t.id : null, p_title: title, p_note: f('n').value.trim() || null, p_day: day, p_time: time, p_people: [...sel], ...(ph ? { p_add: up.added, p_drop: gone } : {}), ...(need !== !!t?.need_photo ? { p_need: need } : {}) });
      if (error) { tkDrop(up?.added); return toast(tkErr(error), 'bad', 5000); }
      tkDrop(gone);
      dirty.reset(); s.close(); toast(t ? 'Завдання змінено' : [...sel].some((id) => id !== me.id) ? 'Завдання поставлено' : 'Нагадування додано'); done();
    });
    if (t) f('del').onclick = (e) => busy(e.currentTarget, async () => {
      if (!(await confirmBox('Видалити завдання?', { ok: 'Видалити', danger: true, sub: `«${esc(t.title)}» зникне в усіх відповідальних. Повернути його не можна.` }))) return;
      const { error } = await sb.rpc('task_delete', { p_id: t.id }); if (error) return toast(tkErr(error), 'bad', 5000);
      tkDrop(t.photos);
      dirty.reset(); s.close(); toast('Завдання видалено'); done();
    });
  }

  /* ================= МАТЕРІАЛИ — облік матеріалів студії: залишки, мінімум, купили / використали, перерахунок (власниця й адмін) ================= */
  const M_AREAS = ['Манікюр', 'Брови', 'Вії', 'Загальне'];
  const M_UNITS = ['шт', 'уп.', 'фл.', 'пара', 'банка', 'рулон', 'г', 'мл'];
  const qf = (q) => new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 }).format(+q || 0);
  const isLow = (m) => m.min_qty != null && +m.qty <= +m.min_qty;
  const lowTxt = (m) => (+m.qty <= 0 ? 'немає' : `є ${qf(m.qty)} ${m.unit}`) + ` (мінімум ${qf(m.min_qty)})`;
  const MV = { out: ['Використали', 'Скільки використали'], in: ['Купили', 'Скільки купили'], count: ['Перерахунок', 'Скільки є насправді'] };
  const tKyiv = (x) => new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(x));
  // типовий список для старту (кількість 0 — внести при першому перерахунку; зайве — «Прибрати з обліку»)
  const M_STARTER = [
    ['Манікюр', 'База', 'фл.'], ['Манікюр', 'Топ', 'фл.'], ['Манікюр', 'Гель-лак (кольори)', 'фл.'], ['Манікюр', 'Праймер / дегідратор', 'фл.'],
    ['Манікюр', 'Рідина для зняття липкого шару', 'фл.'], ['Манікюр', 'Рідина для зняття гель-лаку', 'фл.'], ['Манікюр', 'Олійка для кутикули', 'фл.'],
    ['Манікюр', 'Пилочки одноразові', 'шт'], ['Манікюр', 'Бафи', 'шт'], ['Манікюр', 'Ковпачки для фрези', 'шт'],
    ['Брови', 'Фарба для брів', 'уп.'], ['Брови', 'Хна для брів', 'уп.'], ['Брови', 'Окисник', 'фл.'],
    ['Брови', 'Склад для ламінування №1', 'шт'], ['Брови', 'Склад для ламінування №2', 'шт'], ['Брови', 'Догляд після ламінування (№3)', 'шт'],
    ['Вії', 'Вії для нарощення', 'уп.'], ['Вії', 'Клей для вій', 'фл.'], ['Вії', 'Праймер для вій', 'фл.'], ['Вії', 'Ремувер для вій', 'фл.'], ['Вії', 'Патчі під очі', 'пара'],
    ['Загальне', 'Рукавички', 'уп.'], ['Загальне', 'Серветки безворсові', 'уп.'], ['Загальне', 'Мікробраші', 'уп.'], ['Загальне', 'Простирадла одноразові', 'рулон'],
    ['Загальне', 'Крафт-пакети для стерилізації', 'уп.'], ['Загальне', 'Засіб для дезінфекції', 'фл.'], ['Загальне', 'Антисептик для рук', 'фл.'],
  ];
  // null — база ще без матеріалів (update-33)
  async function stockLoad() {
    const { data, error } = await sb.from('materials').select('id,name,area,unit,qty,min_qty,price,note,is_active').order('name');
    return error ? null : data;
  }
  const byArea = (list) => { const g = {}; list.forEach((m) => (g[m.area] = g[m.area] || []).push(m));
    return Object.keys(g).sort((a, b) => (M_AREAS.indexOf(a) + 1 || 99) - (M_AREAS.indexOf(b) + 1 || 99) || a.localeCompare(b, 'uk')).map((a) => [a, g[a]]); };
  async function stock(main, arg) {
    if (arg === 'count') return stockCount(main);
    main.innerHTML = `<div class="pg-h"><h1>Матеріали</h1><button class="btn pri" id="mt-new" title="Додати новий матеріал">${IC.plus} Матеріал</button></div><div id="mt-body"><div class="spin"></div></div>`;
    const all = await stockLoad();
    const body = $('#mt-body'); if (!body) return;
    if (!all) { $('#mt-new', main).remove(); body.innerHTML = '<div class="card">Щоб вести облік матеріалів, потрібне оновлення бази (update-33).</div>'; return; }
    const list = all.filter((m) => m.is_active), off = all.filter((m) => !m.is_active), low = list.filter(isLow);
    const areas = byArea(list), fil = ls.get('mt.area', 'all'), cur = areas.some(([a]) => a === fil) ? fil : 'all';
    const worth = list.reduce((a, m) => a + (m.price != null ? Math.max(0, +m.qty) * +m.price : 0), 0);
    const row = (m) => `<div class="list-row ${m.is_active ? '' : 'off'}" data-m="${m.id}" role="button" tabindex="0" title="Купили, використали, перерахунок, історія: ${esc(m.name)}">
        <div class="grow" style="min-width:0"><div class="nm ell">${esc(m.name)}</div>
        <div class="sub">${m.min_qty != null ? `мінімум ${qf(m.min_qty)} ${esc(m.unit)}` : 'без мінімуму'}${money$() && m.price != null ? ` · ${money(m.price)} за ${esc(m.unit)}` : ''}</div></div>
        <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:4px"><div class="b nw">${qf(m.qty)} ${esc(m.unit)}</div>
        ${!m.is_active ? '' : isLow(m) ? `<span class="pill ${+m.qty <= 0 ? 'cancel' : 'w'}">${+m.qty <= 0 ? 'немає' : 'закінчується'}</span>` : ''}</div></div>`;
    body.innerHTML = list.length ? `
      <div class="kpis">
        <div class="kpi"><div class="l">Матеріалів в обліку</div><div class="v">${list.length}</div></div>
        <div class="kpi${low.length ? ' warn' : ''}"><div class="l">Треба купити</div><div class="v">${low.length}</div></div>
        ${money$() && worth ? `<div class="kpi"><div class="l">На полицях на суму</div><div class="v">${money(worth)}</div><div class="d mut">за цінами закупівлі</div></div>` : ''}</div>
      <div class="row wrap mt" style="gap:8px"><a class="btn" href="#/staff/stock/count" title="Інвентаризація: пройти по полицях і вписати, скільки є насправді">📋 Перерахунок</a>
        <button class="btn" id="mt-tg" title="Надіслати собі в Telegram список того, що закінчується">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Список у Telegram</button></div>
      ${low.length ? `<div class="card mt"><div class="row wrap" style="justify-content:space-between"><h3 style="margin:0">🛒 Треба купити</h3><button class="btn sm" id="mt-copy" title="Скопіювати список, щоб надіслати постачальнику чи в чат">Скопіювати список</button></div>
        ${low.map((m) => `<div class="sm" style="margin-top:6px">• <b>${esc(m.name)}</b> — ${esc(lowTxt(m))}</div>`).join('')}</div>` : ''}
      <div class="chips mt">${[['all', 'Усі']].concat(areas.map(([a]) => [a, a])).map(([k, t]) => `<button class="chip ${cur === k ? 'on' : ''}" data-ar="${esc(k)}" title="${k === 'all' ? 'Усі матеріали' : 'Лише: ' + esc(t)}">${esc(t)}</button>`).join('')}</div>
      ${areas.filter(([a]) => cur === 'all' || a === cur).map(([a, l]) => `<h3 class="mt">${esc(a)} <span class="mut sm" style="font-weight:400">${l.length}</span></h3>${l.map(row).join('')}`).join('')}
      ${off.length ? `<details class="mt"><summary class="sm mut" style="cursor:pointer">Прибрані з обліку (${off.length})</summary><div class="mt">${off.map(row).join('')}</div></details>` : ''}
      <div class="hint">Натисніть на матеріал, щоб записати «Купили» чи «Використали» або подивитися історію. Коли залишок стає не більшим за мінімум — матеріал потрапляє в «Треба купити», а вранці приходить нагадування в Telegram (час — у «Налаштуваннях»). Раз на місяць зробіть «Перерахунок» — буде видно, де розбіжності.</div>`
      : `<div class="card"><h3 style="margin-top:0">Ще немає матеріалів</h3>
        <p class="mut sm">Почніть з типового списку для манікюру, брів і вій (${M_STARTER.length} позицій) — потім приберіть зайве, допишіть своє і зробіть «Перерахунок», щоб внести, скільки є зараз. Або додавайте матеріали по одному кнопкою «Матеріал».</p>
        <button class="btn pri" id="mt-start" title="Додати типовий список матеріалів (кількість 0)">Додати типовий список</button></div>`;
    $('#mt-new', main).onclick = () => materialEdit(null, () => stock(main));
    const st = $('#mt-start', body); if (st) st.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.from('materials').insert(M_STARTER.map(([area, name, unit]) => ({ id: crypto.randomUUID(), area, name, unit })));
      if (error) return toast(errMsg(error), 'bad');
      toast(`Додано ${M_STARTER.length} матеріалів. Тепер «Перерахунок» — впишіть, скільки є`, 'ok', 5000); stock(main);
    });
    $$('[data-ar]', body).forEach((b) => (b.onclick = () => { ls.set('mt.area', b.dataset.ar); stock(main); }));
    $$('[data-m]', body).forEach((el) => {
      const open = () => { const m = all.find((x) => x.id === el.dataset.m); if (m) materialSheet(m, () => stock(main)); };
      el.onclick = open; el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    });
    const cp = $('#mt-copy', body); if (cp) cp.onclick = async () => {
      try { await navigator.clipboard.writeText('Треба купити:\n' + low.map((m) => `• ${m.name} — ${lowTxt(m)}`).join('\n')); toast('Список скопійовано'); } catch (e) { toast('Не вдалося скопіювати', 'bad'); } };
    const tg = $('#mt-tg', body); if (tg) tg.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('stock_send_now'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Список прийде у ваш Telegram за кілька секунд', 'ok', 4500); });
  }
  // матеріал: купили / використали / перерахунок, історія, зміни
  async function materialSheet(m, done) {
    const u = esc(m.unit), s = sheet({ title: esc(m.name), body: '<div class="spin"></div>' });
    const { data: moves } = await sb.from('material_moves').select('id,kind,qty,delta,price,note,staff_id,created_at').eq('material_id', m.id).order('created_at', { ascending: false }).limit(30);
    if (!s.el.isConnected) return;
    const who = (id) => Staff.byId(id)?.first_name || '';
    const mvRow = (x) => { const d = +x.delta, sign = d > 0 ? '+' : d < 0 ? '−' : '±';
      return `<div class="m-row"><div class="grow"><div class="sm"><b>${sign}${qf(Math.abs(d))} ${u}</b> · ${x.kind === 'in' ? 'купили' : x.kind === 'out' ? 'використали' : `перерахунок: було ${qf(+x.qty - d)}, стало ${qf(x.qty)}`}${money$() && x.price != null ? ` · ${money(x.price)} за ${u}` : ''}</div>
        <div class="xs mut">${esc(tKyiv(x.created_at))}${who(x.staff_id) ? ' · ' + esc(who(x.staff_id)) : ''}${x.note ? ' · ' + esc(x.note) : ''}</div></div></div>`; };
    $('.sh-b', s.el).innerHTML = `
      <p class="mut sm" style="margin:0 0 10px">${esc(m.area)} · є зараз <b>${qf(m.qty)} ${u}</b>${m.min_qty != null ? ` · мінімум ${qf(m.min_qty)}` : ''}${isLow(m) && m.is_active ? ' · <b style="color:var(--warn)">треба купити</b>' : ''}</p>
      ${m.is_active ? `<div class="chips">${Object.keys(MV).map((k) => `<button class="chip ${k === 'out' ? 'on' : ''}" data-k="${k}" title="${MV[k][1]}">${MV[k][0]}</button>`).join('')}</div>
      <div class="two mt"><div><label class="lb" for="mv-q" id="mv-ql">${MV.out[1]}, ${u}</label><input class="inp" type="number" id="mv-q" min="0" step="any" inputmode="decimal" value="1" autofocus></div>
        ${money$() ? `<div id="mv-pw" hidden><label class="lb" for="mv-p">Ціна за ${u}, ₴</label><input class="inp" type="number" id="mv-p" min="0" step="any" inputmode="decimal" value="${m.price ?? ''}"></div>` : ''}</div>
      ${money$() ? `<label class="row" id="mv-ew" hidden style="gap:8px;margin-top:10px;cursor:pointer"><input type="checkbox" id="mv-e" checked style="accent-color:var(--gr)"> <span class="sm">Записати у «Витрати» → Матеріали<b id="mv-es"></b></span></label>` : ''}
      <label class="lb" for="mv-n">Коментар</label><input class="inp" id="mv-n" maxlength="200" placeholder="Необовʼязково">
      <button class="btn pri mt" id="mv-ok" style="width:100%" title="Зберегти">✅ Зберегти</button>` : '<p class="sm">Цей матеріал прибрано з обліку — його не видно в списку й у нагадуваннях. Історія лишилась.</p>'}
      <h3 class="mt">Історія</h3>${(moves || []).map(mvRow).join('') || '<div class="mut sm">Ще нічого не записано</div>'}
      <div class="row wrap mt" style="gap:8px"><button class="btn sm" id="mt-ed" title="Назва, розділ, одиниця, мінімум${money$() ? ', ціна' : ''}">Змінити</button>
        <button class="btn sm ghost" id="mt-off" title="${m.is_active ? 'Сховати зі списку (історія лишиться)' : 'Повернути в список'}">${m.is_active ? 'Прибрати з обліку' : 'Повернути в облік'}</button></div>`;
    let k = 'out';
    const q = $('#mv-q', s.el), es = () => { const e = $('#mv-es', s.el); if (!e) return; const sum = Math.round(+q.value * +($('#mv-p', s.el).value || 0) * 100) / 100; e.textContent = sum > 0 ? ': ' + money(sum) : ''; };
    $$('[data-k]', s.el).forEach((b) => (b.onclick = () => { k = b.dataset.k;
      $$('[data-k]', s.el).forEach((x) => x.classList.toggle('on', x === b));
      $('#mv-ql', s.el).textContent = `${MV[k][1]}, ${m.unit}`;
      q.value = k === 'out' ? 1 : k === 'count' ? +m.qty : '';
      const pw = $('#mv-pw', s.el), ew = $('#mv-ew', s.el); if (pw) pw.hidden = k !== 'in'; if (ew) ew.hidden = k !== 'in'; es(); q.focus(); }));
    if (q) { q.oninput = es; const p = $('#mv-p', s.el); if (p) p.oninput = es; }
    const ok = $('#mv-ok', s.el); if (ok) ok.onclick = (e) => busy(e.currentTarget, async () => {
      const v = q.value.trim() === '' ? NaN : +q.value;
      if (!(v >= 0) || (k !== 'count' && !(v > 0))) return toast('Вкажіть кількість', 'bad');
      if (k === 'out' && v > +m.qty) return toast(`Стільки немає (за обліком ${qf(m.qty)} ${m.unit}). Якщо насправді більше — оберіть «Перерахунок»`, 'bad', 6000);
      const pv = $('#mv-p', s.el)?.value.trim(), price = k === 'in' && pv ? +pv : null, note = $('#mv-n', s.el).value.trim() || null;
      const { error } = await sb.from('material_moves').insert({ id: crypto.randomUUID(), material_id: m.id, kind: k, qty: v, price, note });
      if (error) return toast(errMsg(error), 'bad', 6000);
      if (k === 'in' && price && $('#mv-e', s.el)?.checked) {
        const { error: e2 } = await sb.from('expenses').insert({ day: today(), category: 'Матеріали', amount: Math.round(v * price * 100) / 100, note: `${m.name} — ${qf(v)} ${m.unit}` });
        if (e2) toast('Залишок збережено, але у «Витрати» не записалось: ' + errMsg(e2), 'bad', 6000);
      }
      s.close(); toast(k === 'count' ? 'Перерахунок збережено' : `${MV[k][0]}: ${qf(v)} ${m.unit} — збережено`); done();
    });
    $('#mt-ed', s.el).onclick = () => { s.close(); materialEdit(m, done); };
    $('#mt-off', s.el).onclick = async () => {
      if (m.is_active && !(await confirmBox(`Прибрати «${m.name}» з обліку?`, { ok: 'Прибрати', sub: 'Матеріал зникне зі списку й нагадувань. Історія лишиться, і його можна буде повернути (внизу списку — «Прибрані з обліку»).' }))) return;
      const { error } = await sb.from('materials').update({ is_active: !m.is_active }).eq('id', m.id);
      if (error) return toast(errMsg(error), 'bad');
      s.close(); toast(m.is_active ? 'Прибрано з обліку' : 'Повернуто в облік'); done();
    };
  }
  // новий матеріал або зміни: назва, розділ, одиниця, мінімум, ціна; для нового — скільки є зараз
  function materialEdit(m, done) {
    const isNew = !m, ar = m ? m.area : (ls.get('mt.area', 'all') !== 'all' ? ls.get('mt.area') : 'Манікюр');
    const s = sheet({ title: isNew ? 'Новий матеріал' : 'Змінити: ' + esc(m.name), body: `
      <label class="lb" for="me-n">Назва</label><input class="inp" id="me-n" maxlength="80" value="${esc(m?.name || '')}" placeholder="Напр.: Рукавички M, База Kodi 15 мл" autofocus>
      <div class="two"><div><label class="lb" for="me-a">Розділ</label><select class="inp" id="me-a">${[...new Set([...M_AREAS, ar])].map((a) => `<option ${a === ar ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></div>
        <div><label class="lb" for="me-u">Рахуємо в</label><input class="inp" id="me-u" list="me-ul" maxlength="12" value="${esc(m?.unit || 'шт')}" title="шт, уп., фл., пара…"><datalist id="me-ul">${M_UNITS.map((x) => `<option value="${x}">`).join('')}</datalist></div></div>
      <div class="two">${isNew ? `<div><label class="lb" for="me-q">Є зараз</label><input class="inp" type="number" id="me-q" min="0" step="any" inputmode="decimal" placeholder="0"></div>` : ''}
        <div><label class="lb" for="me-m">Мінімум</label><input class="inp" type="number" id="me-m" min="0" step="any" inputmode="decimal" value="${m?.min_qty ?? ''}" placeholder="не стежити" title="Коли залишиться стільки або менше — «Треба купити» і нагадування в Telegram"></div>
        ${money$() ? `<div><label class="lb" for="me-p">Ціна за одиницю, ₴</label><input class="inp" type="number" id="me-p" min="0" step="any" inputmode="decimal" value="${m?.price ?? ''}" placeholder="необовʼязково"></div>` : ''}</div>
      <label class="lb" for="me-o">Примітка</label><input class="inp" id="me-o" maxlength="200" value="${esc(m?.note || '')}" placeholder="Необовʼязково: де купуємо, артикул…">
      <div class="hint">Мінімум — коли залишиться стільки або менше, матеріал потрапить у «Треба купити», і вранці прийде нагадування в Telegram.</div>`,
      foot: `<button class="btn" data-x2 title="Закрити, нічого не змінюючи">Скасувати</button><button class="btn pri" id="me-ok" title="Зберегти">${isNew ? 'Додати' : 'Зберегти'}</button>` });
    $('[data-x2]', s.el).onclick = s.close;
    $('#me-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const name = $('#me-n', s.el).value.trim(), unit = $('#me-u', s.el).value.trim() || 'шт', mn = $('#me-m', s.el).value.trim(), pr = $('#me-p', s.el)?.value.trim();
      if (!name) return toast('Вкажіть назву', 'bad');
      const row = { name, area: $('#me-a', s.el).value, unit, min_qty: mn === '' ? null : Math.max(0, +mn), note: $('#me-o', s.el).value.trim() || null };
      if ($('#me-p', s.el)) row.price = pr === '' || pr == null ? null : Math.max(0, +pr);
      if (isNew) {
        const id = crypto.randomUUID(), q0 = +($('#me-q', s.el).value || 0);
        const { error } = await sb.from('materials').insert({ id, ...row }); if (error) return toast(errMsg(error), 'bad');
        if (q0 > 0) { const { error: e2 } = await sb.from('material_moves').insert({ id: crypto.randomUUID(), material_id: id, kind: 'count', qty: q0, note: 'початковий залишок' }); if (e2) toast(errMsg(e2), 'bad'); }
      } else { const { error } = await sb.from('materials').update(row).eq('id', m.id); if (error) return toast(errMsg(error), 'bad'); }
      ls.set('mt.area', row.area); s.close(); toast(isNew ? 'Матеріал додано' : 'Збережено'); done();
    });
  }
  // перерахунок (інвентаризація): пройти по полицях, вписати, скільки є, — побачити розбіжності
  async function stockCount(main) {
    main.innerHTML = `<div class="pg-h"><h1>Перерахунок</h1><a class="btn sm" href="#/staff/stock" title="Назад до матеріалів">${IC.back} Матеріали</a></div><div id="mc-body"><div class="spin"></div></div>`;
    const all = await stockLoad();
    const body = $('#mc-body'); if (!body) return;
    if (!all) { body.innerHTML = '<div class="card">Щоб вести облік матеріалів, потрібне оновлення бази (update-33).</div>'; return; }
    const list = all.filter((m) => m.is_active);
    if (!list.length) { body.innerHTML = '<div class="card mut">Немає матеріалів — спершу додайте їх у «Матеріалах».</div>'; return; }
    body.innerHTML = `<div class="hint" style="margin-top:0">Пройдіть по полицях і впишіть, скільки є насправді. Порожнє поле — цей матеріал не перераховували (залишок не зміниться).</div>
      ${byArea(list).map(([a, l]) => `<h3 class="mt">${esc(a)}</h3>${l.map((m) => `<div class="list-row" style="cursor:default;transform:none">
        <div class="grow" style="min-width:0"><div class="nm ell">${esc(m.name)}</div><div class="sub">за обліком ${qf(m.qty)} ${esc(m.unit)}</div></div>
        <input class="inp" type="number" min="0" step="any" inputmode="decimal" data-c="${m.id}" placeholder="${qf(m.qty)}" aria-label="Скільки є: ${esc(m.name)}" style="width:96px;text-align:right;min-height:40px">
        <span class="sm mut" style="width:44px">${esc(m.unit)}</span></div>`).join('')}`).join('')}
      <div class="row wrap mt" style="gap:8px"><button class="btn pri" id="mc-ok" title="Зберегти: залишки стануть такими, як ви порахували">✅ Зберегти перерахунок</button><span class="sm mut" id="mc-n"></span></div>
      <div id="mc-res"></div>`;
    const ins = $$('[data-c]', body), cnt = () => { const n = ins.filter((i) => i.value.trim() !== '').length; $('#mc-n', body).textContent = n ? `заповнено ${n} з ${list.length}` : ''; };
    ins.forEach((i) => (i.oninput = cnt));
    $('#mc-ok', body).onclick = (e) => busy(e.currentTarget, async () => {
      const got = ins.filter((i) => i.value.trim() !== '').map((i) => ({ m: list.find((x) => x.id === i.dataset.c), v: Math.max(0, +i.value) }));
      if (!got.length) return toast('Впишіть кількість хоча б для одного матеріалу', 'bad');
      const { error } = await sb.from('material_moves').insert(got.map(({ m, v }) => ({ id: crypto.randomUUID(), material_id: m.id, kind: 'count', qty: v, note: null })));
      if (error) return toast(errMsg(error), 'bad', 6000);
      const diff = got.filter(({ m, v }) => Math.abs(v - +m.qty) > 1e-9), lack = diff.reduce((a, { m, v }) => a + (v < +m.qty && m.price != null ? (+m.qty - v) * +m.price : 0), 0);
      $('#mc-res', body).innerHTML = `<div class="card mt"><h3 style="margin-top:0">✅ Перерахунок збережено: ${got.length} ${plural(got.length, 'матеріал', 'матеріали', 'матеріалів')}</h3>
        ${diff.length ? `<p class="sm" style="margin:0 0 6px">Розбіжності з обліком:</p>${diff.map(({ m, v }) => `<div class="sm">• <b>${esc(m.name)}</b>: за обліком ${qf(m.qty)}, насправді ${qf(v)} ${esc(m.unit)} <b style="color:var(${v < +m.qty ? '--bad' : '--ok'})">(${v < +m.qty ? '−' : '+'}${qf(Math.abs(v - +m.qty))})</b></div>`).join('')}
          ${money$() && lack ? `<p class="sm mt">Нестача на суму ≈ <b>${money(lack)}</b> (за цінами закупівлі).</p>` : ''}` : '<p class="sm mut" style="margin:0">Усе збігається з обліком 👍</p>'}
        <a class="btn mt" href="#/staff/stock" title="До списку матеріалів">До матеріалів</a></div>`;
      ins.forEach((i) => (i.disabled = true)); e.currentTarget.hidden = true; $('#mc-res', body).scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ================= ПОСЛУГИ ================= */
  // пошук послуг: усі слова мають збігтися (у будь-якому порядку) з назвою, підгрупою або іменем майстра; апострофи й великі літери не важливі
  const svcNorm = (t) => String(t || '').toLowerCase().replace(/[ʼ'’`´]/g, '').replace(/\s+/g, ' ').trim();
  function svcFind(list, q) {
    const w = svcNorm(q).split(' ').filter(Boolean); if (!w.length) return list;
    const find = (cat) => list.filter((s) => { const who = S().ms.filter((x) => x.service_id === s.id && x.is_active).map((x) => Staff.byId(x.staff_id)?.first_name);
      const h = svcNorm([s.name, s.subgroup, cat ? s.category : '', ...who].join(' ')); return w.every((x) => h.includes(x)); });
    const l = find(false); return l.length ? l : find(true);   // категорія — лише якщо інакше нічого немає (інакше «лам» показує всю «Брови та ламі вій»)
  }
  async function services(main, arg) {
    S().svcQ = S().svcQ ?? ''; S().svcCat = S().svcCat ?? ''; S().svcOff = S().svcOff ?? false;
    main.innerHTML = `<div class="pg-h sv-h"><h1>Послуги</h1>
      <div class="search">${IC.search}<input class="inp" id="sv-q" placeholder="Пошук послуги" aria-label="Пошук послуги" title="Шукає в усіх категоріях: за назвою, категорією або імʼям майстра" autocomplete="off" value="${esc(S().svcQ)}"></div>
      <button class="btn pri" id="sv-new" title="Додати нову послугу">${IC.plus} Послуга</button></div><div id="sv-list"></div>`;
    $('#sv-new', main).onclick = () => serviceSheet(null, () => services(main));
    $('#sv-q', main).oninput = (e) => {
      const was = svcNorm(S().svcQ), q = svcNorm(e.target.value); S().svcQ = e.target.value;
      if (q && !was) { S().svcPrev = S().svcCat; S().svcCat = ''; }   // почали шукати — дивимось у всіх категоріях
      if (!q && was) S().svcCat = S().services.some((x) => x.category === S().svcPrev) ? S().svcPrev : '';   // стерли — повертаємо категорію, що була
      servicesList(main);
    };
    servicesList(main);
  }
  function servicesList(main) {   // лише список і категорії — поле пошуку не перемальовується, курсор лишається в ньому
    const box = $('#sv-list', main), q = svcNorm(S().svcQ), all = svcFind(S().services, q), cats = [...new Set(S().services.map((s) => s.category))];
    const inCat = all.filter((s) => !S().svcCat || s.category === S().svcCat), list = inCat.filter((s) => S().svcOff || s.is_active);
    const hid = q ? inCat.length - list.length : 0;   // збіги серед вимкнених
    box.innerHTML = `<div class="chips scroll mb"><button class="chip ${!S().svcCat ? 'on' : ''}" data-c="" title="Усі категорії">Усі <span class="n">${all.filter((s) => s.is_active).length}</span></button>${cats.map((c) => `<button class="chip ${S().svcCat === c ? 'on' : ''}" data-c="${esc(c)}" title="Категорія ${esc(c)}">${esc(c)} <span class="n">${all.filter((s) => s.category === c && s.is_active).length}</span></button>`).join('')}
        <label class="chip" title="Показати також вимкнені послуги"><input type="checkbox" id="sv-off" ${S().svcOff ? 'checked' : ''} style="accent-color:var(--gr)"> вимкнені</label></div>
      ${cats.filter((c) => !S().svcCat || c === S().svcCat).map((c) => { const l = list.filter((s) => s.category === c); if (!l.length) return '';
        return `<div class="s-cat">${esc(c)}<button class="btn ghost sm s-rc" data-rc="${esc(c)}" title="Перейменувати категорію «${esc(c)}»">✎ Перейменувати</button></div>` + l.map((s, i) => { const sub = s.subgroup && s.subgroup !== l[i - 1]?.subgroup ? `<div class="s-sub">${esc(s.subgroup)}</div>` : ''; const ms = S().ms.filter((x) => x.service_id === s.id && x.is_active); const prices = ms.map((x) => +x.price);
          const pf = hasMsFrom() ? ms.some((x) => x.price_from) : s.price_from;
          const pr = (pf ? 'від ' : '') + (prices.length ? (Math.min(...prices) === Math.max(...prices) ? money(prices[0]) : money(Math.min(...prices)) + '–' + money(Math.max(...prices))) : money(s.price));
          return sub + `<div class="list-row ${s.is_active ? '' : 'off'}" data-s="${s.id}" title="Редагувати послугу: ціни, тривалість, хто виконує, фото">${(s.photos || [])[0] ? `<span class="s-ph" style="width:46px;height:46px;cursor:pointer"><img src="${esc(s.photos[0])}" alt="" loading="lazy"></span>` : '<span class="s-ph" style="width:46px;height:46px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:var(--mut)" title="Немає фото — додайте в редагуванні">📷</span>'}<div class="grow"><div class="nm">${esc(s.name)} ${s.is_addon ? '<span class="pill i" title="Клієнт додає до основної послуги одним дотиком">+ додатково</span>' : ''}${s.is_active ? '' : '<span class="pill g">вимкнено</span>'}</div>
            <div class="sub">${(() => { const ds = ms.length ? ms.map((x) => +(x.dur || s.dur)) : [+s.dur]; const lo = Math.min(...ds), hi = Math.max(...ds); return lo === hi ? durTxt(lo) : durTxt(lo) + ' – ' + durTxt(hi); })()} · ${ms.length ? ms.map((x) => esc(Staff.byId(x.staff_id)?.first_name || '')).join(', ') : '<span style="color:var(--bad)">немає майстра — клієнти не бачать</span>'}</div></div><div class="b nw">${pr}</div></div>`; }).join(''); }).join('')}
      ${q && !list.length ? `<div class="empty"><div class="big">🔍</div>${S().svcCat && all.some((s) => S().svcOff || s.is_active) ? `У категорії «${esc(S().svcCat)}» такого немає — натисніть «Усі»` : 'Послуг не знайдено'}</div>` : ''}
      ${hid ? `<div class="mt" style="text-align:center"><button class="btn sm" id="sv-hid" title="Показати також вимкнені послуги">Ще ${hid} серед вимкнених — показати</button></div>` : ''}`;
    $$('[data-c]', box).forEach((b) => (b.onclick = () => { S().svcCat = S().svcPrev = b.dataset.c; servicesList(main); }));
    $('#sv-off', box).onchange = (e) => { S().svcOff = e.target.checked; servicesList(main); };
    const hb = $('#sv-hid', box); if (hb) hb.onclick = () => { S().svcOff = true; servicesList(main); };
    $$('[data-s]', main).forEach((r) => (r.onclick = () => serviceSheet(r.dataset.s, () => services(main))));
    $$('[data-rc]', main).forEach((b) => (b.onclick = () => renameCat(b.dataset.rc, () => services(main))));
  }
  // перейменувати категорію — у всіх її послуг (і вимкнених); якщо така назва вже є — послуги приєднаються до неї
  function renameCat(old, done) {
    const cats = [...new Set(S().services.map((x) => x.category))].filter((c) => c !== old);
    const n = S().services.filter((x) => x.category === old).length;
    const s = sheet({ title: 'Перейменувати категорію', body: `<label class="lb" for="rc-n">Нова назва для «${esc(old)}» <span class="mut" style="font-weight:600">· ${n} ${plural(n, 'послуга', 'послуги', 'послуг')}</span></label>
      <input class="inp" id="rc-n" value="${esc(old)}" list="rc-l" maxlength="40" autofocus><datalist id="rc-l">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <div class="hint" id="rc-h">Назву побачать і клієнти в онлайн-записі.</div>`,
      foot: `<button class="btn" data-x2 title="Закрити без змін">Скасувати</button><button class="btn pri" id="rc-ok" title="Зберегти нову назву">Зберегти</button>` });
    const inp = $('#rc-n', s.el), hint = $('#rc-h', s.el);
    inp.oninput = () => { const v = inp.value.trim(); hint.textContent = cats.includes(v) ? `Категорія «${v}» уже є — послуги «${old}» перейдуть до неї.` : 'Назву побачать і клієнти в онлайн-записі.'; };
    $('[data-x2]', s.el).onclick = s.close;
    s.el.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#rc-ok', s.el).click(); });
    $('#rc-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const v = inp.value.trim();
      if (!v) { inp.classList.add('err'); return toast('Вкажіть назву', 'bad'); }
      if (v === old) return s.close();
      const { error } = await sb.from('services').update({ category: v }).eq('category', old);
      if (error) return toast(errMsg(error), 'bad');
      if (S().svcCat === old) S().svcCat = v;
      if (S().svcPrev === old) S().svcPrev = v;
      await Staff.reload(); s.close(); toast(cats.includes(v) ? `Послуги перенесено в «${v}»` : 'Категорію перейменовано'); done();
    });
  }
  const hasFrom = () => S().services.some((x) => 'price_from' in x);   // поле «Ціна від» зʼявляється після оновлення бази
  const hasMsFrom = () => S().ms.some((x) => 'price_from' in x);
  const hasSub = () => S().services.some((x) => 'subgroup' in x);   // підгрупа й «додатково» (після оновлення бази 5)      // «від» окремо для кожної майстрині (після оновлення бази 2)
  function serviceSheet(id, done) {
    const sv = id ? Staff.svcById(id) : { category: S().svcCat || '', name: '', descr: '', dur: 60, price: 0, is_active: true, sort: 100 };
    const people = S().staff.filter((x) => x.is_active && (x.is_bookable || S().ms.some((m) => m.staff_id === x.id && m.service_id === id)));
    const cats = [...new Set(S().services.map((s) => s.category))];
    const s = sheet({ title: id ? 'Послуга' : 'Нова послуга', wide: true, body: `
      <div class="two"><div><label class="lb" for="sv-c">Категорія</label><input class="inp" id="sv-c" list="sv-cl" value="${esc(sv.category)}" placeholder="Брови, Вії, Манікюр…"><datalist id="sv-cl">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div><label class="lb" for="sv-n">Назва <span class="req">*</span></label><input class="inp" id="sv-n" value="${esc(sv.name)}" maxlength="80"></div></div>
      ${hasSub() ? `<div class="two"><div><label class="lb" for="sv-g">Підгрупа <span class="mut" style="font-weight:600">(необовʼязково)</span></label><input class="inp" id="sv-g" list="sv-gl" value="${esc(sv.subgroup || '')}" placeholder="Напр. Дизайн" maxlength="40" title="Окремий підзаголовок у категорії — і тут, і в онлайн-записі"><datalist id="sv-gl">${[...new Set(S().services.map((x) => x.subgroup).filter(Boolean))].map((g) => `<option value="${esc(g)}">`).join('')}</datalist></div>
        <div style="display:flex;align-items:flex-end"><label class="sw" title="Клієнт не записується на неї окремо, а додає до основної послуги — одразу після неї, без перерви"><input type="checkbox" id="sv-ad" ${sv.is_addon ? 'checked' : ''}><i></i><span class="b">Додатково до основної</span></label></div></div>` : ''}
      <label class="lb" for="sv-d">Опис для клієнтів</label><input class="inp" id="sv-d" value="${esc(sv.descr || '')}" maxlength="160" placeholder="Що входить у послугу">
      <div class="three"><div><label class="lb" for="sv-u">Тривалість, хв</label><input class="inp" type="number" id="sv-u" min="5" step="5" value="${sv.dur}"></div>
      <div><label class="lb" for="sv-p">Ціна, ₴</label><input class="inp" type="number" id="sv-p" min="0" step="10" value="${+sv.price}"></div>
      <div><label class="lb" for="sv-o">Порядок</label><input class="inp" type="number" id="sv-o" value="${sv.sort}" title="Менше число — вище в списку"></div></div>
      <label class="sw mt" title="Вимкнена послуга не показується клієнтам"><input type="checkbox" id="sv-a" ${sv.is_active ? 'checked' : ''}><i></i><span class="b">Послуга доступна для запису</span></label>
      ${hasFrom() && !hasMsFrom() ? `<label class="sw mt" title="Клієнти бачать ціну як «від 1 400 ₴» — коли кінцева сума залежить від роботи"><input type="checkbox" id="sv-f" ${sv.price_from ? 'checked' : ''}><i></i><span class="b">Ціна «від»</span></label>` : ''}
      <div class="sect"><h3>📷 Фото робіт <span class="mut sm" style="font-weight:600">до 6 — перше показується в списку</span></h3><div class="sv-phs" id="sv-phs"></div></div>
      <div class="sect"><h3>Хто виконує — і за скільки <button class="btn sm" id="sv-all" title="Поставити всім обраним майстрам тривалість і ціну зверху" style="margin-left:auto">Як зверху всім</button></h3>
        <div class="hint" style="margin:-4px 0 8px">Кожен майстер може мати свою ціну й тривалість${hasMsFrom() ? '; «від» — клієнти бачать ціну як «від …»' : ''}.</div>
        ${people.map((p) => { const x = S().ms.find((m) => m.staff_id === p.id && m.service_id === id && m.is_active);
          return `<div class="ms-row"><input type="checkbox" data-p="${p.id}" ${x ? 'checked' : ''} title="${esc(p.first_name)} виконує цю послугу"><span class="row" style="gap:8px">${avatar(p, 's')}<b class="ell">${esc(fullName(p))}</b></span>
            <input class="inp" type="number" min="5" step="5" data-pu="${p.id}" value="${x ? x.dur : sv.dur}" title="Тривалість у цього майстра, хв"><input class="inp" type="number" min="0" step="10" data-pp="${p.id}" value="${x ? +x.price : +sv.price}" title="Ціна у цього майстра, ₴">${hasMsFrom() ? `<label class="ms-from" title="Клієнти бачать у ${esc(p.first_name)} ціну як «від …»"><input type="checkbox" data-pf="${p.id}" ${x?.price_from ? 'checked' : ''}>від</label>` : ''}</div>`; }).join('') || '<div class="mut">Немає майстрів</div>'}</div>`,
      foot: `<button class="btn" data-x2 title="Закрити без збереження">Скасувати</button><button class="btn pri" id="sv-ok" title="Зберегти послугу">Зберегти</button>` });
    const el = s.el;
    const sid = id || crypto.randomUUID();
    let photos = [...(sv.photos || [])];
    const drawPh = () => {
      $('#sv-phs', el).innerHTML = photos.map((u, k) => `<div class="ph"><img src="${esc(u)}" alt="">${k ? `<button class="btn" data-first="${k}" title="Зробити головним (першим)" style="left:4px;right:auto">★</button>` : '<b>головне</b>'}<button class="btn" data-rmph="${k}" title="Прибрати фото">${IC.x.replace('width="20" height="20"', 'width="14" height="14"')}</button></div>`).join('') +
        (photos.length < 6 ? `<label class="add" title="Додати фото з телефона або компʼютера">${IC.plus}Додати<input type="file" accept="image/*" multiple hidden id="sv-phin"></label>` : '');
      $$('[data-rmph]', el).forEach((b) => (b.onclick = () => { photos.splice(+b.dataset.rmph, 1); drawPh(); }));
      $$('#sv-phs .ph img', el).forEach((im, k) => { im.title = 'Відкрити на весь екран'; im.style.cursor = 'zoom-in'; im.onclick = () => lightbox(photos, k); });
      $$('[data-first]', el).forEach((b) => (b.onclick = () => { const [u] = photos.splice(+b.dataset.first, 1); photos.unshift(u); drawPh(); }));
      const inp = $('#sv-phin', el); if (inp) inp.onchange = async () => {
        const files = [...inp.files].slice(0, 6 - photos.length); if (!files.length) return;
        const lab = inp.closest('label'); lab.innerHTML = '<span class="xs">Завантаження…</span>';
        for (const f of files) {
          try {
            const blob = await resizeImg(f, 1600); const path = `services/${sid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
            const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' }); if (error) throw error;
            photos.push(sb.storage.from('photos').getPublicUrl(path).data.publicUrl);
          } catch (e) { toast(errMsg(e), 'bad'); }
        }
        drawPh();
      };
    };
    drawPh();
    // тривалість і ціна згори переходять до майстрів, у яких стояло те саме значення (свої, відмінні — не чіпаємо)
    [['#sv-u', 'pu'], ['#sv-p', 'pp']].forEach(([sel, k]) => { const top = $(sel, el); let prev = top.value;
      top.addEventListener('input', () => { $$(`[data-${k}]`, el).forEach((f) => { if (f.value === prev || f.value === '') { f.value = top.value; f.classList.add('synced'); setTimeout(() => f.classList.remove('synced'), 700); } }); prev = top.value; }); });
    $('#sv-all', el).onclick = () => { $$('[data-p]', el).forEach((c) => { if (c.checked) { $(`[data-pu="${c.dataset.p}"]`, el).value = $('#sv-u', el).value; $(`[data-pp="${c.dataset.p}"]`, el).value = $('#sv-p', el).value; } }); };
    $('[data-x2]', el).onclick = s.close;
    const oneSync = () => { const on = $$('[data-p]', el).filter((c) => c.checked); if (on.length !== 1) return; const pid = on[0].dataset.p;
      const u = $(`[data-pu="${pid}"]`, el).value, p = $(`[data-pp="${pid}"]`, el).value; if (u) $('#sv-u', el).value = u; if (p !== '') $('#sv-p', el).value = p; };
    $$('[data-pu],[data-pp],[data-p]', el).forEach((f) => f.addEventListener(f.matches('[data-p]') ? 'change' : 'input', oneSync));
    watchDirty(el, $('#sv-ok', el), { sheet: s });
    $('#sv-ok', el).onclick = (e) => busy(e.currentTarget, async () => {
      const name = $('#sv-n', el).value.trim(), dur = +$('#sv-u', el).value, price = +$('#sv-p', el).value;
      if (!name) { $('#sv-n', el).classList.add('err'); return toast('Вкажіть назву', 'bad'); }
      if (!(dur >= 5) || !(price >= 0)) return toast('Перевірте тривалість і ціну', 'bad');
      // якщо поле категорії не чіпали, а за цей час категорію перейменували — не повертаємо стару назву
      let category = $('#sv-c', el).value.trim() || 'Інше';
      if (id && category === sv.category) { const { data: cur } = await sb.from('services').select('category').eq('id', id).single(); if (cur?.category) category = cur.category; }
      const row = { category, name, descr: $('#sv-d', el).value.trim() || null, dur, price, sort: +$('#sv-o', el).value || 100, is_active: $('#sv-a', el).checked, photos };
      if ($('#sv-f', el)) row.price_from = $('#sv-f', el).checked;
      if ($('#sv-g', el)) { row.subgroup = $('#sv-g', el).value.trim() || null; row.is_addon = $('#sv-ad', el).checked; }
      const up = [], del = [];
      $$('[data-p]', el).forEach((c) => { const pid = c.dataset.p;
        if (c.checked) { const u = +$(`[data-pu="${pid}"]`, el).value, p = +$(`[data-pp="${pid}"]`, el).value; up.push({ staff_id: pid, service_id: sid, dur: u >= 5 ? u : dur, price: p >= 0 ? p : price, is_active: true, ...(hasMsFrom() ? { price_from: !!$(`[data-pf="${pid}"]`, el)?.checked } : {}) }); }
        else if (S().ms.some((m) => m.staff_id === pid && m.service_id === sid)) del.push(pid); });
      // послугу виконує одна майстриня — її тривалість і ціна стають і загальними (щоб у списку й звітах не було розбіжностей)
      if (up.length === 1) { row.dur = up[0].dur; row.price = up[0].price; if ('price_from' in up[0] && 'price_from' in row) row.price_from = up[0].price_from; }
      const r1 = id ? await sb.from('services').update(row).eq('id', id) : await sb.from('services').insert({ id: sid, ...row });
      if (r1.error) return toast(errMsg(r1.error), 'bad');
      if (up.length) { const { error } = await sb.from('master_services').upsert(up); if (error) return toast(errMsg(error), 'bad'); }
      if (del.length) { const { error } = await sb.from('master_services').delete().eq('service_id', sid).in('staff_id', del); if (error) return toast(errMsg(error), 'bad'); }
      await Staff.reload(); s.close(); toast('Послугу збережено'); done();
    });
  }

  /* ================= ПЕРСОНАЛ ================= */
  async function team(main, arg) {
    if (arg) return staffCard(main, arg);
    if (!isBoss()) return staffCard(main, S().me.id);
    S().teamOff = S().teamOff ?? false;
    const list = S().staff.filter((x) => S().teamOff || x.is_active);
    main.innerHTML = `<div class="pg-h"><h1>Персонал</h1><label class="chip" title="Показати також тих, хто вже не працює"><input type="checkbox" id="t-off" ${S().teamOff ? 'checked' : ''} style="accent-color:var(--gr)"> колишні</label>
      <a class="btn pri" href="#/staff/team/new" title="Додати нового співробітника">${IC.plus} Співробітник</a></div>
      <div class="team-grid">${list.map((p) => `<a class="t-card ${p.is_active ? '' : 'off'}" href="#/staff/team/${p.id}" style="text-decoration:none" title="Відкрити картку: ${esc(fullName(p))}">${avatar(p, 'l')}<div class="grow">
        <div class="b">${esc(fullName(p))}</div><div class="sm mut">${ROLE[p.role]}${p.experience ? ' · ' + esc(p.experience) : ''}</div>
        <div class="row wrap" style="gap:5px;margin-top:6px">${p.is_bookable ? `<span class="pill g">${S().ms.filter((m) => m.staff_id === p.id && m.is_active).length} послуг</span>` : ''}${p.is_bookable && money$() ? `<span class="pill i">${Staff.payPct(p.id)}%</span>` : ''}
        ${p.tg_chat_id ? '<span class="pill done" title="Сповіщення в Telegram підключено">Telegram ✓</span>' : ''}${!p.is_active ? '<span class="pill cancel">не працює</span>' : ''}${p.demo ? '<span class="pill g">приклад</span>' : ''}</div></div></a>`).join('')}</div>`;
    $('#t-off').onchange = (e) => { S().teamOff = e.target.checked; team(main); };
  }
  async function resizePhoto(file) {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); });
    const c = document.createElement('canvas'), side = Math.min(img.width, img.height);
    c.width = c.height = Math.min(600, side);
    const ctx = c.getContext('2d'); ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86));
  }
  async function staffCard(main, id) {
    const boss = isBoss(), isNew = id === 'new';
    if (isNew && !boss) return go('#/staff/team');
    const p = isNew ? { id: crypto.randomUUID(), role: 'master', first_name: '', last_name: '', middle_name: '', is_active: true, is_bookable: true, notify: { new: true, cancel: true, move: true, tg: true }, sort: 100 } : Staff.byId(id);
    if (!p) { main.innerHTML = '<div class="card empty">Співробітника не знайдено</div>'; return; }
    const self = p.id === S().me.id, can = boss || self;
    const roleOk = boss && !self && (p.role !== 'owner' || Staff.isOwner());   // картку власниці (роль, доступ) змінює лише власниця
    const pct = Staff.payPct(p.id), nt = p.notify || {};
    const myS = S().ms.filter((m) => m.staff_id === p.id && m.is_active);
    const svcs = S().services.filter((s) => s.is_active || myS.some((m) => m.service_id === s.id));
    const age = ageOf(p.birth_date);
    let monthStat = '';
    if (!isNew && (boss || self)) {
      const [f, t] = tsRange(...monthRange(curMonth()));
      const [{ data }, tips] = await Promise.all([sb.from('payments').select('amount,commission,appointments(client_id,starts_at)').eq('staff_id', p.id).gte('paid_at', f).lt('paid_at', t), tipsLoad(f, t, p.id)]);
      if (data) monthStat = `<div class="kpis mt" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))"><div class="kpi"><div class="l">Візитів цього місяця</div><div class="v">${payVis(data)}</div></div>
        <div class="kpi"><div class="l">Виторг</div><div class="v">${money(data.reduce((a, x) => a + +x.amount, 0))}</div></div><div class="kpi"><div class="l">Заробіток</div><div class="v">${money(data.reduce((a, x) => a + +x.commission, 0) + tipOf(tips))}</div>${tipOf(tips) ? `<div class="d mut">з них чайові ${money(tipOf(tips))}</div>` : ''}</div></div>`;
    }
    const roleOpts = ['master', 'admin', 'owner'].filter((r) => r !== 'owner' || Staff.isOwner() || p.role === 'owner');
    const bot = S().settings.tg_bot;
    // «назад» — туди, звідки відкрили картку (календар, дашборд, персонал); інакше власниці/адміну — список персоналу
    const back = prevHash.startsWith('#/staff') && !prevHash.startsWith('#/staff/team/') ? prevHash : boss ? '#/staff/team' : '';
    const backTip = /^#\/staff\/?(cal|$)/.test(back) ? 'Назад до календаря' : back.startsWith('#/staff/team') ? 'Назад до списку персоналу' : 'Назад';
    main.innerHTML = `<div class="pg-h">${back ? `<a class="btn ico" href="${back}" title="${backTip}">${IC.back}</a>` : ''}<h1>${isNew ? 'Новий співробітник' : esc(fullName(p))}</h1>${!isNew && boss && p.id !== S().me.id && p.is_active && !S().viewAs ? `<a class="btn sm" href="${location.pathname}?as=${p.id}#/staff/cal" target="_blank" rel="noopener" title="Відкрити в новій вкладці панель так, як її бачить ${esc(p.first_name)} (зміни в цьому режимі вимкнено)">👁 Як бачить ${esc(p.first_name)}</a>` : ''}</div>
      <div class="card"><div class="row wrap" style="gap:16px">
        <div style="text-align:center"><div id="ph-box">${avatar(p, 'xl')}</div>${can ? `<label class="btn sm mt" title="Завантажити фото (буде обрізано квадратом)">📷 Фото<input type="file" accept="image/*" id="ph-in" hidden></label>` : ''}</div>
        <div class="grow" style="min-width:220px"><div class="three"><div><label class="lb" for="f-ln">Прізвище</label><input class="inp" id="f-ln" value="${esc(p.last_name)}" ${can ? '' : 'disabled'}></div>
          <div><label class="lb" for="f-fn">Імʼя <span class="req">*</span></label><input class="inp" id="f-fn" value="${esc(p.first_name)}" ${can ? '' : 'disabled'}></div>
          <div><label class="lb" for="f-mn">По батькові</label><input class="inp" id="f-mn" value="${esc(p.middle_name)}" ${can ? '' : 'disabled'}></div></div>
          <div class="three"><div><label class="lb" for="f-bd">Дата народження</label><input class="inp" type="date" id="f-bd" value="${p.birth_date || ''}" ${can ? '' : 'disabled'}></div>
          <div><label class="lb">Вік</label><div class="inp" style="background:var(--ro)" id="f-age" title="Рахується автоматично з дати народження">${age != null ? age + ' ' + plural(age, 'рік', 'роки', 'років') : '—'}</div></div>
          <div><label class="lb" for="f-ex">Досвід / посада</label><input class="inp" id="f-ex" value="${esc(p.experience || '')}" placeholder="напр. Топ майстер, 5 років" ${can ? '' : 'disabled'}></div></div></div></div>
        <label class="lb" for="f-bio">Опис (бачать клієнти)</label><textarea class="inp" id="f-bio" rows="2" maxlength="300" ${can ? '' : 'disabled'}>${esc(p.bio || '')}</textarea>
        ${monthStat}</div>
      <div class="dgrid">
        <div class="card"><h3>Контакти</h3>
          <label class="lb" for="f-ph">Телефон</label><input class="inp" id="f-ph" type="tel" value="${esc(p.phone || '')}" placeholder="+380…" ${can ? '' : 'disabled'}>
          <label class="lb" for="f-tg">Нікнейм Telegram</label><input class="inp" id="f-tg" value="${esc(p.telegram || '')}" placeholder="@nickname" ${can ? '' : 'disabled'}>
          <label class="lb" for="f-em">Пошта</label><input class="inp" id="f-em" type="email" value="${esc(p.email || '')}" ${can ? '' : 'disabled'}></div>
        <div class="card"><h3>Робота</h3>
          <div class="two"><div><label class="lb" for="f-sd">Початок роботи в салоні</label><input class="inp" type="date" id="f-sd" value="${p.start_date || ''}" ${boss ? '' : 'disabled'}></div>
          <div><label class="lb">Стаж у салоні</label><div class="inp" style="background:var(--ro)">${p.start_date ? esc(sinceTxt(p.start_date)) : '—'}</div></div></div>
          <div class="two">${money$() || self ? `<div><label class="lb" for="f-pct">Відсоток від чеку, %</label><input class="inp" type="number" min="0" max="100" step="0.5" id="f-pct" value="${num(pct).replace(',', '.')}" ${boss && money$() ? '' : 'disabled'} title="${boss && money$() ? 'Скільки відсотків від суми оплати отримує майстер' : 'Встановлює власниця'}"></div>` : ''}
          <div><label class="lb" for="f-role">Роль</label><select class="inp" id="f-role" ${roleOk ? '' : 'disabled'} title="${p.role === 'owner' && !Staff.isOwner() ? 'Роль власниці змінює лише власниця' : 'Власниця і адмін керують усім; адміну власниця може вимкнути доступ до грошей'}">${roleOpts.map((r) => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select></div></div>
          <div class="col mt"><label class="sw" title="Чи показувати майстра клієнтам для онлайн-запису"><input type="checkbox" id="f-bk" ${p.is_bookable ? 'checked' : ''} ${boss ? '' : 'disabled'}><i></i><span class="b">Приймає записи клієнтів</span></label>
          <label class="sw" title="Вимкніть, якщо людина більше не працює — історія збережеться"><input type="checkbox" id="f-ac" ${p.is_active ? 'checked' : ''} ${roleOk ? '' : 'disabled'}><i></i><span class="b">Працює в салоні</span></label>
          ${Staff.isOwner() && !self ? `<label class="sw" id="f-mw" ${p.role === 'admin' ? '' : 'hidden'} title="Вимкніть, щоб адмін не бачив виторг, прибуток, витрати й заробіток майстрів (записи, клієнтів і закриття візитів — бачить)"><input type="checkbox" id="f-mon" ${p.see_money !== false ? 'checked' : ''}><i></i><span class="b">Бачить гроші</span></label>` : ''}
          ${p.role === 'owner' && !Staff.isOwner() ? '<div class="hint">Роль, доступ і вхід власниці змінює лише власниця.</div>' : ''}</div>
          ${!isNew ? `<a class="btn wide mt" href="#/staff/sched/${p.id}" title="Години роботи, вихідні, закритий час">${IC.clock} Графік роботи</a>` : ''}</div>
        <div class="card full"><h3>Послуги, які виконує ${boss ? '' : '<span class="mut sm" style="font-weight:600">(змінює власниця)</span>'}</h3>
          ${(() => { // спершу послуги, які майстер виконує, потім усі інші (по категоріях, згорнуто)
            const row = (s) => { const x = myS.find((m) => m.service_id === s.id);
              return `<div class="ms-row" data-nm="${esc(s.name.toLowerCase())}"><input type="checkbox" data-sv="${s.id}" ${x ? 'checked' : ''} ${boss ? '' : 'disabled'} title="Виконує «${esc(s.name)}»"><span class="ell sm b">${esc(s.name)}</span>
              <input class="inp" type="number" min="5" step="5" data-su="${s.id}" value="${x ? x.dur : s.dur}" ${boss ? '' : 'disabled'} title="Тривалість, хв"><input class="inp" type="number" min="0" step="10" data-sp="${s.id}" value="${x ? +x.price : +s.price}" ${boss ? '' : 'disabled'} title="Ціна, ₴"></div>`; };
            const byCat = (l) => [...new Set(l.map((s) => s.category))].map((c) => `<div class="ms-cat"><div class="s-cat ms-ch">${esc(c)}${boss ? `<button type="button" class="ms-all" data-all title="Позначити або зняти всі послуги категорії «${esc(c)}»">вибрати всі</button>` : ''}</div>`
              + l.filter((s) => s.category === c).map(row).join('') + '</div>').join('');
            const mine = svcs.filter((s) => myS.some((m) => m.service_id === s.id)), rest = svcs.filter((s) => !mine.includes(s));
            return (svcs.length > 8 ? `<div class="search ms-q">${IC.search}<input class="inp" id="ms-q" placeholder="Пошук послуги" autocomplete="off"></div>` : '')
              + (mine.length ? `<div class="ms-grp">✓ Виконує <span class="mut">· ${mine.length}</span></div><div id="ms-mine">${byCat(mine)}</div>` : `<div class="mut sm" style="margin-top:6px">Ще не вибрано жодної послуги — позначте нижче.</div>`)
              + (rest.length ? `<button type="button" class="ms-grp other" id="ms-tg" aria-expanded="${mine.length ? 'false' : 'true'}" title="Показати або сховати послуги, яких цей майстер не виконує"><span>Інші послуги салону <span class="mut">· ${rest.length}</span></span><span class="ms-tgl">${mine.length ? 'Показати ▾' : 'Сховати ▴'}</span></button><div id="ms-rest" ${mine.length ? 'hidden' : ''}>${byCat(rest)}</div>` : '')
              + '<div class="empty" id="ms-none" hidden>Послуг не знайдено</div>'; })()}
          <div class="hint">Колонки: тривалість (хв) і ціна (₴) саме в цього майстра.</div></div>
        <div class="card"><h3>Сповіщення</h3>
          <div class="col">${[['new', 'Нові записи'], ['cancel', 'Скасування'], ['move', 'Перенесення'], ['confirm', 'Клієнт підтвердив візит (✅ у боті)'], ['daily', 'Розклад на день зранку (у Telegram)'], ['close', 'Ввечері: «чи закрила записи?» (у Telegram)'], ['tomorrow', 'Ввечері: записи на завтра (у Telegram)'], ['unclosed', 'Зранку: незакриті записи (у Telegram)'], ...('task_hour' in (S().settings || {}) ? [['task', 'Завдання й нагадування (у Telegram)']] : []), ['open', 'З 22-го: «відкрий графік на наступний місяць» (у Telegram)'], ['report', '1 числа: звіт за місяць з Excel (лише власниця / адмін)'], ['weekly', 'Понеділок: підсумок тижня (лише власниця / адмін)'], ['dsum', 'Ввечері: підсумок дня (лише власниця / адмін)'], ['backup', 'Неділя: резервна копія бази в Excel (лише власниця / адмін)'], ['self', 'Мої власні дії (записала, перенесла, скасувала) — теж у Telegram']].map(([k, n]) => `<label class="sw" ${k === 'report' || k === 'weekly' || k === 'dsum' || k === 'backup' ? `data-boss-nt ${p.role === 'master' ? 'hidden' : ''}` : ''} title="Отримувати сповіщення: ${n.toLowerCase()}"><input type="checkbox" data-nt="${k}" ${(k === 'self' ? nt[k] === true : nt[k] !== false) ? 'checked' : ''} ${can ? '' : 'disabled'}><i></i><span>${n}</span></label>`).join('')}
          <label class="sw" title="Дублювати сповіщення в Telegram"><input type="checkbox" data-nt="tg" ${nt.tg !== false ? 'checked' : ''} ${can ? '' : 'disabled'}><i></i><span>Надсилати в Telegram</span></label>
          <label class="sw" title="Кнопки й посилання з бота відкриватимуть СРМ за запасною адресою. Увімкніть, якщо основний сайт не відкривається через мобільний інтернет"><input type="checkbox" data-nt="alt" ${nt.alt === true ? 'checked' : ''} ${can ? '' : 'disabled'}><i></i><span>Посилання з бота — на запасну адресу <span class="mut sm">(якщо сайт не відкривається через мобільний інтернет)</span></span></label></div>
          <div class="hint">${p.role === 'master' ? 'Майстер отримує сповіщення лише про свої записи, а зранку — розклад лише своїх записів.' : 'Власниця й адмін отримують сповіщення про всі записи, а зранку — розклад усього салону.'}</div>
          ${!isNew && bot ? `<div class="sect"><h3>${IC.tg.replace('<svg', '<svg width="18" height="18"')} Telegram ${p.tg_chat_id ? '<span class="pill done">підключено</span>' : '<span class="pill g">не підключено</span>'}</h3>
            ${self || Staff.isOwner() || (boss && p.role !== 'owner') ? `<div class="row wrap">${self ? `<a class="btn sm ${p.tg_chat_id ? '' : 'pri'}" id="tg-open" href="https://t.me/${esc(bot)}" target="_blank" rel="noopener" title="Відкрити бота і натиснути Start">${p.tg_chat_id ? 'Перепідключити' : 'Підключити'}</a>` : ''}
              ${boss && !self ? `<button class="btn sm ${p.tg_chat_id ? '' : 'pri'}" id="tg-share" title="Надіслати посилання співробітнику (Telegram, Viber…) — він відкриє його на своєму телефоні">📤 Надіслати посилання</button><button class="btn sm" id="tg-copy" title="Скопіювати посилання, щоб надіслати співробітнику">Скопіювати посилання</button>` : ''}
              ${self && p.tg_chat_id ? '<button class="btn sm" id="tg-test" title="Надіслати перевірне повідомлення собі в Telegram">Надіслати тест</button>' : ''}
              ${boss && p.tg_chat_id ? '<button class="btn sm red" id="tg-off" title="Відʼєднати Telegram від цієї картки">Відʼєднати</button>' : ''}</div>
            ${!self ? `<div class="hint" style="margin-bottom:0">Посилання має відкрити <b>${esc(p.first_name || 'співробітник')}</b> на своєму телефоні. Якщо відкрити його у своєму Telegram, сповіщення цієї людини приходитимуть вам, а не їй.</div>` : ''}` : ''}</div>` : ''}</div>
        <div class="card"><h3>${IC.lock} Вхід у програму</h3>
          ${can ? `<label class="lb" for="f-lg">Логін або пошта</label><input class="inp" id="f-lg" value="${esc(p.login || '')}" autocapitalize="off" spellcheck="false" placeholder="напр. polina" ${self || boss ? '' : 'disabled'}>
          <label class="lb" for="f-pw">${p.user_id ? 'Новий пароль' : 'Пароль'}</label><input class="inp" id="f-pw" type="text" autocomplete="new-password" placeholder="${p.user_id ? 'залиште порожнім, щоб не міняти' : 'щонайменше 4 символи'}">
          <button class="btn mt" id="f-login" title="Зберегти логін і пароль">${p.user_id ? 'Змінити вхід' : 'Створити вхід'}</button>
          <div class="hint">Без пошти: логін на кшталт <b>polina</b>. Персонал може входити й за спільним посиланням швидкого входу (Налаштування).</div>` : ''}</div>
      </div>
      ${can ? `<div class="row mt2" style="justify-content:flex-end;gap:10px"><button class="btn pri lg" id="f-save" title="Зберегти картку">${isNew ? 'Створити співробітника' : 'Зберегти зміни'}</button></div>` : ''}`;
    if (self && ls.get('pwHint', 0)) {   // прийшли за посиланням «встановити пароль»
      ls.set('pwHint', 0); const f = $('#f-pw', main);
      if (f) setTimeout(() => { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); f.focus(); f.classList.add('err'); toast('Впишіть новий пароль і натисніть «Змінити вхід»', 'ok', 6000); }, 300);
    }
    // послуги в картці: згорнути / розгорнути «Інші», «вибрати всі» по категорії, пошук
    const msTg = $('#ms-tg', main), msRest = $('#ms-rest', main);
    const msOpen = (on) => { if (!msTg) return; msRest.hidden = !on; msTg.setAttribute('aria-expanded', on); $('.ms-tgl', msTg).textContent = on ? 'Сховати ▴' : 'Показати ▾'; };
    if (msTg) msTg.onclick = () => msOpen(msRest.hidden);
    const allLbl = (cat) => { const b = $('[data-all]', cat); if (!b) return; const cb = $$('.ms-row:not([hidden]) [data-sv]', cat); b.textContent = cb.length && cb.every((x) => x.checked) ? 'зняти всі' : 'вибрати всі'; };
    $$('.ms-cat', main).forEach((cat) => { allLbl(cat);
      const b = $('[data-all]', cat); if (b) b.onclick = () => { const cb = $$('.ms-row:not([hidden]) [data-sv]', cat), on = !cb.every((x) => x.checked); cb.forEach((x) => (x.checked = on)); allLbl(cat); };
      $$('[data-sv]', cat).forEach((x) => x.addEventListener('change', () => allLbl(cat))); });
    const msQ = $('#ms-q', main); if (msQ) { const wasOpen = () => msTg && !msRest.hidden; let keep = null;
      msQ.oninput = () => { const q = msQ.value.trim().toLowerCase();
        if (q && keep === null) keep = wasOpen(); if (!q && keep !== null) { msOpen(keep); keep = null; } else if (q) msOpen(true);
        let n = 0; $$('.ms-cat', main).forEach((cat) => { let k = 0; $$('.ms-row', cat).forEach((r) => { const show = !q || r.dataset.nm.includes(q); r.hidden = !show; if (show) k++; }); cat.hidden = !k; n += k; allLbl(cat); });
        $('#ms-none', main).hidden = !!n; }; }
    let photo = p.photo_url || null;
    $('#f-bd', main).onchange = (e) => { const a = ageOf(e.target.value); $('#f-age', main).textContent = a != null ? a + ' ' + plural(a, 'рік', 'роки', 'років') : '—'; };
    const phIn = $('#ph-in', main); if (phIn) phIn.onchange = async () => {
      const f = phIn.files[0]; if (!f) return;
      try {
        const blob = await resizePhoto(f); const path = `staff/${p.id}-${Date.now()}.jpg`;
        const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true }); if (error) throw error;
        photo = sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
        $('#ph-box', main).innerHTML = avatar({ ...p, photo_url: photo }, 'xl');
        if (!isNew) { const { error: e2 } = await sb.from('staff').update({ photo_url: photo }).eq('id', p.id); if (e2) throw e2; await Staff.reload(); toast('Фото збережено'); }
      } catch (e) { toast(errMsg(e), 'bad'); }
    };
    // посилання «підключити Telegram» — з бази (update-22: одноразове, видно лише собі, власниці, адміну — не для власниць)
    let tgUrl = '';
    const tgLoad = async () => { if (tgUrl) return tgUrl; const { data, error } = await sb.rpc('staff_tg_link', { p_staff: p.id });
      const link = !error && data ? data : p.tg_link; if (!link) return ''; tgUrl = `https://t.me/${bot}?start=s_${link}`; const a = $('#tg-open', main); if (a) a.href = tgUrl; return tgUrl; };
    if ($('#tg-open', main)) tgLoad();
    const tgs = $('#tg-share', main); if (tgs) tgs.onclick = async () => { try { const u = await tgLoad(); if (!u) throw 0;
      const text = `${p.first_name || ''}, підключи, будь ласка, сповіщення NaNa studio в Telegram: відкрий посилання на своєму телефоні й натисни «Start».`;
      if (navigator.share) { try { await navigator.share({ text, url: u }); } catch (e) { if (e && e.name === 'AbortError') return; throw e; } }
      else { await navigator.clipboard.writeText(text + '\n' + u); toast('Посилання скопійовано — надішліть його ' + (p.first_name || 'співробітнику')); }
    } catch (e) { toast('Не вдалося — скористайтеся «Скопіювати посилання»', 'bad'); } };
    const tgc = $('#tg-copy', main); if (tgc) tgc.onclick = async () => { try { const u = await tgLoad(); if (!u) throw 0; await navigator.clipboard.writeText(u); toast('Посилання скопійовано — надішліть його співробітнику'); } catch (e) { toast('Не вдалося скопіювати', 'bad'); } };
    const tgt = $('#tg-test', main); if (tgt) tgt.onclick = () => busy(tgt, async () => {
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(SB_URL + '/functions/v1/tg-bot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: SB_KEY }, body: JSON.stringify({ action: 'test' }) });
      const j = await r.json().catch(() => ({})); r.ok ? toast('Надіслано — перевірте Telegram') : toast(j.error || 'Не вдалося', 'bad');
    });
    const tgo = $('#tg-off', main); if (tgo) tgo.onclick = async () => { if (!(await confirmBox(`Відʼєднати Telegram від картки «${fullName(p) || p.first_name || ''}»?`, { ok: 'Відʼєднати', danger: true, sub: 'Сповіщення цієї людини перестануть приходити в Telegram, доки вона не підключиться знову.' }))) return;
      const { error } = await sb.from('staff').update({ tg_chat_id: null }).eq('id', p.id); if (error) return toast(errMsg(error), 'bad'); await Staff.reload(); toast('Відʼєднано'); staffCard(main, p.id); };
    const lg = $('#f-login', main); if (lg) lg.onclick = () => busy(lg, async () => {
      if (isNew) return toast('Спершу створіть співробітника', 'bad');
      const login = $('#f-lg', main).value.trim(), pw = $('#f-pw', main).value;
      const { error } = await sb.rpc('staff_set_login', { p_staff: p.id, p_login: login, p_password: pw || null });
      if (error) return toast(errMsg(error), 'bad', 5000);
      await Staff.reload(); $('#f-pw', main).value = ''; toast('Вхід збережено' + (pw ? ' — новий пароль діє' : ''));
    });
    // звіт за місяць і підсумок тижня — лише власниці й адміну: майстру ці перемикачі не показуємо
    const fr = $('#f-role', main); if (fr) fr.addEventListener('change', () => { $$('[data-boss-nt]', main).forEach((l) => (l.hidden = fr.value === 'master'));
      const mw = $('#f-mw', main); if (mw) mw.hidden = fr.value !== 'admin'; });
    // попередження, якщо вийти з картки, не зберігши зміни
    const snap = () => $$('input,select,textarea', main).filter((x) => !['ms-q', 'f-lg', 'f-pw', 'ph-in'].includes(x.id)).map((x) => (x.type === 'checkbox' ? x.checked : x.value)).join('\u0001') + '|' + photo;
    const snap0 = snap();
    const sv = $('#f-save', main);
    const doSave = async (leaving = false) => {
      const fn = $('#f-fn', main).value.trim(); if (!fn) { $('#f-fn', main).classList.add('err'); return toast('Вкажіть імʼя', 'bad'); }
      const phone = $('#f-ph', main).value.trim(); if (phone && !normPhone(phone)) return toast('Перевірте телефон', 'bad');
      const notify = {}; $$('[data-nt]', main).forEach((c) => (notify[c.dataset.nt] = c.checked));
      const row = { first_name: fn, last_name: $('#f-ln', main).value.trim(), middle_name: $('#f-mn', main).value.trim(), birth_date: $('#f-bd', main).value || null,
        experience: $('#f-ex', main).value.trim() || null, bio: $('#f-bio', main).value.trim() || null, phone: phone ? normPhone(phone) : null,
        telegram: $('#f-tg', main).value.trim().replace(/^@/, '') || null, email: $('#f-em', main).value.trim() || null, photo_url: photo, notify };
      if (boss) Object.assign(row, { start_date: $('#f-sd', main).value || null, is_bookable: $('#f-bk', main).checked });
      if (roleOk) Object.assign(row, { role: $('#f-role', main).value, is_active: $('#f-ac', main).checked });
      if ($('#f-mon', main) && S().staff.some((x) => 'see_money' in x)) row.see_money = $('#f-mon', main).checked;
      let r = isNew ? await sb.from('staff').insert({ id: p.id, ...row }) : await sb.from('staff').update(row).eq('id', p.id);
      if (r.error) return toast(errMsg(r.error), 'bad');
      if (boss) {
        if (money$() && $('#f-pct', main)) { const pv = Math.min(100, Math.max(0, +$('#f-pct', main).value || 0));
          r = await sb.from('staff_pay').upsert({ staff_id: p.id, commission_pct: pv }); if (r.error) return toast(errMsg(r.error), 'bad'); }
        const up = [], del = [];
        $$('[data-sv]', main).forEach((c) => { const sid = c.dataset.sv;
          if (c.checked) up.push({ staff_id: p.id, service_id: sid, dur: Math.max(5, +$(`[data-su="${sid}"]`, main).value || 60), price: Math.max(0, +$(`[data-sp="${sid}"]`, main).value || 0), is_active: true });
          else if (S().ms.some((m) => m.staff_id === p.id && m.service_id === sid)) del.push(sid); });
        if (up.length) { r = await sb.from('master_services').upsert(up); if (r.error) return toast(errMsg(r.error), 'bad'); }
        if (del.length) { r = await sb.from('master_services').delete().eq('staff_id', p.id).in('service_id', del); if (r.error) return toast(errMsg(r.error), 'bad'); }
        if (isNew && row.is_bookable) await sb.from('work_hours').upsert([1, 2, 3, 4, 5, 6].map((d) => ({ staff_id: p.id, weekday: d, start_time: S().settings.open_time, end_time: S().settings.close_time })));
      }
      await Staff.reload(); toast(isNew ? 'Співробітника створено. Тепер задайте вхід у програму.' : 'Збережено');
      if (leaving) return true;
      leaveGuard = null; if (isNew) go('#/staff/team/' + p.id); else staffCard(main, p.id);
      return true;
    };
    if (sv && !isNew) watchDirty(main, sv, { skip: ['ms-q', 'f-lg', 'f-pw', 'ph-in'] });
    if (sv) { sv.onclick = () => busy(sv, () => doSave());
      leaveGuard = { hash: location.hash, dirty: () => sv.isConnected && snap() !== snap0, save: () => doSave(true) }; }
  }

  /* ================= НАЛАШТУВАННЯ ================= */
  // журнал змін (лише власниці): audit_feed — послуги, персонал, налаштування, оплати, витрати, видалені фото + важливі дії із записами
  function auditSheet() {
    const AREAS = ['Записи', 'Послуги', 'Персонал', 'Оплати', 'Витрати', 'Зарплата', 'Налаштування', 'Клієнти', 'Фото'];
    const PER = [['1', 'Сьогодні'], ['7', '7 днів'], ['30', '30 днів'], ['90', '90 днів']];
    let days = '7', area = '', q = '', rows = null;
    const s = sheet({ title: '📜 Журнал змін', wide: true, body: `<div class="chips mb" id="au-p">${PER.map(([v, t]) => `<button class="chip ${v === days ? 'on' : ''}" data-p="${v}">${t}</button>`).join('')}</div>
      <div class="chips scroll mb" id="au-a"><button class="chip on" data-a="">Усе</button>${AREAS.map((a) => `<button class="chip" data-a="${a}">${a}</button>`).join('')}</div>
      <input class="inp mb" id="au-q" placeholder="Пошук: імʼя, послуга, клієнт…" autocomplete="off"><div id="au-l"><div class="spin"></div></div>` });
    const kt = (iso) => new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(iso));
    const draw = () => { const el = $('#au-l', s.el); if (!rows) return;
      const ql = q.toLowerCase(), l = rows.filter((r) => (!area || r.area === area) && (!ql || [r.who, r.label, r.what].join(' ').toLowerCase().includes(ql)));
      if (!l.length) { el.innerHTML = '<div class="empty">За цей період змін немає</div>'; return; }
      let last = ''; el.innerHTML = l.map((r) => { const d = dayOf(r.at), h = d !== last ? `<div class="au-d">${esc(relDay(d))}</div>` : ''; last = d;
        return h + `<div class="au-r"><div class="au-t">${kt(r.at)}</div><div class="grow"><div><b>${esc(r.who || '—')}</b> <span class="pill g">${esc(r.area)}</span> <span class="b">${esc(r.label || '')}</span></div>
          <div class="sm au-w">${esc(r.what)}</div></div></div>`; }).join('') + (l.length >= 2000 ? '<div class="hint">Показано останні 2000 змін — оберіть коротший період.</div>' : ''); };
    const load = async () => { rows = null; $('#au-l', s.el).innerHTML = '<div class="spin"></div>';
      const { data, error } = await sb.rpc('audit_feed', { p_from: addDays(today(), 1 - +days), p_to: today() });
      if (error) { $('#au-l', s.el).innerHTML = `<div class="empty">${/audit_feed|PGRST202/.test(error.message) ? 'Спершу потрібне оновлення бази 21' : esc(errMsg(error))}</div>`; return; }
      rows = (data || []).map((r) => ({ ...r, what: (r.what || '').replace(/\bphoto_on\b/, 'фото до і після') })); draw(); };
    $$('[data-p]', s.el).forEach((b) => (b.onclick = () => { days = b.dataset.p; $$('[data-p]', s.el).forEach((x) => x.classList.toggle('on', x === b)); load(); }));
    $$('[data-a]', s.el).forEach((b) => (b.onclick = () => { area = b.dataset.a; $$('[data-a]', s.el).forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    $('#au-q', s.el).oninput = (e) => { q = e.target.value.trim(); draw(); };
    load();
  }
  async function settings(main) {
    const s = S().settings;
    const { data: tl } = await sb.rpc('team_link');
    const teamUrl = shareBase() + '#/team/' + tl.token, bookUrl = shareBase();
    const { count: demoN } = await sb.from('appointments').select('id', { count: 'exact', head: true }).eq('demo', true);
    let methods = [...(s.pay_methods || [])];
    // коли бот востаннє надсилав (дати *_sent у settings); ⚠️ — якщо увімкнено, а надсилань давно не було
    const TGL = { daily: ['daily_sent', 'daily_hour', 2, 'надіслано'], dsum: ['dsum_sent', 'dsum_hour', 2, 'надіслано'], tomorrow: ['tomorrow_sent', 'tomorrow_hour', 2, 'надіслано'], unclosed: ['unclosed_sent', 'unclosed_hour', 2, 'надіслано'], stock: ['stock_sent', 'stock_hour', 2, 'перевірка'], close: ['close_sent', 'close_hour', 2, 'надіслано'], report: ['report_sent', 'report_on', 32, 'автоматично'],
      weekly: ['weekly_sent', 'weekly_on', 8, 'автоматично'], backup: ['backup_sent', 'backup_on', 8, 'надіслано'], nudge: ['nudge_sent', 'nudge1_days', 2, 'перевірка'], open: ['open_sent', 'open_day', 0, 'нагадування'] };
    const tgLastTxt = (key, d) => { const [, on, warnD, w] = TGL[key];
      const enabled = key === 'nudge' ? (s.nudge1_days != null || s.nudge2_days != null) : (typeof s[on] === 'boolean' ? s[on] : s[on] != null);
      if (!d) return [enabled ? 'ще не надсилалось' : '', false];
      const n = Math.round((Date.parse(today()) - Date.parse(d)) / 864e5);
      const when = n <= 0 ? 'сьогодні' : n === 1 ? 'вчора' : fmtDay(d, { day: 'numeric', month: 'long' });
      return [`${w}: ${when}`, enabled && warnD && n > warnD]; };
    const tgLast = (key, d = s[TGL[key][0]]) => { const [t, bad] = tgLastTxt(key, d);
      return `<div class="xs tg-l ${bad ? 'warn' : 'mut'}" title="${bad ? 'Давно не було надсилань — перевірте, чи працює бот' : 'Коли бот востаннє надсилав це автоматично'}">${bad ? '⚠️ ' : ''}${t}</div>`; };
    main.innerHTML = `<div class="pg-h"><h1>Налаштування</h1></div><div class="dgrid scols" style="margin-top:0">
      <div class="scol">
      <div class="card"><h3>Салон</h3>
        <label class="lb" for="s-n">Назва</label><input class="inp" id="s-n" value="${esc(s.salon_name)}">
        <label class="lb" for="s-a">Адреса</label><input class="inp" id="s-a" value="${esc(s.address || '')}">
        <div class="two"><div><label class="lb" for="s-p">Телефон</label><input class="inp" id="s-p" type="tel" value="${esc(s.phone || '')}"></div><div><label class="lb" for="s-i">Instagram</label><input class="inp" id="s-i" value="${esc(s.instagram || '')}"></div></div>
        <label class="lb" for="s-u">Адреса сайту (для посилань у Telegram)</label><input class="inp" id="s-u" value="${esc(s.site_url || '')}" placeholder="https://…"></div>
      <div class="card"><h3>Правила онлайн-запису</h3>
        <div class="two"><div><label class="lb" for="s-o">Салон працює з</label><input class="inp" type="time" step="600" id="s-o" value="${s.open_time.slice(0, 5)}"></div><div><label class="lb" for="s-c">до</label><input class="inp" type="time" step="600" id="s-c" value="${s.close_time.slice(0, 5)}"></div></div>
        <div class="two"><div><label class="lb" for="s-l">Останній запис о</label><input class="inp" type="time" step="600" id="s-l" value="${s.last_start.slice(0, 5)}" title="Пізніше цього часу клієнти онлайн не запишуться"></div>
        <div><label class="lb" for="s-st">Вільний час кожні, хв</label><select class="inp" id="s-st" title="Як часто клієнтки бачать вільний час в онлайн-записі: 15 — це 10:00, 10:15, 10:30… У програмі для команди час точний до 5 хвилин">${[5, 10, 15, 20, 30, 60].map((v) => `<option ${v === s.step_min ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
        <div class="two"><div><label class="lb" for="s-b">Перерва між клієнтами, хв</label><input class="inp" type="number" min="0" max="120" step="5" id="s-b" value="${s.buffer_min}"></div>
        <div><label class="lb" for="s-ld">Не раніше ніж за, год</label><input class="inp" type="number" min="0" max="72" step="0.5" id="s-ld" value="${s.lead_min / 60}" title="Мінімум часу між записом і початком послуги"></div></div>
        <div class="two"><div><label class="lb" for="s-md">Запис наперед, днів</label><input class="inp" type="number" min="1" max="365" id="s-md" value="${s.max_days}"></div>
        <div><label class="lb" for="s-ch">Скасування онлайн до, год</label><input class="inp" type="number" min="0" max="72" id="s-ch" value="${s.cancel_hours}"></div></div>
        <div class="two"><div><label class="lb" for="s-sd">«Застарілий» клієнт після, днів</label><input class="inp" type="number" min="7" max="720" id="s-sd" value="${s.stale_days}"></div>
        <div><label class="lb" for="s-rh">Нагадування клієнтам за, год</label><input class="inp" id="s-rh" value="${(s.remind_hours || []).join(', ')}" placeholder="24, 2" title="Через кому, напр. 24, 2"></div></div>
      </div>
      <div class="card"><h3>Оплата</h3><label class="lb">Способи оплати</label><div class="chips" id="s-pm"></div>
        <div class="row mt"><input class="inp" id="s-pmn" placeholder="Новий спосіб, напр. Термінал"><button class="btn" id="s-pma" title="Додати спосіб оплати">${IC.plus}</button></div>
        <label class="lb" for="s-pl">Посилання для оплати за QR</label><input class="inp" id="s-pl" value="${esc(s.pay_link || '')}" placeholder="напр. посилання на банку Monobank">
        <div class="hint">Коли майстер обирає оплату «QR», на екрані зʼявиться QR-код з цим посиланням.</div>
        ${'photo_on' in s ? `<label class="lb" for="s-pho">Фото до і після (фотозвітність)</label><select class="inp" id="s-pho" title="Чи просити фото роботи, коли майстриня завершує візит"><option value="1" ${s.photo_on ? 'selected' : ''}>просити при оплаті; без фото — вказати причину</option><option value="0" ${s.photo_on ? '' : 'selected'}>вимкнено</option></select>
        <div class="hint">У візитах власниць фото не просимо — за бажанням їх можна додати в картці запису. Фото бачать власниці й адмін, майстриня — лише своїх робіт. Видалити фото можуть лише власниці. Якщо вимкнути — зроблені фото зберігаються, але ховаються.</div>` : ''}</div>
      ${Staff.isOwner() ? `<div class="card"><h3>Журнал змін</h3>
        <div class="hint" style="margin-top:-4px">Хто й коли змінював ціни, послуги, персонал і ролі, налаштування, оплати й витрати, скасовував записи чи давав знижки. Бачать лише власниці.</div>
        <button class="btn wide mt" id="s-audit" title="Відкрити журнал змін за період">📜 Відкрити журнал</button></div>` : ''}
      <div class="card" id="s-use"><h3>Місце в базі</h3><div class="mut sm">Рахую…</div></div>
      </div>
      <div class="scol">
      <div class="card"><h3>Посилання на запис</h3><div class="hint mb">Вставте ці посилання в Instagram (у шапку профілю й кнопку «Записатися») і в профіль Google Maps (поле «Сайт» / «Запис»). Тоді на дашборді в плитці «Записи» буде видно, скільки записів прийшло звідки.</div>
        ${[['insta', '📸 Instagram'], ['gmaps', '📍 Google Maps'], ['tiktok', '🎵 TikTok'], ['facebook', '👍 Facebook']].map(([k, n]) => { const u = shareBase() + '?from=' + k;
          return `<div class="row ref-ln" style="gap:8px;margin-top:8px"><b class="sm" style="width:118px;flex:none">${n}</b><input class="inp" readonly value="${esc(u)}" onclick="this.select()" style="flex:1;min-width:0"><button class="btn sm" data-cp="${esc(u)}" title="Скопіювати посилання">📋</button></div>`; }).join('')}</div>
      <div class="card tg-set"><h3>Telegram-бот: сповіщення й звіти</h3>
        <div class="hint" style="margin-top:-4px">Що й коли бот надсилає майстриням і вам. Натисніть рядок, щоб змінити. Кнопки «зараз» надсилають одразу — щоб перевірити.</div>
        ${'daily_hour' in s ? `<details class="tg-it" data-tg="daily"><summary><div class="grow"><b>Розклад на день</b>${tgLast('daily')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-dh">Розклад на день у Telegram о</label><select class="inp" id="s-dh" title="Зранку кожен з підключеним ботом отримує розклад: майстриня — свої записи, власниця й адмін — усі">
          <option value="" ${s.daily_hour == null ? 'selected' : ''}>не надсилати</option>${[6, 7, 8, 9, 10, 11, 12].map((h) => `<option value="${h}" ${+s.daily_hour === h && s.daily_hour != null ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-dn" title="Надіслати розклад на сьогодні всім, хто підключив бота, — зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Майстриня отримує лише свої записи на сьогодні, власниця й адмін — усі. Якщо записів немає — повідомлення не приходить.</div></div></details>` : ''}
        ${'close_hour' in s ? `<details class="tg-it" data-tg="close"><summary><div class="grow"><b>Вечірня перевірка записів</b>${tgLast('close')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-clh">Вечірня перевірка записів о</label><select class="inp" id="s-clh" title="Кожна майстриня, у якої сьогодні були записи, отримує в Telegram питання з кнопкою «Так, усе закрила». Бот перевіряє, чи не лишилось незавершених записів">
          <option value="" ${s.close_hour == null ? 'selected' : ''}>не питати</option>${[17, 18, 19, 20, 21, 22, 23].map((h) => `<option value="${h}" ${+s.close_hour === h && s.close_hour != null ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-cln" title="Надіслати перевірку за сьогодні зараз — тим, у кого сьогодні були записи">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Після кнопки «Так, усе закрила» бот перевіряє, чи всі записи за день «Завершено» або «Не прийшла». Якщо ні — пише, які саме, і просить натиснути «Готово» ще раз.</div></div></details>` : ''}
        ${'tomorrow_hour' in s ? `<details class="tg-it" data-tg="tomorrow"><summary><div class="grow"><b>Записи на завтра</b>${tgLast('tomorrow')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-tmh">Записи на завтра в Telegram о</label><select class="inp" id="s-tmh" title="Увечері кожній майстрині — її записи на завтра, власниці й адміну — усі записи салону на завтра">
          <option value="" ${s.tomorrow_hour == null ? 'selected' : ''}>не надсилати</option>${[18, 19, 20, 21, 22, 23].map((h) => `<option value="${h}" ${+s.tomorrow_hour === h && s.tomorrow_hour != null ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-tmn" title="Надіслати собі в Telegram записи на завтра зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Майстриня отримує лише свої записи на завтра (з телефонами клієнток), власниця й адмін — усі, по майстринях. Якщо завтра записів немає — нічого не приходить. Вимкнути для когось окремо — перемикач у картці співробітника.</div></div></details>` : ''}
        ${'unclosed_hour' in s ? `<details class="tg-it" data-tg="unclosed"><summary><div class="grow"><b>Незакриті записи зранку</b>${tgLast('unclosed')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-unh">Нагадування про незакриті записи о</label><select class="inp" id="s-unh" title="Зранку — список записів за минулі дні, які ще не позначені «Завершено» чи «Не прийшла»">
          <option value="" ${s.unclosed_hour == null ? 'selected' : ''}>не надсилати</option>${[7, 8, 9, 10, 11, 12].map((h) => `<option value="${h}" ${+s.unclosed_hour === h && s.unclosed_hour != null ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-unn" title="Надіслати собі в Telegram список незакритих записів зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Записи за минулі дні (до 60 днів), які досі «Записано». Майстриня бачить свої, власниця й адмін — усі. Якщо все закрито — нічого не приходить.</div></div></details>` : ''}
        ${'dsum_hour' in s ? `<details class="tg-it" data-tg="dsum"><summary><div class="grow"><b>Підсумок дня</b>${tgLast('dsum')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-dsh">Підсумок дня в Telegram о</label><select class="inp" id="s-dsh" title="Увечері власниці й адміну — одним повідомленням: скільки сьогодні завершено візитів, нових записів, перенесень і скасувань, по майстрах">
          <option value="" ${s.dsum_hour == null ? 'selected' : ''}>не надсилати</option>${[18, 19, 20, 21, 22, 23].map((h) => `<option value="${h}" ${+s.dsum_hour === h && s.dsum_hour != null ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-dsn" title="Надіслати підсумок за сьогодні собі в Telegram зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Підсумок зараз</button></div></div>
          <div class="hint">Завершені візити${money$() ? ', виторг і каса (скільки готівкою, скільки через QR, разом із чайовими)' : ''}, нові записи (скільки онлайн), перенесення, скасування (скільки клієнтом), неявки й незакриті записи — і коротко по кожній майстрині. Поки увімкнені тестові сповіщення, окремим рядком — демо-записи 🧪. Якщо є завдання, які чекають вашої перевірки, або прострочені, — рядок і про них. Якщо за день нічого не було — підсумок не надсилається.</div></div></details>` : ''}
        ${'stock_hour' in s ? `<details class="tg-it" data-tg="stock"><summary><div class="grow"><b>Матеріали закінчуються</b>${tgLast('stock')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-sth">Нагадування про матеріали о</label><select class="inp" id="s-sth" title="Раз на день власниці й адміну — які матеріали закінчуються (залишок не більший за мінімум у розділі «Матеріали»)">
          <option value="" ${s.stock_hour == null ? 'selected' : ''}>не надсилати</option>${[8, 9, 10, 11, 12, 18, 19, 20].map((h) => `<option value="${h}" ${+s.stock_hour === h && s.stock_hour != null ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-stn" title="Надіслати собі в Telegram усе, що зараз закінчується">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Матеріали, яких лишилось стільки, скільки мінімум, або менше (розділ «Матеріали»). Про кожен — один раз, доки не докупите. Якщо нічого не закінчується — нічого не приходить.</div></div></details>` : ''}
        ${'report_on' in s && money$() ? `<details class="tg-it" data-tg="report"><summary><div class="grow"><b>Щомісячний звіт</b>${tgLast('report')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-ro">Щомісячний звіт у Telegram</label><select class="inp" id="s-ro" title="1 числа о 10:00 власниці й адміну приходить Excel з клієнтками за минулий місяць і цифри (виторг, візити, нові клієнти)">
          <option value="1" ${s.report_on ? 'selected' : ''}>1 числа о 10:00</option><option value="0" ${s.report_on ? '' : 'selected'}>не надсилати</option></select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-rn" title="Надіслати звіт за цей місяць (з 1 числа по сьогодні) собі в Telegram зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Звіт зараз</button></div></div></div></details>` : ''}
        ${'weekly_on' in s && money$() ? `<details class="tg-it" data-tg="weekly"><summary><div class="grow"><b>Підсумок тижня</b>${tgLast('weekly')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-wo">Підсумок тижня в Telegram</label><select class="inp" id="s-wo" title="Щопонеділка о 10:00 власниці й адміну — виторг, візити, нові клієнти, скасування й найкраща майстриня за минулий тиждень, з порівнянням">
          <option value="1" ${s.weekly_on ? 'selected' : ''}>щопонеділка о 10:00</option><option value="0" ${s.weekly_on ? '' : 'selected'}>не надсилати</option></select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-wn" title="Надіслати підсумок минулого тижня собі в Telegram зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Тиждень зараз</button></div></div></div></details>` : ''}
        ${'backup_on' in s && money$() ? `<details class="tg-it" data-tg="backup"><summary><div class="grow"><b>Резервна копія бази</b>${tgLast('backup')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-bko">Копія в Telegram (Excel)</label><select class="inp" id="s-bko" title="Щонеділі о 21:00 власниці й адміну з доступом до грошей — один Excel-файл з усіма клієнтами, записами, оплатами, послугами, графіком і витратами. Якщо з базою щось трапиться, з цього файлу все відновлять">
          <option value="1" ${s.backup_on ? 'selected' : ''}>щонеділі о 21:00</option><option value="0" ${s.backup_on ? '' : 'selected'}>не надсилати</option></select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-bkn" title="Зробити свіжу копію бази й надіслати собі в Telegram зараз">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Копія зараз</button></div></div>
          <p class="xs mut" style="margin:8px 0 0">Файл просто зберігайте в Telegram — його не треба відкривати чи редагувати. У ньому особисті дані клієнтів, тож не пересилайте його стороннім.</p></div></details>` : ''}
        ${'nudge_pct' in s ? `<details class="tg-it" data-tg="nudge"><summary><div class="grow"><b>Повторні візити</b>${tgLast('nudge')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two">
          <div><label class="lb" for="s-n1">«Час оновити» через, днів</label><input class="inp" id="s-n1" type="number" min="7" max="180" value="${s.nudge1_days ?? ''}" placeholder="не надсилати" title="Через скільки днів після останнього візиту бот пише «найкращий час оновити манікюр / брівки / вії» з кнопкою «Записатися»"></div>
          <div><label class="lb" for="s-n2">«Знижка, давно не були» через, днів</label><input class="inp" id="s-n2" type="number" min="14" max="365" value="${s.nudge2_days ?? ''}" placeholder="не надсилати" title="Через скільки днів бот пропонує знижку тим, хто не повернувся"></div></div>
          <div class="two"><div><label class="lb" for="s-np">Знижка, %</label><input class="inp" id="s-np" type="number" min="1" max="50" value="${s.nudge_pct ?? 10}" title="Знижка діє 30 днів; під час оплати майстриня бачить кнопку «Застосувати −%»"></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-nt" title="Надіслати всі три повідомлення (час оновити, знижка, «скучили») собі в Telegram — подивитись, як їх бачать клієнтки">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Тест собі в бот</button></div></div>
          <div class="hint">Лише клієнткам з підключеним ботом і без майбутнього запису, щодня об 11:00. Хто часто скасовує (3+) чи не приходить (2+) — отримує «скучили за вами» без знижки. Порожнє поле — не надсилати.</div></div></details>` : ''}
        ${'open_day' in s ? `<details class="tg-it" data-tg="open"><summary><div class="grow"><b>Нагадати відкрити графік</b>${tgLast('open')}</div><span class="tg-v" data-tgv></span></summary><div class="tg-b"><div class="two"><div><label class="lb" for="s-od">Нагадувати відкрити графік з</label><select class="inp" id="s-od" title="З цього числа щодня о 12:00 бот нагадує майстриням відкрити графік на наступний місяць, доки не відкриють. Тобі — з +3 днів, хто ще не відкрив">
          <option value="" ${s.open_day == null ? 'selected' : ''}>не нагадувати</option>${[15, 18, 20, 22, 25].map((d) => `<option value="${d}" ${+s.open_day === d && s.open_day != null ? 'selected' : ''}>${d} числа</option>`).join('')}</select></div>
          <div><label class="lb">&nbsp;</label><button class="btn" id="s-odn" title="Надіслати нагадування про графік на наступний місяць зараз — тим, хто ще не відкрив">${IC.tg.replace('<svg', '<svg width="16" height="16"')} Надіслати зараз</button></div></div>
          <div class="hint">Онлайн-запис на місяць відкривається, коли майстриня натисне «Відкрити графік на …» у «Графіку». Кнопка «Готово» в боті перевіряє, чи це зроблено.</div></div></details>` : ''}
      </div>
      <div class="card"><h3>Посилання</h3>
        <label class="lb">Онлайн-запис для клієнтів</label><div class="row"><input class="inp" readonly value="${esc(bookUrl)}"><button class="btn" data-cp="${esc(bookUrl)}" title="Скопіювати посилання">Копіювати</button></div>
        <div class="row mt"><button class="btn" id="s-qr" title="Показати QR-код для друку на рецепції">QR-код для рецепції</button>${s.instagram ? '<span class="hint" style="margin:0">Додайте посилання в шапку Instagram</span>' : ''}</div>
        <label class="lb">Швидкий вхід для персоналу ${tl.enabled ? '<span class="pill done">увімкнено</span>' : '<span class="pill cancel">вимкнено</span>'}</label>
        <div class="row"><input class="inp" readonly value="${esc(teamUrl)}"><button class="btn" data-cp="${esc(teamUrl)}" title="Скопіювати посилання для персоналу">Копіювати</button></div>
        <div class="hint">⚠️ Хто має це посилання, може увійти як будь-хто з персоналу без пароля. Надсилайте лише працівникам.</div>
        <div class="row wrap mt"><button class="btn sm" id="s-tl" title="${tl.enabled ? 'Вимкнути вхід без пароля' : 'Увімкнути вхід за посиланням'}">${tl.enabled ? 'Вимкнути' : 'Увімкнути'}</button><button class="btn sm red" id="s-tr" title="Створити нове посилання — старе перестане працювати">Нове посилання</button></div>
        ${s.tg_bot ? `<label class="lb">Telegram-бот</label><a class="btn sm" href="https://t.me/${esc(s.tg_bot)}" target="_blank" rel="noopener" title="Відкрити бота салону">${IC.tg.replace('<svg', '<svg width="16" height="16"')} @${esc(s.tg_bot)}</a>` : ''}</div>
      </div>
      ${demoN ? `<div class="card full"><h3>Демо-дані</h3><p class="mut sm" style="margin:0 0 10px">У програмі ${demoN} демо-записів і приклади клієнтів — щоб подивитись, як усе працює. Коли почнете працювати по-справжньому, приберіть їх.</p>
        <div class="hint" style="margin:0 0 10px">Разом з демо-даними вимкнуться й тестові сповіщення 🧪 у Telegram.</div>
        <button class="btn red" id="s-demo" title="Видалити всі демо-записи, демо-клієнтів і приклад-майстра; тестові сповіщення 🧪 вимкнуться">Прибрати демо-дані</button></div>` : ''}
    </div><div class="row mt2" style="justify-content:flex-end;align-items:center;gap:12px"><span class="sm mut" id="s-auto" title="Зміни в налаштуваннях зберігаються самі через пару секунд">Зміни зберігаються автоматично</span><button class="btn pri lg" id="s-save" title="Зберегти налаштування">Зберегти налаштування</button></div>`;
    // «Місце в базі»: скільки зайнято з безкоштовного тарифу Supabase (500 МБ база, 1 ГБ фото)
    sb.rpc('db_usage').then(({ data: u, error }) => { const box = $('#s-use', main); if (!box) return;
      if (error || !u) { box.remove(); return; }
      const mb = (b) => { const m = b / 1048576; return (m < 10 ? m.toFixed(1).replace('.', ',') : Math.round(m)) + ' МБ'; };
      const bar = (label, used, lim, limT, sub) => { const pc = Math.min(100, used / lim * 100), bad = pc >= 80;
        return `<div class="use-r"><div class="row" style="justify-content:space-between;gap:8px"><b class="sm">${label}</b><span class="sm ${bad ? 'warn' : 'mut'}">${mb(used)} з ${limT} · ${pc < 1 ? '<1' : Math.round(pc)}%</span></div>
          <div class="use-b" title="${label}: зайнято ${mb(used)} з ${limT}"><i style="width:${Math.max(pc, 1.5)}%" class="${bad ? 'bad' : ''}"></i></div>${sub ? `<div class="xs mut">${sub}</div>` : ''}</div>`; };
      const full = u.db / 524288000 >= 0.8 || u.files / 1073741824 >= 0.8;
      box.innerHTML = `<h3>Місце в базі</h3>
        ${bar('Дані', u.db, 524288000, '500 МБ', `з них клієнти, записи й усе ваше — ${mb(u.own)}, решта — службове Supabase · ${u.clients} ${plural(u.clients, 'клієнт', 'клієнти', 'клієнтів')}, ${u.appts} ${plural(u.appts, 'запис', 'записи', 'записів')}`)}
        ${bar('Фото', u.files, 1073741824, '1 ГБ', `${u.files_n} ${plural(u.files_n, 'файл', 'файли', 'файлів')} (послуги, персонал)`)}
        <div class="hint" style="margin-bottom:0">${full ? '⚠️ Місця лишається мало — напишіть Claude, щоб почистити старе або перейти на платний тариф Supabase.' : '✅ Місця вистачить надовго. Це безкоштовний тариф Supabase; якщо зайнято стане понад 80%, тут зʼявиться попередження.'}</div>`; });
    const drawPm = () => { $('#s-pm', main).innerHTML = methods.map((m, i) => `<span class="chip on">${esc(m)} <button class="btn ghost ico sm" data-rm="${i}" title="Прибрати «${esc(m)}»" style="width:22px;min-height:22px;color:#fff;border:0">${IC.x.replace('width="20" height="20"', 'width="14" height="14"')}</button></span>`).join('');
      $$('[data-rm]', main).forEach((b) => (b.onclick = () => { if (methods.length < 2) return toast('Має лишитись хоча б один спосіб', 'bad'); methods.splice(+b.dataset.rm, 1); drawPm(); })); };
    drawPm();
    $('#s-pma', main).onclick = () => { const v = $('#s-pmn', main).value.trim(); if (v && !methods.includes(v)) { methods.push(v); $('#s-pmn', main).value = ''; drawPm(); } };
    $$('[data-cp]', main).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.cp); toast('Скопійовано'); } catch (e) { toast('Не вдалося скопіювати', 'bad'); } }));
    $('#s-qr', main).onclick = async () => { const svg = await qrSvg(bookUrl, 8);
      sheet({ title: 'QR-код для запису', body: `<div style="text-align:center"><img src="img/logo.png" style="height:70px;background:var(--gr);padding:10px;border-radius:12px" alt=""><div class="qr-box mt">${svg}</div><p class="b">Записатися онлайн</p><p class="hint">Зробіть знімок екрана або роздрукуйте (Ctrl/⌘+P)</p></div>` }); };
    // Telegram-рядки: короткий підсумок праворуч (оновлюється одразу при зміні)
    const tgSel = (id, off) => { const e = $(id, main); if (!e) return ['', true]; const t = e.options[e.selectedIndex]?.text || ''; return e.value === '' || e.value === '0' ? [off, true] : [t, false]; };
    const TGV = {
      daily: () => tgSel('#s-dh', 'вимкнено'), close: () => tgSel('#s-clh', 'вимкнено'), dsum: () => tgSel('#s-dsh', 'вимкнено'), stock: () => tgSel('#s-sth', 'вимкнено'), tomorrow: () => tgSel('#s-tmh', 'вимкнено'), unclosed: () => tgSel('#s-unh', 'вимкнено'),
      report: () => { const [t, o] = tgSel('#s-ro', 'вимкнено'); return [o ? t : '1 числа', o]; },
      weekly: () => { const [t, o] = tgSel('#s-wo', 'вимкнено'); return [o ? t : 'пн 10:00', o]; },
      backup: () => { const [t, o] = tgSel('#s-bko', 'вимкнено'); return [o ? t : 'нд 21:00', o]; },
      nudge: () => { const v = (id) => $(id, main)?.value.trim() || '', a = v('#s-n1'), b = v('#s-n2'), pc = v('#s-np') || 10;
        const l = [a && `${a} дн.`, b && `${b} дн. −${pc}%`].filter(Boolean); return l.length ? [l.join(' · '), false] : ['вимкнено', true]; },
      open: () => { const [t, o] = tgSel('#s-od', 'вимкнено'); return [o ? t : 'з ' + t, o]; },
    };
    $$('.tg-it', main).forEach((d) => { const v = $('[data-tgv]', d), f = TGV[d.dataset.tg];
      const upd = () => { const [t, off] = f(); v.textContent = t; v.classList.toggle('off', off); d.classList.toggle('off', off); };
      upd(); d.addEventListener('input', upd); d.addEventListener('change', upd); });
    const tgNow = (key) => { const l = $(`.tg-it[data-tg="${key}"] .tg-l`, main); if (l) l.outerHTML = tgLast(key, today()); };
    const au = $('#s-audit', main); if (au) au.onclick = () => auditSheet();
    $('#s-tl', main).onclick = async () => { const { error } = await sb.rpc('team_link', { p_regen: false, p_enabled: !tl.enabled }); if (error) return toast(errMsg(error), 'bad'); toast(tl.enabled ? 'Швидкий вхід вимкнено' : 'Швидкий вхід увімкнено'); settings(main); };
    $('#s-tr', main).onclick = async () => { if (!(await confirmBox('Створити нове посилання?', { ok: 'Створити', sub: 'Старе посилання перестане працювати.' }))) return;
      const { error } = await sb.rpc('team_link', { p_regen: true }); if (error) return toast(errMsg(error), 'bad'); toast('Нове посилання створено'); settings(main); };
    const dm = $('#s-demo', main); if (dm) dm.onclick = async () => {
      if (!(await confirmBox('Прибрати всі демо-дані?', { ok: 'Так, прибрати', danger: true, sub: 'Будуть видалені демо-записи, їхні оплати й демо-клієнти. Справжні дані не зачіпаються.' }))) return;
      await busy(dm, async () => { const { data, error } = await sb.rpc('demo_clear'); if (error) return toast(errMsg(error), 'bad'); await Staff.reload(); toast(`Прибрано: ${data.appointments} записів, ${data.clients} клієнтів`); settings(main); });
    };
    const dn = $('#s-dn', main); if (dn) dn.onclick = (e) => busy(e.currentTarget, async () => {
      if (!(await confirmBox('Надіслати розклад на сьогодні зараз?', { ok: 'Надіслати', sub: 'Кожен, хто підключив бота, отримає свій розклад у Telegram. Автоматично сьогодні вже не надсилатиметься.' }))) return;
      const { data, error } = await sb.rpc('daily_send_now'); if (error) return toast(errMsg(error), 'bad', 5000); tgNow('daily');
      toast(data ? `Надіслано: ${data} ${plural(data, 'повідомлення', 'повідомлення', 'повідомлень')}` : 'Сьогодні ні в кого немає записів (або ніхто не підключив бота)', data ? 'ok' : '', 5000);
    });
    const wn = $('#s-wn', main); if (wn) wn.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('weekly_send_now'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Підсумок минулого тижня прийде у ваш Telegram за кілька секунд', 'ok', 4500); });
    const bkn = $('#s-bkn', main); if (bkn) bkn.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('backup_send_now'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Копія бази (Excel) прийде у ваш Telegram за кілька секунд', 'ok', 4500); });
    const rn = $('#s-rn', main); if (rn) rn.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('report_send_now'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Звіт за цей місяць прийде у ваш Telegram за кілька секунд', 'ok', 4500); });
    const nt = $('#s-nt', main); if (nt) nt.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('nudge_test'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Надіслано 3 повідомлення у ваш Telegram-бот', 'ok', 4000); });
    const odn = $('#s-odn', main); if (odn) odn.onclick = (e) => busy(e.currentTarget, async () => {
      if (!(await confirmBox('Надіслати нагадування про графік зараз?', { ok: 'Надіслати', sub: 'Майстрині, які ще не відкрили графік на наступний місяць, отримають нагадування з кнопкою «Готово», а ти — список, хто ще не відкрив. Автоматично сьогодні вже не надсилатиметься.' }))) return;
      const { data, error } = await sb.rpc('open_send_now'); if (error) return toast(errMsg(error), 'bad', 5000); tgNow('open');
      toast(data ? `Надіслано: ${data} ${plural(data, 'повідомлення', 'повідомлення', 'повідомлень')}` : 'Усі вже відкрили графік (або ніхто не підключив бота)', data ? 'ok' : '', 5000);
    });
    [['#s-tmn', 'tomorrow_send_now', 'Записи на завтра прийдуть у ваш Telegram за кілька секунд'], ['#s-unn', 'unclosed_send_now', 'Список незакритих записів прийде у ваш Telegram за кілька секунд'], ['#s-stn', 'stock_send_now', 'Список того, що закінчується, прийде у ваш Telegram за кілька секунд']].forEach(([id, fn, ok]) => {
      const b = $(id, main); if (b) b.onclick = (e) => busy(e.currentTarget, async () => { const { error } = await sb.rpc(fn); if (error) return toast(errMsg(error), 'bad', 6000); toast(ok, 'ok', 4500); }); });
    const dsn = $('#s-dsn', main); if (dsn) dsn.onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('dsum_send_now'); if (error) return toast(errMsg(error), 'bad', 6000);
      toast('Підсумок за сьогодні прийде у ваш Telegram за кілька секунд', 'ok', 4500); });
    const cn = $('#s-cln', main); if (cn) cn.onclick = (e) => busy(e.currentTarget, async () => {
      if (!(await confirmBox('Надіслати вечірню перевірку зараз?', { ok: 'Надіслати', sub: 'Кожна майстриня з підключеним ботом, у якої сьогодні були записи, отримає питання «Чи позакривала записи?». Автоматично сьогодні вже не надсилатиметься.' }))) return;
      const { data, error } = await sb.rpc('close_send_now'); if (error) return toast(errMsg(error), 'bad', 5000); tgNow('close');
      toast(data ? `Надіслано: ${data} ${plural(data, 'майстрині', 'майстриням', 'майстриням')}` : 'Сьогодні ні в кого з підключеним ботом не було записів', data ? 'ok' : '', 5000);
    });
    let autoT = null, silent = false;
    const sDirty = watchDirty(main, $('#s-save', main), { skip: ['s-pmn', 'au-q'], onChange: (d) => { clearTimeout(autoT); if (d) autoT = setTimeout(() => { if ($('#s-save', main)?.isConnected) { silent = true; $('#s-save', main).click(); } }, 1500); } });
    $('#s-save', main).onclick = async (e) => { const quiet = silent; silent = false; clearTimeout(autoT); if (await busy(e.currentTarget, async () => {
      const rh = $('#s-rh', main).value.split(/[,\s]+/).map(Number).filter((x) => x > 0 && x <= 168);
      const row = { salon_name: $('#s-n', main).value.trim() || 'NaNa studio', address: $('#s-a', main).value.trim() || null, phone: $('#s-p', main).value.trim() ? normPhone($('#s-p', main).value) : null,
        instagram: $('#s-i', main).value.trim().replace(/^@/, '') || null, site_url: $('#s-u', main).value.trim() || null,
        open_time: $('#s-o', main).value, close_time: $('#s-c', main).value, last_start: $('#s-l', main).value, step_min: +$('#s-st', main).value,
        buffer_min: Math.max(0, +$('#s-b', main).value || 0), lead_min: Math.round(Math.max(0, +$('#s-ld', main).value || 0) * 60), max_days: Math.max(1, +$('#s-md', main).value || 60),
        cancel_hours: Math.max(0, +$('#s-ch', main).value || 0), stale_days: Math.max(7, +$('#s-sd', main).value || 60), remind_hours: rh.length ? rh : [24, 2],
        pay_methods: methods, pay_link: $('#s-pl', main).value.trim() || null, updated_at: new Date().toISOString() };
      if ($('#s-dh', main)) row.daily_hour = $('#s-dh', main).value === '' ? null : +$('#s-dh', main).value;
      if ($('#s-pho', main)) row.photo_on = $('#s-pho', main).value === '1';
      if ($('#s-ro', main)) row.report_on = $('#s-ro', main).value === '1';
      if ($('#s-wo', main)) row.weekly_on = $('#s-wo', main).value === '1';
      if ($('#s-bko', main)) row.backup_on = $('#s-bko', main).value === '1';
      if ($('#s-n1', main)) { const n1 = $('#s-n1', main).value, n2 = $('#s-n2', main).value;
        row.nudge1_days = n1 === '' ? null : Math.min(180, Math.max(7, +n1)); row.nudge2_days = n2 === '' ? null : Math.min(365, Math.max(14, +n2));
        row.nudge_pct = Math.min(50, Math.max(1, +$('#s-np', main).value || 10)); }
      if ($('#s-od', main)) row.open_day = $('#s-od', main).value === '' ? null : +$('#s-od', main).value;
      if ($('#s-clh', main)) row.close_hour = $('#s-clh', main).value === '' ? null : +$('#s-clh', main).value;
      if ($('#s-dsh', main)) row.dsum_hour = $('#s-dsh', main).value === '' ? null : +$('#s-dsh', main).value;
      if ($('#s-tmh', main)) row.tomorrow_hour = $('#s-tmh', main).value === '' ? null : +$('#s-tmh', main).value;
      if ($('#s-unh', main)) row.unclosed_hour = $('#s-unh', main).value === '' ? null : +$('#s-unh', main).value;
      if ($('#s-sth', main)) row.stock_hour = $('#s-sth', main).value === '' ? null : +$('#s-sth', main).value;
      if (toMin(row.close_time) <= toMin(row.open_time)) return toast('Час закриття має бути пізніше за відкриття', 'bad');
      const { error } = await sb.from('settings').update(row).eq('id', 1); if (error) return toast(errMsg(error), 'bad');
      await Staff.reload(); if (!quiet) toast('Налаштування збережено'); return true;
    })) { sDirty.reset(); const st = $('#s-auto', main); if (st) st.textContent = (quiet ? '✓ Збережено автоматично о ' : '✓ Збережено о ') + new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date()); } };
  }

  return { dash, earn, salary, stock, services, team, settings, tasks };
})();
