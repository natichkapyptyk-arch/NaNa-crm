'use strict';
/* NaNa studio — панель персоналу: вхід, календар, записи, графік, клієнти, сповіщення */
const Staff = (() => {
  const S = { me: null, staff: [], services: [], ms: [], hours: [], settings: null, pay: [], loaded: false,
    day: null, calMode: ls.get('calMode', innerWidth < 760 ? 'list' : 'grid'), calSel: null, showCancel: false, clientsCache: null };
  const app = () => $('#app');
  const isBoss = () => !!S.me && ['owner', 'admin'].includes(S.me.role);
  const isOwner = () => !!S.me && S.me.role === 'owner';
  // гроші (дашборд, виторг, «витратив», відсотки майстрів) — власниця й адмін, якому власниця не вимкнула «бачить гроші»
  const seesMoney = () => isOwner() || (!!S.me && S.me.role === 'admin' && S.me.see_money !== false);
  const masters = () => S.staff.filter((s) => s.is_active && s.is_bookable);
  const byId = (id) => S.staff.find((s) => s.id === id);
  const svcById = (id) => S.services.find((s) => s.id === id);
  // прихований вибір дати під текстом: на компʼютері календар відкривається натиском на сам текст, а не лише на значок
  const datePop = (inp) => inp && inp.addEventListener('click', () => { try { inp.showPicker(); } catch (_) { /* старий браузер — звичайна поведінка */ } });
  const msOf = (mid) => S.ms.filter((x) => x.staff_id === mid && x.is_active).map((x) => ({ ...x, svc: svcById(x.service_id) })).filter((x) => x.svc && x.svc.is_active)
    .sort((a, b) => a.svc.sort - b.svc.sort || a.svc.name.localeCompare(b.svc.name));
  const payPct = (id) => +(S.pay.find((p) => p.staff_id === id)?.commission_pct ?? 0);

  // колонки співробітників, які видно через API (посилання Telegram tg_link — лише через staff_tg_link(), update-22)
  const STAFF_COLS = 'id,user_id,role,last_name,first_name,middle_name,birth_date,experience,bio,photo_url,telegram,phone,email,login,start_date,is_active,is_bookable,sort,notify,tg_chat_id,demo,created_at,see_money';
  const staffQ = async () => { const r = await sb.from('staff').select(STAFF_COLS).order('sort').order('first_name');
    return r.error ? sb.from('staff').select('*').order('sort').order('first_name') : r; };   // до оновлення бази — як раніше
  async function loadAll() {
    const r = await Promise.all([
      staffQ(),
      sb.from('services').select('*').order('sort').order('name'),
      sb.from('master_services').select('*'),
      sb.from('work_hours').select('*'),
      sb.from('settings').select('*').eq('id', 1).single(),
      sb.from('staff_pay').select('*')]);
    for (const x of r) if (x.error) throw x.error;
    [S.staff, S.services, S.ms, S.hours, S.settings, S.pay] = r.map((x) => x.data);
    const { data: { user } } = await sb.auth.getUser();
    S.me = S.staff.find((s) => s.user_id === user?.id && s.is_active) || null;
    S.realMe = S.me; S.viewAs = null;
    // власниця/адмін: «Переглянути як Поліна» — панель так, як її бачить працівник (?as=<імʼя|логін|id>); зміни в цьому режимі вимкнено
    let as = null; try { as = new URLSearchParams(location.search).get('as') || sessionStorage.getItem('nana_as'); } catch (e) { /* */ }
    if (as && S.me && ['owner', 'admin'].includes(S.me.role)) {
      const k = as.trim().toLowerCase();
      const t = S.staff.find((x) => x.is_active && x.id !== S.me.id && (x.id === as || (x.login || '').toLowerCase() === k || (x.first_name || '').toLowerCase() === k));
      if (t) { S.viewAs = t; S.me = t; try { sessionStorage.setItem('nana_as', t.id); } catch (e) { /* */ } guardWrites(); }
    }
    S.loaded = true;
  }
  // режим перегляду: читати можна, а будь-які зміни (запис, оплата, налаштування…) не відправляються в базу
  function guardWrites() {
    if (sb.__guard) return; sb.__guard = true;
    const rpc = sb.rpc.bind(sb), from = sb.from.bind(sb), READ = ['clients_stats', 'pub_busy', 'pub_catalog', 'client_visit'];
    const blocked = () => {
      toast(`Режим перегляду «як ${S.viewAs?.first_name || ''}» — зміни не зберігаються`, 'bad', 3500);
      const res = { data: null, error: { message: 'Режим перегляду — зміни вимкнено' } };
      const p = new Proxy(function () {}, { get: (_, k) => (k === 'then' ? (ok, er) => Promise.resolve(res).then(ok, er) : () => p), apply: () => p });
      return p;
    };
    sb.rpc = (n, a, o) => (S.viewAs && !READ.includes(n) ? blocked() : rpc(n, a, o));
    sb.from = (t) => { const q = from(t); if (S.viewAs) for (const m of ['insert', 'update', 'upsert', 'delete']) q[m] = blocked; return q; };
  }
  const exitViewAs = () => { try { sessionStorage.removeItem('nana_as'); } catch (e) { /* */ } location.href = location.pathname + '#/staff/team'; };
  const reload = async () => { await loadAll(); };

  /* ================= вхід ================= */
  function loginPage(msg) {
    document.title = 'Вхід для персоналу — NaNa studio';
    app().innerHTML = `<div class="login-box"><div class="login-logo"><img src="img/logo-t.png" alt="NaNa studio"></div>
      <form class="card" id="lf"><h2 style="margin:0 0 4px">Вхід для персоналу</h2><p class="mut sm" style="margin:0 0 14px">Логін або пошта і пароль</p>
      ${msg ? `<div class="errtxt mb">${esc(msg)}</div>` : ''}
      <label class="lb" for="l-u">Логін або пошта</label><input class="inp" id="l-u" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="наприклад, admin" autofocus>
      <label class="lb" for="l-p">Пароль</label><input class="inp" id="l-p" type="password" autocomplete="current-password">
      <div class="errtxt hide" id="l-e"></div>
      <button class="btn pri lg wide mt" id="l-go" title="Увійти в програму (Enter)">Увійти</button>
      <p class="hint" style="text-align:center">Немає пароля? Попросіть у власниці посилання для швидкого входу.</p></form>
      <p style="text-align:center"><a href="#/book" class="sm mut" title="Сторінка онлайн-запису для клієнтів">← Онлайн-запис для клієнтів</a></p></div>`;
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      const u = $('#l-u').value.trim().toLowerCase(), p = $('#l-p').value; const er = $('#l-e');
      if (!u || !p) { er.textContent = 'Вкажіть логін і пароль'; er.classList.remove('hide'); return; }
      await busy($('#l-go'), async () => {
        const { error } = await sb.auth.signInWithPassword({ email: u.includes('@') ? u : u + '@nana.local', password: p });
        if (error) { er.textContent = /invalid/i.test(error.message) ? 'Невірний логін або пароль' : errMsg(error); er.classList.remove('hide'); return; }
        S.loaded = false; go('#/staff/cal');
      });
    };
  }
  async function quick(token) {
    document.title = 'Швидкий вхід — NaNa studio';
    app().innerHTML = `<div class="login-box"><div class="login-logo"><img src="img/logo-t.png" alt="NaNa studio"></div><div class="card" id="qb"><div class="spin"></div></div></div>`;
    const call = async (body) => { const r = await fetch(SB_URL + '/functions/v1/team-login', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || 'Помилка'); return j; };
    try {
      const { staff } = await call({ token });
      $('#qb').innerHTML = `<h2 style="margin:0 0 4px">Хто ви?</h2><p class="mut sm" style="margin:0 0 12px">Оберіть себе, щоб увійти</p>${staff.map((s) =>
        `<div class="list-row" data-id="${s.id}" title="Увійти як ${esc(fullName(s))}">${avatar(s)}<div class="grow"><div class="nm">${esc(fullName(s))}</div><div class="sub">${ROLE[s.role]}</div></div>${IC.fwd}</div>`).join('')}`;
      $$('[data-id]', $('#qb')).forEach((r) => (r.onclick = () => busy(null, async () => {
        r.style.opacity = '.5';
        try {
          const { token_hash } = await call({ token, staff_id: r.dataset.id });
          let { error } = await sb.auth.verifyOtp({ token_hash, type: 'magiclink' });
          if (error) ({ error } = await sb.auth.verifyOtp({ token_hash, type: 'email' }));
          if (error) throw error;
          S.loaded = false; location.replace(siteBase() + '#/staff/cal');
        } catch (e) { r.style.opacity = ''; toast(errMsg(e), 'bad'); }
      })));
    } catch (e) { $('#qb').innerHTML = `<div class="empty"><div class="big">🔒</div>${esc(errMsg(e))}<div class="mt"><a class="btn" href="#/staff" title="Звичайний вхід з паролем">Увійти з паролем</a></div></div>`; }
  }

  async function pwLink(token) {   // одноразове посилання з Telegram → вхід → поле нового пароля
    document.title = 'Встановити пароль — NaNa studio';
    app().innerHTML = `<div class="login-box"><div class="login-logo"><img src="img/logo-t.png" alt="NaNa studio"></div><div class="card" id="qb"><div class="spin"></div></div></div>`;
    try {
      const r = await fetch(SB_URL + '/functions/v1/team-login', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY }, body: JSON.stringify({ pw_token: token }) });
      const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || 'Помилка');
      let { error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
      if (error) ({ error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: 'email' }));
      if (error) throw error;
      ls.set('pwHint', 1); S.loaded = false; location.replace(siteBase() + '#/staff/team/' + j.staff_id);
    } catch (e) { $('#qb').innerHTML = `<div class="empty"><div class="big">🔒</div>${esc(errMsg(e))}<div class="mt"><a class="btn" href="#/staff" title="Звичайний вхід з паролем">Увійти з паролем</a></div></div>`; }
  }

  /* ================= каркас ================= */
  const tasksOn = () => !!S.settings && 'task_hour' in S.settings;   // розділ зʼявляється сам, коли запущено update-42
  const NAV = () => [
    ['cal', 'Календар', IC.cal, true],
    ['clients', 'Клієнти', IC.users, true],
    ['sched', 'Графік', IC.clock, true],
    ['tasks', 'Завдання', IC.task, tasksOn()],
    ['dash', 'Дашборд', IC.chart, seesMoney()],
    ['earn', 'Мій заробіток', IC.wallet, S.me.is_bookable || !isBoss()],
    ['salary', 'Зарплата', IC.cash, isOwner()],   // лише власниці (Наталія й Анастасія); інші — «Мій заробіток»
    ['services', 'Послуги', IC.list, isBoss()],
    ['stock', 'Матеріали', IC.box, isBoss() && !!S.settings && 'stock_hour' in S.settings],   // відкладено (11.12.2026): зʼявиться саме, коли запустять update-33
    ['team', isBoss() ? 'Персонал' : 'Моя картка', IC.user, true],
    ['settings', 'Налаштування', IC.gear, isBoss()],
  ].filter((x) => x[3]);
  const TIPS = { cal: 'Записи на день по майстрах', clients: 'База клієнтів, історія, застарілі', sched: 'Години роботи, вихідні, закритий час', dash: 'Гроші, статистика, транзакції', tasks: 'Завдання й нагадування: хто, що і до коли',
    earn: 'Мій відсоток і заробіток за період', salary: 'Заробіток кожного співробітника за період', stock: 'Залишки матеріалів, що купити, перерахунок', services: 'Послуги, ціни, тривалість', team: 'Картки співробітників', settings: 'Налаштування салону і запису' };
  function shell(page) {
    if (!$('#st-main')) {
      app().innerHTML = `<div class="st-top"><a class="brand" href="#/staff/cal" title="Календар — головна сторінка"><img src="img/banana-t.png" alt=""><b>NaNa</b></a>
        <div class="ttl" id="st-ttl"></div><div class="st-cal" id="st-cal"></div>
        <button class="btn ico" id="st-bell" title="Сповіщення про записи">${IC.bell}<span class="badge hide" id="st-bc">0</span><span class="badge onl hide" id="st-bo" title="Нові онлайн-записи">0</span></button>
        <div class="me" id="st-me" title="Мій профіль і вихід">${avatar(S.me, 's')}<span class="sm b nm">${esc(S.me.first_name)}</span></div></div>
        <div class="st-shell"><nav class="st-nav" id="st-nav"></nav><main class="st-main">${S.viewAs ? `<div class="viewas">👁 Ви бачите панель як <b>${esc(S.viewAs.first_name)}</b> (${S.viewAs.role === 'master' ? 'майстер' : S.viewAs.role === 'admin' ? 'адмін' : 'власниця'}) — зміни вимкнено<button class="btn sm" id="va-x" title="Повернутись до своєї панелі">Вийти з перегляду</button></div>` : ''}<div class="pg" id="st-main"></div></main></div><nav class="st-tabs" id="st-tabs"></nav>`;
      const vx = $('#va-x'); if (vx) vx.onclick = exitViewAs;
      $('#st-bell').onclick = (e) => { e.stopPropagation(); notifPanel(); };
      $('#st-me').onclick = meMenu;
      pollNotif(); clearInterval(S.poll); S.poll = setInterval(() => { pollNotif(); dayRoll(); calWatch(); }, 30000);
    }
    const nav = NAV();
    document.body.classList.toggle('on-cal', page === 'cal'); document.body.classList.toggle('cal-g', page === 'cal' && S.calMode === 'grid');
    if (page !== 'cal') $('#st-cal').innerHTML = '';
    $('#st-nav').innerHTML = nav.map(([k, n, ic]) => `<a href="#/staff/${k}" class="${k === page ? 'on' : ''}" title="${TIPS[k]}">${ic}<span>${n}</span>${k === 'tasks' ? TB : ''}</a>`).join('') +
      `<div class="sep"></div><a href="#/book" target="_blank" title="Відкрити сторінку онлайн-запису, яку бачать клієнти">${IC.globe.replace('width="14" height="14"', 'width="20" height="20"')}<span>Сторінка запису</span></a>
       <a href="javascript:void 0" id="nav-th" title="Світла або темна тема">${THEMES[themeNow()][0]}<span>Тема: ${THEMES[themeNow()][1].toLowerCase()}</span></a>
       ${isStandalone() ? '' : `<a href="javascript:void 0" id="nav-app" title="Встановити панель як застосунок на телефон або компʼютер">📲<span>На телефон</span></a>`}
       <a href="javascript:void 0" id="nav-out" title="Вийти з програми на цьому пристрої">${IC.out}<span>Вийти</span></a>${verLine()}`;
    $('#nav-out').onclick = logout;
    const na = $('#nav-app'); if (na) na.onclick = () => installApp(true);
    $('#nav-th').onclick = () => themeSheet((t) => { $('#nav-th').innerHTML = `${THEMES[t][0]}<span>Тема: ${THEMES[t][1].toLowerCase()}</span>`; });
    const main4 = ['cal', 'clients', seesMoney() ? 'dash' : isBoss() ? 'team' : 'earn'];
    const tabs = nav.filter((x) => main4.includes(x[0])).map(([k, n, ic]) => `<a href="#/staff/${k}" class="${k === page ? 'on' : ''}" title="${TIPS[k]}">${ic}<span>${n.replace('Мій заробіток', 'Заробіток')}</span></a>`);
    tabs.splice(2, 0, `<a href="javascript:void 0" class="tab-add" id="tab-add" role="button" aria-label="Новий запис" title="Створити новий запис клієнта"><i>${IC.plus}</i></a>`);
    $('#st-tabs').innerHTML = tabs.join('') +
      `<a href="javascript:void 0" id="tab-more" class="${main4.includes(page) ? '' : 'on'}" title="Інші розділи">${IC.more}<span>Ще</span>${tasksOn() ? TB : ''}</a>`; paintTasks();
    $('#tab-add').onclick = () => newAppt({ mid: page === 'cal' && S.calSel && S.calSel !== 'all' ? S.calSel : isBoss() ? null : S.me.id, day: page === 'cal' && S.day || today() });
    $('#tab-more').onclick = () => {
      const s = sheet({ title: 'Розділи', body: (isBoss() ? `<div class="list-row" id="m-me" title="Моя картка, пароль і вихід">${avatar(S.me, 's')}<div class="grow"><div class="nm">${esc(fullName(S.me))}</div><div class="sub">Моя картка і пароль</div></div>${IC.fwd}</div>` : '') + nav.filter((x) => !main4.includes(x[0])).map(([k, n, ic]) => `<a class="list-row" href="#/staff/${k}" title="${TIPS[k]}"><span style="width:22px">${ic}</span><div class="grow nm">${n}</div>${k === 'tasks' ? TB : ''}${IC.fwd}</a>`).join('') +
        `<a class="list-row" href="#/book" target="_blank" title="Сторінка, яку бачать клієнти"><span style="width:22px">${IC.globe}</span><div class="grow nm">Сторінка онлайн-запису</div></a>
         ${isStandalone() ? '' : `<div class="list-row" id="m-app" title="Іконка NaNa на екрані телефона — відкривається одразу календар"><span style="width:22px;text-align:center">📲</span><div class="grow nm">Встановити на телефон</div>${IC.fwd}</div>`}
         <div class="list-row" id="m-th" title="Світла або темна тема"><span style="width:22px;text-align:center">${THEMES[themeNow()][0]}</span><div class="grow nm">Тема: ${THEMES[themeNow()][1].toLowerCase()}</div></div>
         <div class="list-row" id="m-out" title="Вийти з програми"><span style="width:22px">${IC.out}</span><div class="grow nm">Вийти</div></div>${verLine()}` });
      $$('a.list-row', s.el).forEach((a) => a.addEventListener('click', () => s.close())); paintTasks();
      const mm = $('#m-me', s.el); if (mm) mm.onclick = () => { s.close(); meMenu(); };
      const ma = $('#m-app', s.el); if (ma) ma.onclick = () => { s.close(); installApp(true); };
      $('#m-out', s.el).onclick = () => { s.close(); logout(); };
      $('#m-th', s.el).onclick = () => { s.close(); themeSheet(); };
    };
    const t = nav.find((x) => x[0] === page); $('#st-ttl').textContent = t ? t[1] : '';
    document.title = (t ? t[1] + ' — ' : '') + 'NaNa studio';
  }
  function meMenu() {
    const s = sheet({ title: esc(fullName(S.me)), body: `<div class="row mb">${avatar(S.me, 'l')}<div><div class="b">${esc(fullName(S.me))}</div><div class="mut sm">${ROLE[S.me.role]}${S.me.login ? ' · вхід: ' + esc(S.me.login) : ''}</div></div></div>
      <a class="list-row" href="#/staff/team/${S.me.id}" title="Моя картка: фото, контакти, сповіщення, пароль">${IC.user}<div class="grow nm">Моя картка і пароль</div>${IC.fwd}</a>
      <div class="list-row" id="mm-out" title="Вийти з програми на цьому пристрої">${IC.out}<div class="grow nm">Вийти</div></div>` });
    $('a', s.el).addEventListener('click', () => s.close());
    $('#mm-out', s.el).onclick = () => { s.close(); logout(); };
  }
  async function logout() {
    if (!(await confirmBox('Вийти з програми?', { ok: 'Вийти' }))) return;
    clearInterval(S.poll); await sb.auth.signOut({ scope: 'local' }); S.loaded = false; S.me = null; location.hash = '#/staff';
  }

  async function open(sub) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return loginPage();
    if (!S.loaded) {
      if (!$('#st-main')) app().innerHTML = '<div class="spin"></div>';
      try { await loadAll(); } catch (e) { return loginPage(errMsg(e)); }
    }
    if (!S.me) { await sb.auth.signOut({ scope: 'local' }); return loginPage('Цей акаунт не має доступу до програми салону.'); }
    const [page, arg] = (sub || 'cal').split('/');
    const pages = { cal: pCal, clients: pClients, sched: pSched, dash: Admin.dash, earn: Admin.earn, salary: Admin.salary, stock: Admin.stock, tasks: Admin.tasks, services: Admin.services, team: Admin.team, settings: Admin.settings };
    const allowed = NAV().map((x) => x[0]);
    const p = allowed.includes(page) ? page : 'cal';
    if (p !== 'cal' && S.calFull) { S.calFull = false; document.body.classList.remove('cal-full'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
    shell(p);
    const main = $('#st-main'); main.innerHTML = '<div class="spin"></div>';
    try { await pages[p](main, arg); } catch (e) { console.error(e); main.innerHTML = `<div class="card empty"><div class="big">😕</div>${esc(errMsg(e))}<div class="mt"><button class="btn" onclick="location.reload()" title="Перезавантажити сторінку">Оновити</button></div></div>`; }
    if (!S.viewAs) showNews((who) => !who || (who === 'boss' ? isBoss() : isOwner()));
  }

  /* ================= сповіщення ================= */
  const ONLINE = 'Новий онлайн-запис';
  // скільки моїх завдань на сьогодні й прострочених — цифра біля «Завдання» в меню (на телефоні — біля «Ще»)
  const TB = '<em class="tk-b hide" data-tb title="Завдання на сьогодні й прострочені"></em>';
  const paintTasks = () => $$('[data-tb]').forEach((b) => { b.textContent = S.taskN > 99 ? '99+' : S.taskN || ''; b.classList.toggle('hide', !S.taskN); });
  async function taskBadge() {
    if (!S.me || !tasksOn()) return;
    const { count, error } = await sb.from('task_people').select('id, tasks!inner(day)', { count: 'exact', head: true }).eq('staff_id', S.me.id).is('done_at', null).lte('tasks.day', today());
    const chk = isBoss() ? await sb.from('task_people').select('id, tasks!inner(created_by)', { count: 'exact', head: true }).not('done_at', 'is', null).is('checked_at', null).eq('tasks.created_by', S.me.id) : null;   // чекають мого «Прийняти» (update-47)
    if (!error) { S.taskN = (count || 0) + (chk?.error ? 0 : chk?.count || 0); paintTasks(); }
  }
  async function pollNotif() {
    if (!S.me) return;
    taskBadge();
    const q = () => sb.from('notifications').select('id', { count: 'exact', head: true }).eq('staff_id', S.me.id).is('read_at', null);
    const [{ count }, { count: on }] = await Promise.all([q(), q().eq('title', ONLINE)]);
    const b = $('#st-bc'), o = $('#st-bo'); if (!b) return;
    const rest = (count || 0) - (on || 0);   // червоний — інші непрочитані, жовтий 🌐 — онлайн-записи
    b.textContent = rest > 99 ? '99+' : rest; b.classList.toggle('hide', !rest);
    o.textContent = '🌐 ' + (on > 99 ? '99+' : on); o.classList.toggle('hide', !on);
    $('#st-bell').title = `Сповіщення про записи${count ? ` — непрочитаних ${count}` : ''}${on ? `, з них онлайн-записів ${on}` : ''}`;
  }
  async function notifPanel() {
    let p = $('.npanel'); if (p) { p.remove(); return; }
    p = document.createElement('div'); p.className = 'npanel'; p.innerHTML = '<div class="spin"></div>'; document.body.appendChild(p);
    const off = (e) => { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('click', off); } };
    setTimeout(() => document.addEventListener('click', off), 0);
    const { data } = await sb.from('notifications').select('*').eq('staff_id', S.me.id).order('created_at', { ascending: false }).limit(60);
    const all = data || [], isOn = (n) => n.title === ONLINE, isSelf = (n) => /^Ви /.test(n.title || '');
    const ic = (n) => (isSelf(n) ? '✍️' : isOn(n) ? '🌐' : { new: '🆕', add: '➕', cancel: '❌', move: '🔁', confirm: '✅' }[n.kind] || '🔔');
    let only = S.nOnly && all.some(isOn) ? 1 : 0;
    const draw = () => {
      const unOn = all.filter((n) => isOn(n) && !n.read_at).length, list = only ? all.filter(isOn) : all;
      p.innerHTML = `<div class="row sp" style="padding:12px 14px;border-bottom:1.5px solid var(--line)"><b>Сповіщення</b>
        <div class="row" style="gap:6px"><button class="btn sm" id="n-all" title="Позначити всі сповіщення прочитаними">Прочитати все</button>
        <a class="btn sm ico" href="#/staff/team/${S.me.id}" title="Налаштувати, які сповіщення отримувати">${IC.gear.replace('<svg', '<svg width="16" height="16"')}</a></div></div>
        <div class="chips n-f"><button class="chip ${only ? '' : 'on'}" data-nf="0" title="Усі сповіщення, зокрема ваші власні дії (сірим)">Усі</button><button class="chip ${only ? 'on' : ''}" data-nf="1" title="Лише записи, які клієнти зробили самі онлайн">🌐 Онлайн-записи${unOn ? ` <span class="n">${unOn}</span>` : ''}</button></div>` +
        (list.map((n) => `<div class="it ${n.read_at ? '' : 'un'} ${isSelf(n) ? 'self' : ''} ${isOn(n) ? 'onl' : ''}" data-id="${n.id}" data-day="${n.day || ''}" title="${isSelf(n) ? 'Ваша дія. ' : ''}Відкрити цей день у календарі"><div class="ic">${ic(n)}</div><div class="grow"><div class="b sm">${esc(n.title)}</div><div class="sm">${esc(n.body || '')}</div>
          <div class="xs mut">${esc(relDay(dayOf(n.created_at)))}, ${fmtT(n.created_at)}</div></div></div>`).join('') || `<div class="empty">${only ? 'Онлайн-записів поки немає' : 'Поки сповіщень немає'}</div>`);
      $('#n-all', p).onclick = async (e) => { e.stopPropagation(); await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('staff_id', S.me.id).is('read_at', null); p.remove(); pollNotif(); };
      $$('[data-nf]', p).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); only = +b.dataset.nf; S.nOnly = only; draw(); }));
      $$('.it', p).forEach((it) => (it.onclick = async () => {
        p.remove(); await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', it.dataset.id); pollNotif();
        if (it.dataset.day) go('#/staff/cal/' + it.dataset.day);
      }));
    };
    draw();
  }

  /* ================= розклад дня ================= */
  async function dayData(day, mids) {
    const from = kDate(day, 0).toISOString(), to = kDate(addDays(day, 1), 0).toISOString();
    const [a, b, o] = await Promise.all([
      sb.from('appointments').select('*, clients(*), visits(*), payments(*)').gte('starts_at', from).lt('starts_at', to).order('starts_at'),
      sb.from('blocks').select('*').lt('starts_at', to).gt('ends_at', from),
      sb.from('day_overrides').select('*').eq('day', day)]);
    for (const x of [a, b, o]) if (x.error) throw x.error;
    a.data.forEach((x) => { if (Array.isArray(x.payments)) x.payments = x.payments[0] || null; });
    return { appts: a.data, blocks: b.data, over: o.data };
  }
  function hoursFor(mid, day, over) {
    const o = over.find((x) => x.staff_id === mid && x.day === day);
    if (o) return o.is_off ? null : [toMin(o.start_time), toMin(o.end_time)];
    const h = S.hours.find((x) => x.staff_id === mid && x.weekday === isoDow(day));
    return h ? [toMin(h.start_time), toMin(h.end_time)] : null;
  }
  const STEP = 5;   // у програмі час точний до 5 хв (поставити одразу після візиту, що закінчився о 13:20); крок із налаштувань — лише для онлайн-запису
  function freeSlots(mid, dur, day, dd, ignoreId) {   // ignoreId — запис (або кілька), який саме переносимо
    const hh = hoursFor(mid, day, dd.over); if (!hh) return [];
    const st = S.settings, buf = st.buffer_min * 6e4, base = kDate(day, 720).getTime() - 720 * 6e4, out = [];
    const ap = dd.appts.filter((a) => a.staff_id === mid && ['booked', 'done'].includes(a.status) && ![].concat(ignoreId).includes(a.id)).map((a) => [Date.parse(a.starts_at), Date.parse(a.ends_at)]);
    const bl = dd.blocks.filter((b) => b.staff_id === mid).map((b) => [Date.parse(b.starts_at), Date.parse(b.ends_at)]);
    for (let m = hh[0]; m + dur <= hh[1]; m += STEP) {
      const a = base + m * 6e4, b = a + dur * 6e4;
      if (day === today() && a < nowMs()) continue;
      if (ap.some(([x, y]) => x < b + buf && y > a - buf) || bl.some(([x, y]) => x < b && y > a)) continue;
      out.push(m);
    }
    return out;
  }

  /* ================= календар ================= */
  async function pCal(main, arg, ready = null) {   // ready — уже завантажені дані дня (calWatch): перемальовуємо на місці, не гублячи прокрутку
    S.day = /^\d{4}-\d{2}-\d{2}$/.test(arg || '') ? arg : S.day || today();
    // порядок стовпчиків: за замовчуванням своя перша, решта — як у «Персоналі»; кожна може переставити під себе (зберігається на цьому пристрої)
    const base = masters(), ms = [...base], ordKey = 'calOrd.' + S.me.id, usual = [...base].sort((x, y) => (y.id === S.me.id) - (x.id === S.me.id)).map((m) => m.id).join();
    const sortMs = () => { const o = ls.get(ordKey, null) || [], pos = (m) => (o.includes(m.id) ? o.indexOf(m.id) : 1e3 + (m.id === S.me.id ? -1 : base.indexOf(m))); ms.sort((x, y) => pos(x) - pos(y)); };
    sortMs();
    const ord = { custom: () => !!ls.get(ordKey, null), set(ids) {
      ls.set(ordKey, ids && ids.join() !== usual ? ids : null); sortMs();
      if (!$('.cal-grid', main)) return pCal(main, S.day);
      ms.forEach((m) => { const h = $(`.cal-hg [data-h="${m.id}"]`, main), c = $(`.cal-col[data-col="${m.id}"]`, main), p = $(`.cal-chips [data-sel="${m.id}"]`, main);
        if (h) h.parentNode.appendChild(h); if (c) c.parentNode.appendChild(c); if (p) p.parentNode.insertBefore(p, $('label', p.parentNode)); });
      $('#c-ord0', main)?.classList.toggle('hide', !ord.custom()); } };
    if (!S.calSel) S.calSel = 'all';   // кожен (і майстриня) одразу бачить записи всіх майстрів; свій стовпчик — фільтром угорі
    const shown = S.calSel === 'all' ? ms : ms.filter((m) => m.id === S.calSel);
    const tick = S.calTick = (S.calTick || 0) + 1, dd = ready || await dayData(S.day, shown.map((m) => m.id));
    if (tick !== S.calTick || !main.isConnected || !document.body.classList.contains('on-cal')) return;   // поки вантажилось, відкрили інший день чи розділ
    const back = ready ? calPos(main) : null; if (ready) hideTip();
    S.calSig = daySig(S.day, dd); S.calMap = apMap(dd.appts); S.calDue = dd.appts.filter(isDue).length;
    const appts = dd.appts.filter((a) => shown.some((m) => m.id === a.staff_id) && (S.showCancel || a.status !== 'cancel'));
    const act = dd.appts.filter((a) => shown.some((m) => m.id === a.staff_id) && a.status !== 'cancel');
    const paid = act.reduce((s, a) => s + +(a.payments?.amount || 0), 0), plan = act.filter((a) => a.status !== 'noshow').reduce((s, a) => s + +a.price, 0);
    const grid = S.calMode === 'grid' && !!shown.length; document.body.classList.toggle('cal-g', grid);
    const perM = (m) => visitGroups(dd.appts.filter((a) => a.staff_id === m.id && a.status !== 'cancel')).length;
    const sum = `${act.length} ${plural(act.length, 'запис', 'записи', 'записів')}${act.length ? ` · завершено ${act.filter((a) => a.status === 'done').length}` : ''}${act.some(isDue) ? ` · <b class="due-n" title="Записи, які вже минули, але не закриті">не закрито ${act.filter(isDue).length}</b>` : ''}${seesMoney() && act.length ? ` · оплачено ${money(paid)} з ${money(plan)}` : ''}`;
    // на телефоні рядок кнопок, імена й підсумок сховані (css): кнопки — у верхньому рядку (#st-cal), майстри — у фільтрі (calFilter), новий запис — «+» у нижньому меню
    main.innerHTML = `<div class="cal-bar">
        <button class="btn ico" id="c-prev" title="Попередній день">${IC.back}</button>
        <label class="cal-day" title="Обрати дату в календарі" style="cursor:pointer;position:relative">${esc(innerWidth < 600
          ? (S.day === today() ? 'Сьогодні, ' + fmtDay(S.day, { day: 'numeric', month: 'short' }) : fmtDay(S.day, { weekday: 'short', day: 'numeric', month: 'short' }))
          : (relDay(S.day) === fmtDay(S.day, { weekday: 'short', day: 'numeric', month: 'short' }) ? fmtDay(S.day, { weekday: 'long', day: 'numeric', month: 'long' }) : relDay(S.day) + ', ' + fmtDay(S.day, { day: 'numeric', month: 'long' })))}
          <svg class="cd-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="c-date" value="${S.day}" aria-label="Обрати дату" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>
        <button class="btn ico" id="c-next" title="Наступний день">${IC.fwd}</button>
        ${S.day !== today() ? '<button class="btn sm" id="c-today" title="Повернутись до сьогодні">Сьогодні</button>' : ''}
        <div class="grow"></div>
        <button class="btn sm" id="c-mode" title="${S.calMode === 'grid' ? 'Показати списком' : 'Показати сіткою по годинах'}">${S.calMode === 'grid' ? IC.list.replace('<svg', '<svg width="16" height="16"') + '<span class="cb-t"> Список</span>' : IC.cal.replace('<svg', '<svg width="16" height="16"') + '<span class="cb-t"> Сітка</span>'}</button>
        <button class="btn sm" id="c-block" title="Закрити час або день для запису (відпустка, лікар…)">${IC.lock}<span class="cb-t"> Закрити час</span></button>
        <button class="btn pri" id="c-new" title="Створити новий запис клієнта">${IC.plus} Запис</button></div>
      <div class="chips scroll mb cal-chips">${ms.length > 1 ? `<button class="chip ${S.calSel === 'all' ? 'on' : ''}" data-sel="all" title="Показати всіх майстрів">Усі майстри</button>` : ''}${ms.map((m) => `<button class="chip ${S.calSel === m.id ? 'on' : ''}" data-sel="${m.id}" title="Лише записи майстра ${esc(m.first_name)}">${esc(m.first_name)}${S.calSel === 'all' && perM(m) ? ` <span class="chip-n">${perM(m)}</span>` : ''}</button>`).join('')}
        <label class="chip" title="Показувати також скасовані записи" style="gap:8px"><input type="checkbox" id="c-cn" ${S.showCancel ? 'checked' : ''} style="accent-color:var(--gr)"> скасовані</label><button class="btn sm ghost ${ord.custom() ? '' : 'hide'}" id="c-ord0" title="Повернути стовпчики у звичний порядок">↺ Звичний порядок</button></div>
      <div class="sm mut mb cal-sum">${sum}</div>
      <div id="c-body"></div>
      <div class="cal-days" id="c-days" role="tablist" aria-label="Дні">${(() => { let h = ''; for (let i = -7; i <= 35; i++) { const d = addDays(S.day, i);
        const mo = fmtDay(d, { month: 'short' }).replace('.', ''), wd = fmtDay(d, { weekday: 'short' }).replace('.', '');
        h += `<button type="button" class="cd ${d === S.day ? 'on' : ''} ${d === today() ? 'td' : ''} ${+d.slice(8) === 1 ? 'm1' : ''}" data-d="${d}" title="${esc(fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' }))}"><span>${esc(mo.charAt(0).toUpperCase() + mo.slice(1))}</span><b>${esc(wd.charAt(0).toUpperCase() + wd.slice(1))}<i>,</i> ${+d.slice(8)}</b></button>`; } return h; })()}</div>
      <button type="button" class="cal-flt ${S.calSel !== 'all' || S.showCancel ? 'on' : ''} ${act.some(isDue) ? 'due' : ''}" id="c-flt" title="Кого показати: майстри, скасовані записи, підсумок дня">${IC.filter}</button>
      ${S.day !== today() ? `<button type="button" class="cal-now" id="c-now" title="Повернутись до сьогодні" aria-label="Сьогодні"><span>${+today().slice(8)}</span></button>` : ''}
      <div class="cal-days-sp"></div>`;
    const body = $('#c-body'), who = () => calFilter(main, ms, perM, sum, ord); $('#c-ord0').onclick = () => ord.set(null);
    $('#c-flt').onclick = who; const now = $('#c-now'); if (now) now.onclick = () => go('#/staff/cal/' + today());
    $('#st-cal').innerHTML = `<div class="seg" role="group" aria-label="Вигляд календаря"><button type="button" data-cm="grid" class="${S.calMode === 'grid' ? 'on' : ''}" title="Сітка по годинах" aria-label="Сітка">${IC.cal}</button><button type="button" data-cm="list" class="${S.calMode === 'grid' ? '' : 'on'}" title="Список" aria-label="Список">${IC.list}</button></div>
      <button type="button" class="btn ico" id="ch-lock" title="Закрити час або день для запису (відпустка, лікар…)" aria-label="Закрити час">${IC.lock}</button>`;
    $$('[data-cm]', $('#st-cal')).forEach((b) => (b.onclick = () => b.dataset.cm !== S.calMode && $('#c-mode')?.click()));
    $('#ch-lock').onclick = () => $('#c-block')?.click();
    if (!shown.length) body.innerHTML = '<div class="card empty"><div class="big">👩‍🎨</div>Немає майстрів, які приймають записи. Додайте їх у розділі «Персонал».</div>';
    else if (S.calMode === 'grid') drawGrid(body, shown, dd, appts, who, ord); else drawList(body, shown, dd, appts);
    const nav = (d) => go('#/staff/cal/' + d);
    $('#c-prev').onclick = () => nav(addDays(S.day, -1)); $('#c-next').onclick = () => nav(addDays(S.day, 1));
    const t = $('#c-today'); if (t) t.onclick = () => nav(today());
    $('#c-date').onchange = (e) => e.target.value && nav(e.target.value); datePop($('#c-date'));
    // дата в шапці (як в EasyWeek): «Сьогодні, 1 грудня ⌄» — натиск відкриває календар для вибору дня
    const ttl = $('#st-ttl');
    if (ttl) {
      const lbl = innerWidth < 600 ? fmtDay(S.day, { day: 'numeric', month: 'short' }).replace('.', '') : S.day === today() ? 'Сьогодні, ' + fmtDay(S.day, { day: 'numeric', month: 'long' })
        : fmtDay(S.day, { weekday: 'short', day: 'numeric', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
      ttl.innerHTML = `<label class="ttl-date" title="Обрати дату в календарі"><span>${esc(lbl)}</span><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        <input type="date" id="c-date2" value="${S.day}" aria-label="Обрати дату"></label>`;
      $('#c-date2').onchange = (e) => e.target.value && nav(e.target.value); datePop($('#c-date2'));
    }
    // смужка днів (як в EasyWeek): обраний день — посередині
    const cds = $('#c-days');
    if (cds) { const on = $('.cd.on', cds); if (on) cds.scrollLeft = on.offsetLeft - (cds.clientWidth - on.offsetWidth) / 2;
      $$('.cd', cds).forEach((b) => (b.onclick = () => b.dataset.d !== S.day && nav(b.dataset.d))); }
    // свайп вліво / вправо по календарю — наступний / попередній день (якщо стовпчики майстрів не гортаються вбік)
    if (S.swipeIn) { body.classList.add(S.swipeIn > 0 ? 'sw-in-r' : 'sw-in-l'); S.swipeIn = 0; }
    let sw = null;
    body.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || e.target.closest('input, textarea, select, button.cal-fs')) { sw = null; return; }
      const t = e.touches[0], sc = e.target.closest('.cal-xs, .cal-hx');
      const hs = sc && sc.scrollWidth > sc.clientWidth + 2 ? sc : null;
      sw = { x: t.clientX, y: t.clientY, t: Date.now(), hs, left: hs ? hs.scrollLeft : 0 };
    }, { passive: true });
    body.addEventListener('touchmove', () => { if (sw && document.body.classList.contains('cal-dragging')) sw = null; }, { passive: true });
    body.addEventListener('touchend', (e) => {
      const g = sw; sw = null; if (!g || document.body.classList.contains('cal-dragging')) return;
      const t = e.changedTouches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.5 || Date.now() - g.t > 700) return;
      if (g.hs) { const max = g.hs.scrollWidth - g.hs.clientWidth; if (dx < 0 && g.left < max - 2) return; if (dx > 0 && g.left > 2) return; }
      const dir = dx < 0 ? 1 : -1; S.swipeIn = dir;
      body.style.transition = 'transform .14s ease, opacity .14s ease'; body.style.transform = `translateX(${dir > 0 ? -36 : 36}px)`; body.style.opacity = '.35';
      setTimeout(() => nav(addDays(S.day, dir)), 120);
    }, { passive: true });
    $('#c-mode').onclick = () => { S.calMode = S.calMode === 'grid' ? 'list' : 'grid'; ls.set('calMode', S.calMode); if (S.calMode !== 'grid') calFull(body, false, true); pCal(main, S.day); };
    $('#c-new').onclick = () => newAppt({ mid: S.calSel !== 'all' ? S.calSel : isBoss() ? null : S.me.id, day: S.day });
    $('#c-block').onclick = () => blockSheet({ mid: S.calSel !== 'all' ? S.calSel : isBoss() ? null : S.me.id, day: S.day });
    $$('[data-sel]', main).forEach((b) => (b.onclick = () => { S.calSel = b.dataset.sel; pCal(main, S.day); }));
    $('#c-cn').onchange = (e) => { S.showCancel = e.target.checked; pCal(main, S.day); };
    if (back) back();
  }
  /* ---- записи в календарі оновлюються самі: коли повернулись у програму і раз на 30 с, поки календар на екрані.
     Спершу легкий запит (номер, статус, час зміни); повні дані беремо й перемальовуємо, лише якщо щось змінилось ---- */
  const apSig = (a) => [a.status, a.updated_at || a.starts_at, a.visits?.confirmed_at || '', (Array.isArray(a.payments) ? a.payments[0] : a.payments)?.amount ?? ''].join('|');
  const apMap = (l) => Object.fromEntries(l.map((a) => [a.id, apSig(a)]));
  const daySig = (day, d) => JSON.stringify([day, d.appts.map((a) => a.id + '|' + apSig(a)).sort(), d.blocks.map((b) => [b.id, b.staff_id, b.starts_at, b.ends_at, b.reason].join('|')).sort(), d.over.map((o) => [o.staff_id, o.is_off, o.start_time, o.end_time].join('|')).sort()]);
  async function daySigNow(day) {
    const from = kDate(day, 0).toISOString(), to = kDate(addDays(day, 1), 0).toISOString();
    const [a, b, o] = await Promise.all([
      sb.from('appointments').select('id,status,starts_at,updated_at,visits(confirmed_at),payments(amount)').gte('starts_at', from).lt('starts_at', to),
      sb.from('blocks').select('id,staff_id,starts_at,ends_at,reason').lt('starts_at', to).gt('ends_at', from),
      sb.from('day_overrides').select('staff_id,is_off,start_time,end_time').eq('day', day)]);
    for (const x of [a, b, o]) if (x.error) throw x.error;
    return daySig(day, { appts: a.data, blocks: b.data, over: o.data });
  }
  const calPos = (main) => {   // запамʼятати прокрутку сітки, смужки днів і сторінки; повертає функцію «поставити назад»
    const g = () => ({ w: $('.cal-wrap', main), xs: $('.cal-xs', main), hx: $('.cal-hx', main), dy: $('#c-days', main), ch: $('.cal-chips', main) });
    const a = g(), y = scrollY, t = a.w && a.w.scrollTop + +a.w.dataset.o, l = a.xs?.scrollLeft, d = a.dy?.scrollLeft, c = a.ch?.scrollLeft;
    return () => { const b = g(); if (a.w && b.w) { b.w.scrollTop = t - b.w.dataset.o; b.xs.scrollLeft = b.hx.scrollLeft = l; } if (d && b.dy) b.dy.scrollLeft = d; if (a.ch && b.ch) b.ch.scrollLeft = c; scrollTo(0, y); };
  };
  // не чіпаємо календар, поки палець чи мишка на ньому, він гортається, відкрите вікно або вибір дати
  let hold = 0, scrAt = 0, dateAt = 0, calT = 0, wakeAt = 0, actAt = Date.now(), dayNow = today(), dayPend = null, rollT = 0;
  const calBusy = () => sheets.length > 0 || (hold && Date.now() - hold < 2e4) || Date.now() - scrAt < 1200 || document.body.classList.contains('cal-dragging') || (document.activeElement?.type === 'date' && Date.now() - dateAt < 6e4);
  ['touchstart', 'mousedown'].forEach((t) => document.addEventListener(t, (e) => { hold = actAt = Date.now(); if (e.target?.type === 'date') dateAt = hold; }, { capture: true, passive: true }));
  ['touchend', 'touchcancel', 'mouseup'].forEach((t) => document.addEventListener(t, (e) => { if (!e.touches?.length) hold = 0; }, { capture: true, passive: true }));
  document.addEventListener('scroll', () => (scrAt = Date.now()), { capture: true, passive: true });
  async function calWatch(again) {
    clearTimeout(calT); const main = $('#st-main'), day = S.day, on = () => day === S.day && main?.isConnected && !!$('#c-body', main) && document.body.classList.contains('on-cal');
    if (document.hidden || !S.me || !S.calSig || !on()) return;
    const later = () => { calT = setTimeout(() => calWatch(again), 2000); };
    if (calBusy()) return later();
    let dd; try {
      if (await daySigNow(day) === S.calSig && S.dayAppts.filter(isDue).length === S.calDue) return;
      if (!on()) return;
      dd = await dayData(day);
      const miss = dd.appts.find((a) => !svcById(a.service_id)); if (miss && S.calMiss !== miss.service_id) { S.calMiss = miss.service_id; await loadAll(); }   // щойно додана послуга
    } catch (e) { if (again !== true) calT = setTimeout(() => calWatch(true), 5000); return; }   // немає інтернету — лишаємо, що є
    if (!on()) return; if (calBusy()) return later();
    const old = S.calMap; await pCal(main, day, dd);
    dd.appts.filter((a) => old[a.id] !== S.calMap[a.id]).forEach((a) => $$(`[data-ap="${a.id}"]`, main).forEach((x) => (x.closest('.ap,.ap-row') || x).classList.add('fresh')));   // нове й змінене коротко підсвічуємо
  }
  /* програма лишилась відкритою на ніч: настав новий день — календар переходить на сьогодні. Якщо був відкритий не «сьогодні», а інший день, —
     лише коли програмою не користувались 3 години (щоб не забрати день, з яким саме працюють) */
  async function dayRoll() {
    clearTimeout(rollT); const t = today(), again = (ms) => { rollT = setTimeout(dayRoll, ms); };
    if (t !== dayNow) { dayPend = { d: S.day, was: S.day === dayNow }; dayNow = t; }
    if (!dayPend || document.hidden || !S.me) return;
    if (S.day !== dayPend.d) { dayPend = null; return; }   // день уже перемкнули самі
    if (!dayPend.was && Date.now() - actAt < 108e5) return;
    if (!$('#st-main') || !document.body.classList.contains('on-cal')) { dayPend = null; S.day = t; return; }   // відкрито інший розділ — календар потім відкриється на сьогодні
    if (!$('#c-body') || calBusy()) return again(2000);
    try { await daySigNow(t); } catch (e) { return again(5000); }   // телефон щойно прокинувся, інтернету ще немає
    if (!dayPend || S.day !== dayPend.d || !$('#c-body')) return; if (calBusy()) return again(2000);
    dayPend = null; toast(`Новий день: показую сьогодні, ${fmtDay(t, { day: 'numeric', month: 'long' })}`); go('#/staff/cal/' + t);
  }
  const wake = () => { if (document.hidden || !S.me || !$('#st-main') || Math.abs(Date.now() - wakeAt) < 3000) return; wakeAt = Date.now(); pollNotif(); dayRoll(); calWatch(); };
  document.addEventListener('visibilitychange', wake); ['pageshow', 'online'].forEach((t) => addEventListener(t, wake));
  // телефон: кого показати в календарі — усіх чи одного майстра, скасовані записи; тут же підсумок дня
  function calFilter(main, ms, perM, sum, ord) {
    const row = (id, ic, n, k, up) => `<div class="list-row fl ${S.calSel === id ? 'on' : ''}" data-fs="${id}" title="Показати: ${esc(n)}">${ic}<div class="grow nm">${esc(n)}</div>${k ? `<span class="cal-cnt" title="Записів за день">${k}</span>` : ''}${ms.length < 2 ? '' : up ? `<button type="button" class="btn ico sm fl-up" data-up="${id}" title="Поставити стовпчик на місце лівіше" aria-label="Лівіше">↑</button>` : '<span class="fl-up"></span>'}<span class="fl-v">${S.calSel === id ? '✓' : ''}</span></div>`;
    const s = sheet({ title: 'Кого показати', body: `<div class="sm mut mb">${esc(fmtDay(S.day, { day: 'numeric', month: 'long' }))}: ${sum}</div>
      <div id="fl-l"></div>
      <label class="sw mt" title="Показувати також скасовані записи"><input type="checkbox" id="fl-cn" ${S.showCancel ? 'checked' : ''}><i></i><span class="b">Показувати скасовані записи</span></label>${$('.cal-wrap', main) && !S.calFull ? '<div><button type="button" class="btn sm mt" id="fl-fs" title="Лишити на екрані тільки сітку">⛶ Сітка на весь екран</button></div>' : ''}` });
    const draw = () => { s.close(); pCal(main, S.day); };
    const list = () => { const l = $('#fl-l', s.el);
      l.innerHTML = (ms.length > 1 ? row('all', `<span class="ava s">${IC.users}</span>`, 'Усі майстри', ms.reduce((t, m) => t + perM(m), 0)) : '') + ms.map((m, i) => row(m.id, avatar(m, 's'), fullName(m), perM(m), i > 0)).join('')
        + (ms.length > 1 ? `<div class="hint">Порядок стовпчиків: натискайте ↑ або затисніть імʼя вгорі сітки й потягніть убік. Він лише для вас, на цьому пристрої.</div>${ord.custom() ? '<button type="button" class="btn sm mt" id="fl-o0" title="Повернути стовпчики у звичний порядок">↺ Звичний порядок</button>' : ''}` : '');
      $$('[data-fs]', l).forEach((r) => (r.onclick = () => { S.calSel = r.dataset.fs; draw(); }));
      $$('[data-up]', l).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const ids = ms.map((m) => m.id), i = ids.indexOf(b.dataset.up); ids.splice(i - 1, 0, ids.splice(i, 1)[0]); ord.set(ids); list(); }));
      const o0 = $('#fl-o0', l); if (o0) o0.onclick = () => { ord.set(null); list(); }; };
    list();
    const fs = $('#fl-fs', s.el); if (fs) fs.onclick = () => { s.close(); calFull($('#c-body'), true, true); };
    $('#fl-cn', s.el).onchange = (e) => { S.showCancel = e.target.checked; draw(); };
  }
  // картку майстра з календаря відкривають власниця/адмін (будь-яку) і майстер (лише свою)
  const canCard = (m) => isBoss() || m.id === S.me.id;
  // візит: послуги одного клієнта в одного майстра підряд (без розриву) показуються одним блоком
  // запис уже закінчився, а його не закрили (не «Завершено» / «Не прийшла») — підсвічуємо, щоб закрили до вечірньої перевірки
  const isDue = (a) => a.status === 'booked' && Date.parse(a.ends_at) < nowMs();
  const gDue = (g) => g.items.some(isDue);
  const DUE_T = '⏰ Не закрито: візит уже минув — відкрийте й позначте «Завершено» або «Не прийшла». ';
  function visitGroups(list) {
    const out = [];
    list.forEach((a) => { const last = out[out.length - 1];
      if (last && a.status !== 'cancel' && last.status !== 'cancel' && last.items[0].visit_id === a.visit_id && Math.abs(Date.parse(a.starts_at) - Date.parse(last.items[last.items.length - 1].ends_at)) <= 6e4) {
        last.items.push(a); if (a.status === 'booked') last.status = 'booked';
      } else out.push({ status: a.status, items: [a] }); });
    return out;
  }
  const apHtml = (a) => `<span class="t">${fmtT(a.starts_at)}–${fmtT(a.ends_at)}${a.visits?.source === 'online' ? ' 🌐' : ''}${a.visits?.confirmed_at && a.status === 'booked' ? ' <span title="Клієнт(ка) підтвердив(ла) візит у Telegram">✅</span>' : ''}</span><b>${esc(a.clients?.name || '')}</b>${esc(svcById(a.service_id)?.name || '')}`;
  function drawGrid(body, shown, dd, appts, who = null, ord = null) {
    const PX = 1.25;
    let s0 = toMin(S.settings.open_time), s1 = toMin(S.settings.close_time);
    shown.forEach((m) => { const h = hoursFor(m.id, S.day, dd.over); if (h) { s0 = Math.min(s0, h[0]); s1 = Math.max(s1, h[1]); } });
    appts.forEach((a) => { s0 = Math.min(s0, kParts(a.starts_at).min); s1 = Math.max(s1, dayOf(a.ends_at) === S.day ? kParts(a.ends_at).min : 1440); });
    s0 = Math.floor(s0 / 60) * 60; s1 = Math.ceil(s1 / 60) * 60;
    const H = (s1 - s0) * PX, y = (m) => (m - s0) * PX;
    let times = ''; for (let m = s0; m <= s1; m += 60) times += `<div style="top:${y(m)}px">${toHM(m)}</div>`;
    let lines = ''; for (let m = s0; m < s1; m += 30) lines += `<div class="hl ${m % 60 ? '' : 'h'}" style="top:${y(m)}px"></div>`;
    const G = {};   // візит (група послуг) за id першого запису — для перетягування
    const cols = shown.map((m) => {
      const hh = hoursFor(m.id, S.day, dd.over);
      const off = !hh ? `<div class="off" style="top:0;height:${H}px"></div>` : (hh[0] > s0 ? `<div class="off" style="top:0;height:${y(hh[0])}px"></div>` : '') + (hh[1] < s1 ? `<div class="off" style="top:${y(hh[1])}px;height:${H - y(hh[1])}px"></div>` : '');
      const bl = dd.blocks.filter((b) => b.staff_id === m.id).map((b) => { const a = dayOf(b.starts_at) < S.day ? 0 : kParts(b.starts_at).min, e = dayOf(b.ends_at) > S.day ? 1440 : kParts(b.ends_at).min;
        return `<div class="blk" data-blk="${b.id}" style="top:${y(Math.max(a, s0))}px;height:${Math.max(18, (Math.min(e, s1) - Math.max(a, s0)) * PX)}px" title="Закритий час: ${esc(b.reason)}. Натисніть, щоб відкрити">${IC.lock} ${esc(b.reason)}</div>`; }).join('');
      const ap = visitGroups(appts.filter((a) => a.staff_id === m.id)).map((g) => { const a = g.items[0], z = g.items[g.items.length - 1]; G[a.id] = g;
        const st = kParts(a.starts_at).min, en = dayOf(z.ends_at) === S.day ? kParts(z.ends_at).min : 1440, box = `style="top:${y(st)}px;height:${Math.max(24, (en - st) * PX - 2)}px"`;
        const due = gDue(g) ? ' due' : '', dt0 = due ? DUE_T : '';
        if (g.items.length === 1) return `<div class="ap ${a.status}${due}" data-ap="${a.id}" ${box} title="${dt0}${esc(STATUS[a.status])}: ${esc(a.clients?.name)} — ${esc(svcById(a.service_id)?.name)}">${apHtml(a)}</div>`;
        return `<div class="ap grp ${g.status}${due}" data-ap="${a.id}" ${box} title="${dt0}Візит: ${g.items.length} ${plural(g.items.length, 'послуга', 'послуги', 'послуг')} — ${esc(a.clients?.name)}"><span class="t">${fmtT(a.starts_at)}–${fmtT(z.ends_at)}${a.visits?.source === 'online' ? ' 🌐' : ''}${a.visits?.confirmed_at && g.status === 'booked' ? ' ✅' : ''} · ${g.items.length} ${plural(g.items.length, 'послуга', 'послуги', 'послуг')}</span><b>${esc(a.clients?.name || '')}</b>`
          + g.items.map((x) => `<div class="ap-ln ${x.status}" data-ap="${x.id}" title="Відкрити: ${esc(svcById(x.service_id)?.name)}">${fmtT(x.starts_at)} ${esc(svcById(x.service_id)?.name || '')}</div>`).join('') + `</div>`; }).join('');
      return `<div class="cal-col" data-col="${m.id}" style="height:${H}px" title="Натисніть на вільне місце, щоб записати клієнта">${lines}${off}${bl}${ap}</div>`;
    }).join('');
    const n = shown.length, phone = innerWidth < 600;   // на телефоні вужча колонка часу й майстрів — видно 2,5 майстра
    // вгору-вниз гортається вся сітка (.cal-wrap), вбік — лише стовпчики майстрів (.cal-xs) разом із шапкою;
    // так палець, що йде трохи навскіс, не тягне сітку по діагоналі
    const tw = phone ? 46 : 56, cols_t = `repeat(${n},minmax(0,1fr));min-width:${n * (n > 1 ? (phone ? 128 : 150) : 200)}px`;   // ширина не залежить від довжини імен — шапка завжди рівно над стовпчиками
    const mvT = n > 1 && ord ? '. Щоб переставити стовпчик — затисніть імʼя й потягніть убік' : '';
    const nmOf = (m) => `<span class="ch-n"><span class="ell">${esc(m.first_name)}</span>${phone && m.experience ? `<small class="ell">${esc(m.experience)}</small>` : ''}</span>`;
    // скільки візитів у кожної майстрині за день (як в EasyWeek — цифра біля імені)
    const cnt = (m) => { const k = visitGroups(appts.filter((a) => a.staff_id === m.id && a.status !== 'cancel')).length;
      return k ? `<span class="cal-cnt" title="${k} ${plural(k, 'запис', 'записи', 'записів')} за день">${k}</span>` : ''; };
    body.innerHTML = `<div class="cal-wrap" style="--tw:${tw}px">
      <div class="cal-hd">${phone ? `<button type="button" class="cal-head tm cal-fs" id="c-who" title="Кого показати: майстри, скасовані записи" aria-label="Кого показати">${IC.users.replace('<svg', '<svg width="22" height="22"')}</button>` : `<button type="button" class="cal-head tm cal-fs" id="c-fs" title="${S.calFull ? 'Вийти з повноекранного режиму (Esc)' : 'Відкрити сітку на весь екран'}">${S.calFull ? FS_OFF : FS_ON}</button>`}
        <div class="cal-hx"><div class="cal-hg" style="grid-template-columns:${cols_t}">${shown.map((m) => canCard(m) ? `<a class="cal-head lnk" data-h="${m.id}" draggable="false" href="#/staff/team/${m.id}" title="Відкрити картку: ${esc(fullName(m))}${mvT}">${avatar(m, 's')}${nmOf(m)}${cnt(m)}</a>` : `<div class="cal-head" data-h="${m.id}" title="${esc(fullName(m))}${mvT}">${avatar(m, 's')}${nmOf(m)}${cnt(m)}</div>`).join('')}</div></div></div>
      <div class="cal-bd"><div class="cal-times" style="height:${H}px">${times}</div>
        <div class="cal-xs"><div class="cal-grid" style="grid-template-columns:${cols_t}">${cols}</div></div></div></div>`;
    const wrap = $('.cal-wrap', body), xs = $('.cal-xs', body), hx = $('.cal-hx', body); wrap.dataset.o = s0 * PX;
    // шапка з іменами їде вбік разом зі стовпчиками (і навпаки — можна гортати за шапку)
    const sync = (from, to) => () => { if (Math.abs(to.scrollLeft - from.scrollLeft) > 0.5) to.scrollLeft = from.scrollLeft; };
    xs.addEventListener('scroll', sync(xs, hx), { passive: true }); hx.addEventListener('scroll', sync(hx, xs), { passive: true });
    calFull(body, S.calFull);
    // сітка займає весь екран до нижнього меню — гортається всередині, а не вся сторінка
    const fit = () => { if (!wrap.isConnected) { removeEventListener('resize', fit); return window.visualViewport?.removeEventListener('resize', fit); } if (wrap.classList.contains('full')) { wrap.style.maxHeight = ''; return; }
      const tabs = $('#st-tabs'), end = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect().top : innerHeight;   // де справді починається нижнє меню
      const cd = $('#c-days'), cdh = cd && getComputedStyle(cd).position === 'fixed' ? cd.offsetHeight + 8 : 0;   // смужка днів над нижнім меню
      wrap.style.maxHeight = Math.max(280, end - (wrap.getBoundingClientRect().top + scrollY) - (innerWidth < 600 ? 0 : cdh + 14)) + 'px'; };   // телефон: сітка до самого меню, смужка днів лежить поверх (відступ — у .cal-bd)
    fit(); addEventListener('resize', fit); window.visualViewport?.addEventListener('resize', fit); S.calFit = fit;
    [400, 1200].forEach((t) => setTimeout(fit, t));   // iPhone з іконки розтягує екран на повну висоту вже після відкриття
    const fsb = $('#c-fs', body), wb = $('#c-who', body); if (fsb) fsb.onclick = () => calFull(body, !S.calFull, true); if (wb) wb.onclick = () => who && who();
    const first = appts[0] ? kParts(appts[0].starts_at).min : S.day === today() ? kParts(new Date(nowMs())).min : s0 + 60;
    wrap.scrollTop = Math.max(0, y(first) - 60);
    $$('.cal-col', body).forEach((c) => (c.onclick = (e) => {
      if (e.target.closest('.ap,.blk')) return;
      const r = c.getBoundingClientRect(), m = Math.max(s0, Math.min(s1 - 1, s0 + (e.clientY - r.top) / PX));
      hourSheet({ mid: c.dataset.col, m, dd, x: e.clientX, y: e.clientY }, (min) => newAppt({ mid: c.dataset.col, day: S.day, min }));
    }));
    bindDay(body, dd);
    gridDrag(body, { s0, s1, PX, G });
    if (n > 1 && ord) headDrag(body, ord);
  }

  /* ---- натиск на вільне місце сітки: чверті цієї години (як в EasyWeek), далі — «Новий запис» з обраним часом ---- */
  function hourSheet({ mid, m, dd, x, y }, onPick) {
    const h = Math.floor(m / 60) * 60, near = Math.floor(m / 15) * 15, base = kDate(S.day, 720).getTime() - 720 * 6e4;
    const bz = [...dd.appts.filter((a) => a.staff_id === mid && ['booked', 'done'].includes(a.status)), ...dd.blocks.filter((b) => b.staff_id === mid)].map((v) => [Date.parse(v.starts_at), Date.parse(v.ends_at)]);
    const taken = (t) => bz.some(([a, b]) => a <= base + t * 6e4 && b > base + t * 6e4), date = fmtDay(S.day, { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
    // «Закрити час»: від першої вільної чверті цієї години, на годину або до наступного запису; майстриня закриває лише свій час
    const free = [0, 15, 30, 45].map((k) => h + k).find((t) => !taken(t)) ?? null, next = free == null ? 0 : Math.min(free + 60, 1439, ...bz.map(([a]) => Math.round((a - base) / 6e4)).filter((t) => t > free));
    const s = sheet({ title: `${date} · ${esc(byId(mid)?.first_name || '')}`,
      body: [0, 15, 30, 45].map((k) => h + k).map((t) => (taken(t) ? `<button type="button" class="tmq-r" disabled><span>${toHM(t)}</span><small>зайнято</small></button>`
        : `<button type="button" class="tmq-r" data-tq="${t}" title="Новий запис на ${toHM(t)}"${t === near ? ' autofocus' : ''}><span>${toHM(t)}</span></button>`)).join('')
        + (free == null || !(isBoss() || mid === S.me.id) ? '' : `<button type="button" class="tmq-r tmq-b" data-tb title="Обід, перерва чи інша справа — клієнти не зможуть записатись на цей час"><span>${IC.lock} Закрити час</span><small>обід, перерва</small></button>`),
      foot: '<button type="button" class="btn" data-c title="Сховати це віконце">Скасувати</button>' });
    s.ov.classList.add('tmq');
    if (innerWidth >= 760) {   // компʼютер і планшет — невелике віконце біля місця натискання
      const w = s.el.offsetWidth, eh = s.el.offsetHeight; s.el.style.position = 'absolute';
      s.el.style.left = Math.max(12, Math.min(innerWidth - w - 12, x - w / 2)) + 'px'; s.el.style.top = Math.max(12, Math.min(innerHeight - eh - 12, y - 24)) + 'px';
    }
    $('[data-c]', s.el).onclick = () => s.close();
    $$('[data-tq]', s.el).forEach((b) => (b.onclick = () => { s.close(); onPick(+b.dataset.tq); }));
    const tb = $('[data-tb]', s.el); if (tb) tb.onclick = () => { s.close(); blockSheet({ mid, day: S.day, from: free, to: next }); };
  }

  /* ---- переставити стовпчик майстрині: за імʼя вгорі — мишкою одразу, пальцем затиснути ~0,4 с і тягнути вбік ---- */
  function headDrag(body, ord) {
    const hg = $('.cal-hg', body), hx = $('.cal-hx', body), xs = $('.cal-xs', body), wrap = $('.cal-wrap', body);
    let d = null, done = 0;
    const begin = (t, x, y, touch) => { const h = t.closest('[data-h]'); if (!h) return;
      d = { i: [...hg.children].indexOf(h), x0: x, y0: y, x, touch, on: false }; d.to = d.i; if (touch) d.t = setTimeout(start, 380); };
    const start = () => { if (!d) return;
      d.on = true; d.h = [...hg.children]; d.c = [...$('.cal-grid', body).children]; d.w = d.h[d.i].getBoundingClientRect().width; d.l0 = hx.scrollLeft;
      [d.h[d.i], d.c[d.i]].forEach((e) => e.classList.add('hd-drg')); wrap.classList.add('hd-mv'); document.body.classList.add('cal-dragging');
      hideTip(); try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* */ }
      d.k = setInterval(() => { const r = hx.getBoundingClientRect(), s = Math.abs(d.x - d.x0) < 8 ? 0 : d.x < r.left + 36 ? -9 : d.x > r.right - 36 ? 9 : 0;   // біля краю — сітка сама їде вбік
        if (s) { hx.scrollLeft += s; xs.scrollLeft = hx.scrollLeft; place(); } }, 30); };
    const place = () => { const last = d.h.length - 1, dx = Math.max(-d.i * d.w, Math.min((last - d.i) * d.w, d.x - d.x0 + hx.scrollLeft - d.l0));
      d.to = Math.max(0, Math.min(last, Math.round(d.i + dx / d.w)));
      d.h.forEach((h, j) => { const v = j === d.i ? dx : j > d.i && j <= d.to ? -d.w : j < d.i && j >= d.to ? d.w : 0; [h, d.c[j]].forEach((e) => (e.style.transform = v ? `translateX(${v}px)` : '')); }); };
    const end = (keep = true) => { if (!d) return; const x = d; d = null; clearTimeout(x.t); clearInterval(x.k); if (!x.on) return;
      done = Date.now(); document.body.classList.remove('cal-dragging'); wrap.classList.remove('hd-mv');
      [...x.h, ...x.c].forEach((e) => { e.style.transform = ''; e.classList.remove('hd-drg'); });
      if (!keep || x.to === x.i) return;
      const ids = x.h.map((h) => h.dataset.h); ids.splice(x.to, 0, ids.splice(x.i, 1)[0]); ord.set(ids); };
    hg.addEventListener('touchstart', (e) => { end(false); if (e.touches.length === 1) begin(e.target, e.touches[0].clientX, e.touches[0].clientY, true); }, { passive: true });
    hg.addEventListener('touchmove', (e) => { if (!d) return; const t = e.touches[0];
      if (!d.on) { if (Math.hypot(t.clientX - d.x0, t.clientY - d.y0) > 8) { clearTimeout(d.t); d = null; } return; }   // палець одразу поїхав — це звичайне гортання
      e.preventDefault(); d.x = t.clientX; place(); }, { passive: false });
    hg.addEventListener('touchend', (e) => { if (d && d.on) e.preventDefault(); end(); });
    hg.addEventListener('touchcancel', () => end(false));
    hg.addEventListener('contextmenu', (e) => { if (d && d.touch) e.preventDefault(); });
    hg.addEventListener('dragstart', (e) => e.preventDefault());
    hg.addEventListener('click', (e) => { if (Date.now() - done < 400) { e.preventDefault(); e.stopPropagation(); } }, true);
    hg.addEventListener('mousedown', (e) => { if (e.button) return; begin(e.target, e.clientX, e.clientY, false); if (!d) return;
      const mv = (v) => { if (!d) return; d.x = v.clientX; if (!d.on) { if (Math.abs(d.x - d.x0) < 7) return; start(); } place(); };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); end(); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up); });
  }

  /* ---- перетягування запису в сітці: мишкою одразу, пальцем — затиснути ~0,4 с і тягнути ---- */
  function gridDrag(body, { s0, s1, PX, G }) {
    if (S.dragOff) S.dragOff();
    const wrap = $('.cal-wrap', body); if (!wrap) return;
    const step = STEP;
    let d = null, skipClick = false;
    const can = (g) => g.items.every((a) => a.status === 'booked') && (isBoss() || g.items[0].staff_id === S.me.id || g.items.every(madeByMe));
    const colAt = (x) => $$('.cal-col', body).find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x <= r.right; });
    const durOf = (g) => (Date.parse(g.items[g.items.length - 1].ends_at) - Date.parse(g.items[0].starts_at)) / 6e4;
    const begin = (el, g, x, y, touch) => {
      const r = el.getBoundingClientRect();
      d = { el, g, x0: x, y0: y, dy: y - r.top, on: false, touch, t: 0, col: null, min: null };
      if (touch) d.t = setTimeout(() => { if (d && !d.on) { start(); move(d.x0, d.y0); } }, 380);
    };
    const start = () => {
      d.on = true; d.el.classList.add('drg-src');
      d.gh = d.el.cloneNode(true); d.gh.classList.add('drg-gh'); d.gh.removeAttribute('data-ap'); d.gh.removeAttribute('title');
      $$('[data-ap]', d.gh).forEach((x) => x.removeAttribute('data-ap'));
      d.gh.insertAdjacentHTML('afterbegin', '<div class="drg-t"></div>');
      document.body.classList.add('cal-dragging'); hideTip(); try { navigator.vibrate && navigator.vibrate(12); } catch (e) { /* */ }
    };
    const move = (x, y) => {
      if (!d) return;
      if (!d.on) { if (Math.hypot(x - d.x0, y - d.y0) < 8) return; if (d.touch) { clearTimeout(d.t); d = null; return; } start(); }
      const wr = wrap.getBoundingClientRect();   // біля краю — сітка сама прокручується
      if (y < wr.top + 70) wrap.scrollTop -= 14; else if (y > wr.bottom - (innerWidth < 600 && !S.calFull ? 92 : 40)) wrap.scrollTop += 14;   // на телефоні низ сітки під смужкою днів
      const xs = $('.cal-xs', body); if (xs) { if (x < wr.left + 60) xs.scrollLeft -= 14; else if (x > wr.right - 30) xs.scrollLeft += 14; }
      const col = colAt(x) || d.col; if (!col) return;
      const dur = durOf(d.g), cr = col.getBoundingClientRect();
      let m = Math.round((s0 + (y - d.dy - cr.top) / PX) / step) * step;
      m = Math.max(s0, Math.min(m, Math.max(s0, s1 - dur)));
      if (d.gh.parentNode !== col) col.appendChild(d.gh);
      d.col = col; d.min = m; d.gh.style.top = (m - s0) * PX + 'px';
      $('.drg-t', d.gh).textContent = `${toHM(m)}–${toHM(m + dur)} · ${byId(col.dataset.col)?.first_name || ''}`;
    };
    const end = async () => {
      if (!d) return; clearTimeout(d.t); const x = d; d = null; document.body.classList.remove('cal-dragging');
      if (!x.on) return;
      skipClick = true; setTimeout(() => (skipClick = false), 450);
      const g = x.g, a0 = g.items[0], from = kParts(a0.starts_at).min, mid = x.col?.dataset.col;
      const back = () => { x.gh?.remove(); x.el.classList.remove('drg-src'); };
      if (!mid || x.min == null || (mid === a0.staff_id && x.min === from)) return back();
      if (!isBoss() && mid !== S.me.id && !g.items.every(madeByMe)) { back(); return toast('Переносити можна лише у свій стовпчик', 'bad'); }
      if (mid !== a0.staff_id) { const bad = g.items.find((a) => !msOf(mid).some((m) => m.service_id === a.service_id));
        if (bad) { back(); return toast(`${byId(mid)?.first_name || 'Цей майстер'} не виконує «${svcById(bad.service_id)?.name || 'цю послугу'}»`, 'bad', 4500); } }
      const delta = x.min - from, other = mid !== a0.staff_id;
      const ok = await confirmBox(`Перенести ${g.items.length > 1 ? 'візит' : 'запис'} на ${toHM(x.min)}${other ? ` до майстра ${byId(mid)?.first_name || ''}` : ''}?`,
        { ok: 'Перенести', sub: esc(`${a0.clients?.name || ''} · ${g.items.map((a) => svcById(a.service_id)?.name || '').join(', ')} · було ${fmtT(a0.starts_at)}${other ? ', ' + (byId(a0.staff_id)?.first_name || '') : ''}`) });
      if (!ok) return back();
      const r = await moveAll(g.items.map((a) => ({ a, s: Date.parse(a.starts_at) + delta * 6e4, dur: durA(a) })), mid, S.day);
      if (r.cancelled) { back(); return refresh(); }
      if (r.error) { toast(movErr(r), 'bad', 5000); return refresh(); }
      toast(g.items.length > 1 ? 'Візит перенесено' : 'Запис перенесено'); refresh();
    };
    $$('.cal-col .ap', body).forEach((el) => { const g = G[el.dataset.ap]; if (!g || !can(g)) return;
      el.classList.add('drg'); el.title += ' · Перетягніть, щоб перенести';
      el.addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); begin(el, g, e.clientX, e.clientY, false); } });
      el.addEventListener('touchstart', (e) => { if (e.touches.length === 1) begin(el, g, e.touches[0].clientX, e.touches[0].clientY, true); }, { passive: true });
      el.addEventListener('contextmenu', (e) => { if (d) e.preventDefault(); });
    });
    const mm = (e) => d && move(e.clientX, e.clientY);
    const tm = (e) => { if (!d) return; if (d.on) e.preventDefault(); move(e.touches[0].clientX, e.touches[0].clientY); };
    const up = () => end();
    const ck = (e) => { if (skipClick && body.contains(e.target)) { e.stopPropagation(); e.preventDefault(); skipClick = false; } };
    document.addEventListener('mousemove', mm); document.addEventListener('mouseup', up);
    document.addEventListener('touchmove', tm, { passive: false }); document.addEventListener('touchend', up); document.addEventListener('touchcancel', up);
    document.addEventListener('click', ck, true);
    S.dragOff = () => { [['mousemove', mm], ['mouseup', up], ['touchmove', tm], ['touchend', up], ['touchcancel', up]].forEach(([k, f]) => document.removeEventListener(k, f)); document.removeEventListener('click', ck, true); S.dragOff = null; };
  }
  // сітка на весь екран: верхня смужка з датою й кнопками, сітка — на весь екран (і браузер на весь екран, де можна)
  const FS_ON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
  const FS_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
  function calFull(body, on, user = false) {
    on = !!on; S.calFull = on; document.body.classList.toggle('cal-full', on);
    if (!on) { const dy = $('#c-days'), c = dy && $('.cd.on', dy); if (c && !dy.scrollLeft) dy.scrollLeft = c.offsetLeft - (dy.clientWidth - c.offsetWidth) / 2; }   // смужка днів, перемальована під повним екраном, — знову на обраному дні
    calFullPos();
    const wrap = $('.cal-wrap', body), btn = $('#c-fs', body); if (!wrap) return;
    wrap.classList.toggle('full', on); if (on) wrap.style.maxHeight = '';   // на весь екран — до самого низу, без обмеження висоти
    if (btn) { btn.innerHTML = on ? FS_OFF : FS_ON; btn.title = on ? 'Вийти з повноекранного режиму (Esc)' : 'Відкрити сітку на весь екран'; }
    $('.cal-fbar', body)?.remove();
    if (on) {
      const lbl = relDay(S.day) === fmtDay(S.day, { weekday: 'short', day: 'numeric', month: 'short' }) ? fmtDay(S.day, { weekday: 'long', day: 'numeric', month: 'long' }) : relDay(S.day) + ', ' + fmtDay(S.day, { day: 'numeric', month: 'long' });
      wrap.insertAdjacentHTML('beforebegin', `<div class="cal-fbar"><button class="btn ico sm" data-fd="-1" title="Попередній день">${IC.back}</button><label class="cal-day cal-fday" title="Обрати дату в календарі"><span class="ell">${esc(lbl)}</span><svg class="cd-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><input type="date" id="cf-date" value="${S.day}" aria-label="Обрати дату" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label><button class="btn ico sm" data-fd="1" title="Наступний день">${IC.fwd}</button>
        ${S.day !== today() ? '<button class="btn sm" data-fd="0" title="Повернутись до сьогодні">Сьогодні</button>' : ''}<div class="grow"></div>
        <button class="btn sm pri" id="cf-new" title="Створити новий запис">${IC.plus}<span class="cf-t"> Запис</span></button><button class="btn ico sm" id="cf-x" title="Вийти з повноекранного режиму (Esc)">${IC.x}</button></div>`);
      $$('[data-fd]', body).forEach((b) => (b.onclick = () => go('#/staff/cal/' + (+b.dataset.fd ? addDays(S.day, +b.dataset.fd) : today()))));
      const cfd = $('#cf-date', body); cfd.onchange = (e) => e.target.value && go('#/staff/cal/' + e.target.value); datePop(cfd);
      $('#cf-new', body).onclick = () => $('#c-new')?.click();
      $('#cf-x', body).onclick = () => calFull(body, false, true);
    } else if (user && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (!on && S.calFit) setTimeout(S.calFit, 50);
  }
  // де починається сітка на весь екран: на компʼютері — праворуч від меню й під верхньою смужкою (меню не закриває), на телефоні — весь екран
  function calFullPos() {
    const nav = $('#st-nav'), top = $('.st-top'), wide = nav && getComputedStyle(nav).display !== 'none';
    document.body.style.setProperty('--cf-l', wide ? Math.round(nav.getBoundingClientRect().right) + 'px' : '0px');
    document.body.style.setProperty('--cf-t', wide && top ? Math.round(top.getBoundingClientRect().bottom) + 'px' : '0px');
  }
  addEventListener('resize', () => S.calFull && calFullPos());
  // Esc / вихід з повноекранного режиму браузера — закрити й нашу «повноекранну» сітку
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.calFull && !sheets.length && $('#c-body')) calFull($('#c-body'), false, true); });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.calFull && $('#c-body')) calFull($('#c-body'), false); });

  function drawList(body, shown, dd, appts) {
    body.innerHTML = `<div class="cal-list">${shown.map((m) => {
      const list = appts.filter((a) => a.staff_id === m.id); const hh = hoursFor(m.id, S.day, dd.over);
      const bl = dd.blocks.filter((b) => b.staff_id === m.id);
      return `<h4>${canCard(m) ? `<a class="m-lnk" href="#/staff/team/${m.id}" title="Відкрити картку: ${esc(fullName(m))}">${avatar(m, 's')} ${esc(fullName(m))}</a>` : `${avatar(m, 's')} ${esc(fullName(m))}`} <span class="mut sm" style="font-weight:600">${hh ? toHM(hh[0]) + '–' + toHM(hh[1]) : 'вихідний'} · ${list.length} ${plural(list.length, 'запис', 'записи', 'записів')}</span></h4>` +
        bl.map((b) => `<div class="ap-row noshow" data-blk="${b.id}" title="Закритий час. Натисніть, щоб відкрити"><div class="tm">${fmtT(b.starts_at)}<small>${fmtT(b.ends_at)}</small></div><div class="grow">${IC.lock} <b>${esc(b.reason)}</b></div></div>`).join('') +
        (visitGroups(list).map((g) => { const a = g.items[0], z = g.items[g.items.length - 1], many = g.items.length > 1;
          const due = gDue(g);
          return `<div class="ap-row ${g.status}${due ? ' due' : ''}" data-ap="${a.id}" title="${due ? DUE_T : ''}Відкрити запис"><div class="tm">${fmtT(a.starts_at)}<small>${fmtT(z.ends_at)}</small></div>
          <div class="grow"><div class="b ell">${esc(a.clients?.name || '')}${a.visits?.source === 'online' ? ' <span class="pill i" title="Клієнт записався онлайн">онлайн</span>' : ''}</div>`
          + (many ? g.items.map((x) => `<div class="sm mut ell ap-ln" data-ap="${x.id}" title="Відкрити: ${esc(svcById(x.service_id)?.name)}">${fmtT(x.starts_at)} · ${esc(svcById(x.service_id)?.name || '')}</div>`).join('') : `<div class="sm mut ell">${esc(svcById(a.service_id)?.name || '')}</div>`) + `</div>
          <div style="text-align:right"><span class="pill ${due ? 'due' : g.status}">${due ? '⏰ Не закрито' : STATUS[g.status]}</span><div class="sm b" style="margin-top:4px">${money(g.items.reduce((t, x) => t + +(x.payments?.amount ?? x.price), 0))}</div></div></div>`; }).join('') ||
          (hh ? `<div class="ap-row" style="border-left-color:var(--line2);cursor:pointer" data-new="${m.id}" title="Створити запис до ${esc(m.first_name)}"><div class="grow mut">Записів немає — ${IC.plus} записати</div></div>` : ''));
    }).join('')}</div>`;
    $$('[data-new]', body).forEach((r) => (r.onclick = () => newAppt({ mid: r.dataset.new, day: S.day })));
    bindDay(body, dd);
  }
  function bindDay(body, dd) {
    S.dayAppts = dd.appts;
    $$('[data-ap]', body).forEach((el) => (el.onclick = (e) => { e.stopPropagation(); openAppt(dd.appts.find((a) => a.id === el.dataset.ap)); }));
    $$('[data-blk]', body).forEach((el) => (el.onclick = async (e) => {
      e.stopPropagation(); const b = dd.blocks.find((x) => x.id === el.dataset.blk); const m = byId(b.staff_id);
      const s = sheet({ title: 'Закритий час', body: `<dl class="kv"><dt>Майстер</dt><dd>${esc(fullName(m))}</dd><dt>Коли</dt><dd>${esc(relDay(dayOf(b.starts_at)))}, ${fmtT(b.starts_at)}–${fmtT(b.ends_at)}</dd><dt>Причина</dt><dd>${esc(b.reason)}</dd></dl>`,
        foot: (isBoss() || b.staff_id === S.me.id) ? `<button class="btn red" id="b-del" title="Зробити цей час знову доступним для запису">Відкрити цей час</button>` : '' });
      const d = $('#b-del', s.el); if (d) d.onclick = () => busy(d, async () => {
        const { error } = await sb.from('blocks').delete().eq('id', b.id); if (error) return toast(errMsg(error), 'bad');
        s.close(); toast('Час відкрито для запису'); refresh();
      });
    }));
  }
  const refresh = () => { const h = location.hash; if (h.startsWith('#/staff/cal') || h === '#/staff' || h === '#staff') open(h.replace(/^#\/?staff\/?/, '')); else if (h.startsWith('#/staff/clients')) open('clients'); };

  /* ================= картка запису ================= */
  // запис, який майстриня сама створила до іншої майстрині, — може перенести або скасувати (виправити помилку)
  const madeByMe = (a) => !isBoss() && a.status === 'booked' && !!a.created_by && a.created_by === S.me.user_id && a.staff_id !== S.me.id;
  const staffByUser = (uid) => uid && S.staff.find((x) => x.user_id === uid);
  async function openAppt(a) {
    const m = byId(a.staff_id), sv = svcById(a.service_id), c = a.clients || {};
    const mine = isBoss() || a.staff_id === S.me.id, made = madeByMe(a);
    const who = a.visits?.source === 'online' ? 'клієнт(ка) онлайн' : staffByUser(a.created_by) ? (a.created_by === S.me.user_id ? 'ви' : staffByUser(a.created_by).first_name) : '';
    const pay = a.payments;
    const actions = made ? `
        <button class="btn" data-act="move" title="Ви створили цей запис — можна змінити день, час або майстра">Перенести</button>
        <button class="btn red" data-act="cancel" title="Ви створили цей запис — можна скасувати, якщо помилились">Скасувати</button>`
      : !mine ? '' : a.status === 'booked' ? `
        <button class="btn pri" data-act="done" title="Відмітити, що клієнт прийшов, і записати оплату">✓ Завершити й оплатити</button>
        <button class="btn" data-act="move" title="Змінити день, час або майстра">Перенести</button>
        <button class="btn" data-act="noshow" title="Клієнт не прийшов на запис">Не прийшов(ла)</button>
        <button class="btn red" data-act="cancel" title="Скасувати запис — час звільниться">Скасувати</button>`
      : a.status === 'done' ? (isBoss() ? `<button class="btn" data-act="done" title="Виправити суму або спосіб оплати">Змінити оплату</button><button class="btn red" data-act="booked" title="Повернути запис у стан «Записано» (оплата зникне)">Скасувати завершення</button>` : '')
      : `<button class="btn" data-act="booked" title="Повернути запис — знову «Записано»">Відновити запис</button>`;
    const s = sheet({ title: esc(sv?.name || 'Запис'), body: `
      <div class="row wrap mb"><span class="pill ${a.status}">${STATUS[a.status]}</span>${a.visits?.confirmed_at && a.status === 'booked' ? `<span class="pill done" title="Натиснув(ла) «Так, я буду» в нагадуванні">✅ підтвердив(ла) ${esc(relDay(dayOf(a.visits.confirmed_at)).toLowerCase())}, ${fmtT(a.visits.confirmed_at)}</span>` : ''}${a.visits?.source === 'online' ? '<span class="pill i">записався(лась) онлайн</span>' : ''}${a.status === 'booked' && promoOf(c, dayOf(a.starts_at)) ? `<span class="pill w" title="Знижка із запрошення в Telegram-боті — врахуйте під час оплати">🎁 −${c.promo_pct}% до ${esc(fmtDay(c.promo_until, { day: 'numeric', month: 'short' }))}</span>` : ''}${a.demo ? '<span class="pill g" title="Демо-запис — можна видалити в Налаштуваннях">демо</span>' : ''}</div>
      <dl class="kv"><dt>Коли</dt><dd>${esc(fmtDay(dayOf(a.starts_at), { weekday: 'long', day: 'numeric', month: 'long' }))}, ${fmtT(a.starts_at)}–${fmtT(a.ends_at)}</dd>
        <dt>Майстер</dt><dd>${esc(fullName(m || {}))}</dd><dt>Ціна</dt><dd>${money(a.price)}</dd><dt class="hide" data-tp>Чайові</dt><dd class="hide" data-tp id="a-tpv"></dd>
        ${who ? `<dt>Записав(ла)</dt><dd>${esc(who)}${a.created_at ? ` · ${esc(relDay(dayOf(a.created_at)))}, ${fmtT(a.created_at)}` : ''}</dd>` : ''}
        ${pay ? `<dt>Оплачено</dt><dd>${money(pay.amount)} · ${esc(pay.method)}${+pay.discount_pct ? ` · <span class="disc-tag" title="Знижка при оплаті">−${+pay.discount_pct}%${pay.discount_note ? ' — ' + esc(pay.discount_note) : ''}</span>` : ''}</dd>` : ''}
        ${a.cancel_reason ? `<dt>Причина</dt><dd>${esc(a.cancel_reason)}</dd>` : ''}${a.cancelled_by ? `<dt>Скасував(ла)</dt><dd>${a.cancelled_by === 'client' ? 'клієнт онлайн' : 'салон'}</dd>` : ''}
        ${a.visits?.comment ? `<dt>Коментар</dt><dd>${esc(a.visits.comment)}</dd>` : ''}</dl><div id="a-visit"></div><div id="a-ph"></div><div id="a-log"></div>
      ${mine && ['booked', 'done'].includes(a.status) ? `<div class="row wrap mt" style="gap:8px">
        ${a.status === 'booked' || isBoss() ? `<button class="btn sm" id="a-svc" title="Якщо фактично зробили іншу послугу — змінити її, ціну й тривалість">✎ Змінити послугу</button>` : ''}
        <button class="btn sm" id="a-add" title="Додати до цього візиту ще одну послугу">${IC.plus} Додати послугу</button>
        ${a.status === 'booked' || isBoss() ? '<button class="btn sm hide" id="a-tip" title="Скільки клієнтка залишила майстрині — повністю йде в її зарплату"></button>' : ''}</div>` : ''}
      <div class="sect"><h3>${esc(c.name || '')} <a class="btn sm ghost" href="javascript:void 0" id="a-cl" title="Відкрити картку клієнта з історією візитів">картка ${IC.fwd.replace('width="20" height="20"', 'width="14" height="14"')}</a></h3>
        <div class="sm">${esc(fmtPhone(c.phone))} · зручно: <b>${esc(CONTACTS[c.contact]?.[0] || 'дзвінок')}</b>${c.instagram ? ' · ' + igLink(c.instagram, true) : ''}</div>${c.note ? `<div class="hint">📝 ${esc(c.note)}</div>` : ''}${contactLinks(c)}${a.status === 'booked' && Date.parse(a.starts_at) > nowMs() ? `<div class="row wrap mt" style="gap:8px">${c.tg_chat_id ? `<span class="pill done" title="Клієнт(ка) отримує нагадування й підтверджує візит у Telegram автоматично">🔔 бот підключено</span>` : S.settings.tg_bot ? `<button class="btn sm pri" id="a-bot" title="Надіслати клієнтці підтвердження запису з посиланням на бота — далі нагадування приходитимуть самі">${IC.tg} Надіслати посилання на бота</button>` : ''}<button class="btn sm" id="a-rem" title="Готовий текст нагадування для Viber, Telegram або SMS">${IC.bell} Нагадати про візит</button></div>` : ''}</div>
      <label class="lb mt" for="a-note">Нотатка до запису</label><textarea class="inp" id="a-note" rows="2" placeholder="Видно лише персоналу" ${mine ? '' : 'disabled'}>${esc(a.note || '')}</textarea>`,
      foot: actions });
    const note = $('#a-note', s.el);
    note.onchange = async () => { const { error } = await sb.from('appointments').update({ note: note.value.trim() || null }).eq('id', a.id); if (error) toast(errMsg(error), 'bad'); else { a.note = note.value.trim(); toast('Нотатку збережено'); } };
    $('#a-cl', s.el).onclick = () => { s.close(); clientSheet(c.id); };
    const sb1 = $('#a-svc', s.el); if (sb1) sb1.onclick = () => changeSvcSheet(a, () => { s.close(); refresh(); });
    let tips = null, tipHow = {};   // чайові послуг цього візиту (update-38) і їхній спосіб (update-39)
    // усі послуги цього візиту (як в EasyWeek): список + нова послуга стає одразу після останньої
    // прибрати послугу з візиту: власниця/адмін — будь-яку (і оплачену), майстриня — свою або записану нею, поки не оплачена
    const canRm = (x) => isBoss() || (x.status === 'booked' && (x.staff_id === S.me.id || (!!x.created_by && x.created_by === S.me.user_id)));
    const vq = sb.from('appointments').select('id,starts_at,ends_at,service_id,staff_id,price,status,created_by').eq('visit_id', a.visit_id).neq('status', 'cancel').order('starts_at');
    vq.then(({ data: vis }) => { if (!vis || vis.length < 2 || !s.ov.isConnected) return;
      $('#a-visit', s.el).innerHTML = `<div class="sect" style="margin-top:12px"><h3 style="margin-bottom:6px">Послуги у візиті <span class="pill g">${vis.length}</span></h3>${vis.map((x) => `<div class="vis-ln ${x.id === a.id ? 'on' : ''}" ${x.id === a.id ? '' : `data-vis="${x.id}" title="Відкрити цю послугу"`}>
        <div class="grow"><div class="b ell">${esc(svcById(x.service_id)?.name || '')}</div><div class="xs mut">${fmtT(x.starts_at)}–${fmtT(x.ends_at)} · ${esc(byId(x.staff_id)?.first_name || '')}${x.status === 'done' ? ' · <span style="color:var(--ok)">оплачено</span>' : ''}</div></div><b class="nw">${money(x.price)}</b>
        ${canRm(x) ? `<button class="btn ghost ico sm vis-rm" data-vrm="${x.id}" title="Прибрати цю послугу з візиту">🗑</button>` : ''}</div>`).join('')}
        <div class="row sp sm b" style="padding:6px 2px 0"><span>Разом</span><span>${money(vis.reduce((t, x) => t + +x.price, 0))}</span></div><div class="row sp sm mut hide" id="a-vt" style="padding:2px 2px 0"></div></div>`;
      $$('[data-vis]', s.el).forEach((r) => (r.onclick = () => { const o = (S.dayAppts || []).find((x) => x.id === r.dataset.vis); if (o) { s.close(); openAppt(o); } }));
      $$('[data-vrm]', s.el).forEach((b) => (b.onclick = async (e) => { e.stopPropagation();
        const x = vis.find((y) => y.id === b.dataset.vrm), nm = svcById(x.service_id)?.name || 'послугу';
        const sub = (x.status === 'done' ? `Оплата ${money(x.price)} за неї теж прибереться з виторгу й заробітку. ` : '') + (tips?.[x.id] ? `Чайові ${money(tips[x.id])}, внесені до неї, в зарплату не потраплять. ` : '') + 'Решта послуг у візиті залишиться.';
        if (!(await confirmBox(`Прибрати «${nm}» з візиту?`, { ok: 'Прибрати', danger: true, sub }))) return;
        await busy(b, async () => {
          const { error } = await sb.rpc('appt_status', { p_appt: x.id, p_status: 'cancel', p_reason: 'Прибрано з візиту' });
          if (error) return toast(errMsg(error), 'bad', 5000);
          toast(`«${nm}» прибрано з візиту`); s.close(); refresh(); }); })); });
    // чайові: кнопка й рядки в картці
    if (mine && ['booked', 'done'].includes(a.status)) vq.then(({ data: vis }) => tipLoad([...new Set([a.id, ...(vis || []).map((x) => x.id)])])).then((r) => {
      if (!r?.ok || !s.ov.isConnected) return; tips = r.t; tipHow = r.m;
      const tb = $('#a-tip', s.el), draw = () => { const v = +tips[a.id] || 0, all = Object.values(tips).reduce((q, x) => q + x, 0), vt = $('#a-vt', s.el);
        $$('[data-tp]', s.el).forEach((x) => x.classList.toggle('hide', !v)); $('#a-tpv', s.el).textContent = money(v) + (tipHow[a.id] ? ' · ' + tipHow[a.id] : '');
        if (tb) { tb.classList.remove('hide'); tb.textContent = v ? `💵 Чайові: ${money(v)}` : '💵 Чайові'; }
        if (vt) { vt.classList.toggle('hide', !all); vt.innerHTML = `<span>Чайові</span><span>${money(all)}</span>`; } };
      if (tb) tb.onclick = () => tipSheet(a, +tips[a.id] || 0, tipHow[a.id], r.how, (v, m) => { tips[a.id] = v; tipHow[a.id] = m; draw(); });
      draw(); });
    // фото до / після: з дня візиту; майстриня — у своїх записах
    if (photoOn() && phMine(a.staff_id) && ['booked', 'done'].includes(a.status) && dayOf(a.starts_at) <= today()) phLoad(a.client_id, { staffId: a.staff_id, day: dayOf(a.starts_at) }).then((rows) => {
      if (!s.ov.isConnected) return;
      $('#a-ph', s.el).innerHTML = `<div class="sect" style="margin-top:12px"><h3>📷 Фотозвітність</h3><div class="ph-why xs hide" id="a-phs"></div><div id="a-phb"></div></div>`;
      const upd = () => { const m = phMiss(box.has()), p = $('#a-phs', s.el); p.classList.toggle('hide', !m || !a.photo_skip || a.status !== 'done'); p.textContent = `Без фото ${m}: ${a.photo_skip || ''}`; };
      const box = photoBox($('#a-phb', s.el), a, rows, () => upd()); upd(); }).catch(() => {});
    // історія змін: хто й коли створив, переніс, скасував, змінив послугу чи ціну
    sb.from('appt_log').select('at,who,what').eq('appointment_id', a.id).order('at').then(({ data: log, error }) => {
      if (error || !log || !log.length || !s.ov.isConnected) return;
      $('#a-log', s.el).innerHTML = `<details class="a-log"${log.length <= 3 ? ' open' : ''}><summary>Історія змін <span class="pill g">${log.length}</span></summary>${log.map((x) =>
        `<div class="lg-ln"><span class="xs mut nw">${esc(relDay(dayOf(x.at)))}, ${fmtT(x.at)}</span><span class="sm"><b>${esc(x.who || 'система')}</b> — ${esc(x.what)}</span></div>`).join('')}</details>`; });
    const ab = $('#a-add', s.el); if (ab) ab.onclick = async () => { const o = await addOpts(a, vq); s.close(); newAppt(o); };
    const rb = $('#a-rem', s.el); if (rb) rb.onclick = () => remindSheet(a.id, c);
    const bb = $('#a-bot', s.el); if (bb) bb.onclick = () => remindSheet(a.id, c, true);
    $$('[data-act]', s.el).forEach((b) => (b.onclick = async () => {
      const act = b.dataset.act;
      if (act === 'done') return paySheet(a, () => { s.close(); refresh(); });
      if (act === 'move') { let ex; try { ex = await busy(b, () => extrasOf(a)); } catch (e) { return toast(errMsg(e), 'bad', 5000); }
        if (!ex || !s.ov.isConnected) return; s.close(); return moveSheet(a, ex); }
      if (act === 'cancel') return cancelSheet(a, () => { s.close(); refresh(); });
      if (act === 'noshow' && !(await confirmBox('Клієнт не прийшов?', { ok: 'Так, не прийшов(ла)' }))) return;
      if (act === 'booked' && !(await confirmBox(a.status === 'done' ? 'Скасувати завершення й оплату?' : 'Відновити запис?', { ok: 'Так' }))) return;
      await busy(b, async () => {
        const { error } = await sb.rpc('appt_status', { p_appt: a.id, p_status: act });
        if (error) return toast(errMsg(error), 'bad', 5000);
        toast(act === 'noshow' ? 'Відмічено: не прийшов(ла)' : 'Запис відновлено'); s.close(); refresh();
      });
    }));
  }
  /* ================= чайові ================= */
  // працює після update-38 (таблиця tips, функція tip_set). Чайові належать майстрині повністю: у суму оплати й виторг не входять,
  // у зарплату потрапляють, коли візит закрито. Після закриття змінює лише власниця або адмін.
  const TIPV = [50, 100, 200, 300], TIPMAX = 100000;
  async function tipLoad(ids) {   // { ok, t: { id запису: сума }, m: { id запису: спосіб }, how: чи є в базі спосіб (update-39) }; old — база ще без чайових
    const [{ data, error }, h] = await Promise.all([sb.from('tips').select('*').in('appointment_id', ids), sb.from('tips').select('method').limit(1)]);
    if (error) return { ok: false, old: /PGRST20[05]|42P01/.test(error.code || '') };
    if (h.error && h.error.code !== '42703') return { ok: false, old: false };
    return { ok: true, how: !h.error, t: Object.fromEntries(data.map((x) => [x.appointment_id, +x.amount])), m: Object.fromEntries(data.map((x) => [x.appointment_id, x.method || ''])) };
  }
  const tipSave = (id, n, m, how) => sb.rpc('tip_set', how ? { p_appt: id, p_amount: n, p_method: n ? m : null } : { p_appt: id, p_amount: n });
  // способи — ті самі, що в оплаті; cur — спосіб, якого вже немає в налаштуваннях, але ним внесено
  const tipWays = (cur) => { const l = S.settings.pay_methods?.length ? S.settings.pay_methods : ['Готівка']; return cur && !l.includes(cur) ? [...l, cur] : l; };
  const wayChips = (cur, sid = '') => `<div class="chips">${tipWays(cur).map((x) => `<button type="button" class="chip${x === cur ? ' on y' : ''}" data-tw="${esc(x)}" data-ts="${sid}" title="Чайові залишили так: ${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
  const tipBad = (i) => i.validity.badInput || !(+i.value >= 0 && +i.value <= TIPMAX);
  const tipChips = (sid = '') => `<div class="chips">${TIPV.map((p) => `<button type="button" class="chip" data-tv="${p}" data-ts="${sid}" title="Чайові ${p} ₴">${p}</button>`).join('')}</div>`;
  function tipSheet(a, v, way, how, done) {   // way — спосіб; якщо ще не вказано, а візит оплачено — той самий, що в оплаті
    const m = byId(a.staff_id); let w = way || a.payments?.method || (tipWays().length === 1 ? tipWays()[0] : '');
    const s = sheet({ title: 'Чайові', body: `<div class="sm mut mb">${esc(a.clients?.name || '')} · ${esc(svcById(a.service_id)?.name || '')} · ${esc(m?.first_name || '')}</div>
      <label class="lb" for="t-v">Скільки залишили, ₴</label><input class="inp" id="t-v" type="number" inputmode="decimal" min="0" max="${TIPMAX}" step="1" value="${v || ''}" placeholder="0" style="font-size:22px;font-weight:800" autofocus>
      <div class="mt">${tipChips()}</div>
      ${how ? `<label class="lb">Як залишили</label><div id="t-w">${wayChips(w)}</div>` : ''}
      <div class="hint mt">Повністю йдуть у зарплату майстрині, відсоток не береться. У суму оплати й виторг салону не входять.${a.status === 'booked' ? ' У зарплаті зʼявляться, коли візит буде закрито.' : ''}</div>`,
      foot: `<button class="btn" data-x2 title="Закрити без змін">Скасувати</button>${v ? '<button class="btn red" id="t-rm" title="Прибрати внесені чайові">Прибрати</button>' : ''}<button class="btn pri" id="t-ok" title="Зберегти чайові">✓ Зберегти</button>` });
    const inp = $('#t-v', s.el); $('[data-x2]', s.el).onclick = s.close;
    $$('[data-tv]', s.el).forEach((b) => (b.onclick = () => { inp.value = b.dataset.tv; inp.classList.remove('err'); }));
    $$('[data-tw]', s.el).forEach((b) => (b.onclick = () => { w = b.dataset.tw; $$('[data-tw]', s.el).forEach((x) => { x.classList.toggle('on', x === b); x.classList.toggle('y', x === b); }); }));
    inp.oninput = () => inp.classList.remove('err'); inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#t-ok', s.el).click(); } };
    const save = (b, n) => busy(b, async () => { const { error } = await tipSave(a.id, n, w, how);
      if (error) return toast('Чайові не збережено: ' + errMsg(error), 'bad', 5000);
      s.close(); toast(n ? `Чайові ${money(n)} збережено` : 'Чайові прибрано'); done(n, n && how ? w : ''); });
    $('#t-ok', s.el).onclick = (e) => { if (tipBad(inp) || (!+inp.value && !v)) { inp.classList.add('err'); return toast('Вкажіть суму чайових', 'bad'); }
      if (how && +inp.value && !w) return toast('Оберіть, як залишили чайові', 'bad'); save(e.currentTarget, +inp.value); };
    const rm = $('#t-rm', s.el); if (rm) rm.onclick = (e) => save(e.currentTarget, 0);
  }
  // чайові у вікні оплати: одне поле на майстриню; зберігаються до закриття візиту (потім майстриня змінити вже не може)
  // спосіб чайових — як в оплаті, доки не вибрали інший; payWay() — вибраний спосіб оплати
  function tipPay(host, items, onChange, payWay) {
    let t = null, tm = {}, how = false; const pick = {}, way = (sid) => pick[sid] || payWay(); const sids = [...new Set(items.map((x) => x.staff_id))], of = (sid) => items.filter((x) => x.staff_id === sid);
    const inp = (sid) => $(`[data-ti="${sid}"]`, host), val = (sid) => +inp(sid)?.value || 0;
    const ready = tipLoad(items.map((x) => x.id)).then((r) => { if (!host.isConnected) return;
      if (!r.ok) { if (!r.old) host.innerHTML = '<div class="hint mt">💵 Чайові зараз не завантажились. Щоб їх внести, закрийте це вікно й відкрийте ще раз.</div>'; return; }
      t = r.t; tm = r.m; how = r.how; sids.forEach((sid) => { const x = of(sid).find((y) => t[y.id] && tm[y.id]); if (x) pick[sid] = tm[x.id]; });
      host.innerHTML = `<label class="lb">Чайові майстрині, ₴</label>${sids.map((sid) => { const v = of(sid).reduce((q, x) => q + (t[x.id] || 0), 0);
        return `<div class="disc tip-ln">${sids.length > 1 ? `<b class="sm">${esc(byId(sid)?.first_name || '')}</b>` : ''}<input class="inp" type="number" inputmode="decimal" min="0" max="${TIPMAX}" step="1" data-ti="${sid}" value="${v || ''}" placeholder="0" aria-label="Чайові: ${esc(byId(sid)?.first_name || '')}" title="Скільки залишили: ${esc(byId(sid)?.first_name || '')}">${tipChips(sid)}</div>${how ? `<div class="tip-w hide" data-tl="${sid}"></div>` : ''}`; }).join('')}
        <div class="hint">Йдуть майстрині повністю, понад суму оплати. Якщо не залишили — нічого не пишіть.</div>`;
      $$('[data-tv]', host).forEach((b) => (b.onclick = () => { const i = inp(b.dataset.ts); i.value = b.dataset.tv; i.oninput(); }));
      $$('[data-ti]', host).forEach((i) => (i.oninput = () => { i.classList.remove('err'); onChange(); })); onChange(); }).catch(() => {});
    // рядок «Як залишили» зʼявляється, коли внесено суму
    const sync = () => $$('[data-tl]', host).forEach((el) => { const sid = el.dataset.tl, w = way(sid); el.classList.toggle('hide', !val(sid));
      if (el.dataset.cur === w) return; el.dataset.cur = w; el.innerHTML = `<span class="xs mut">Як залишили:</span>${wayChips(w, sid)}`;
      $$('[data-tw]', el).forEach((b) => (b.onclick = () => { pick[sid] = b.dataset.tw; sync(); })); });
    return { val, sync, get: () => (t ? { v: Object.fromEntries(sids.map((x) => [x, inp(x)?.value || ''])), w: { ...pick } } : null),
      async put(o) { await ready; if (!o || !t) return; Object.assign(pick, o.w); sids.forEach((x) => { if (o.v[x] != null && inp(x)) inp(x).value = o.v[x]; }); onChange(); },
      check() { const b = $$('[data-ti]', host).find(tipBad); if (b) { b.classList.add('err'); toast('Перевірте суму чайових', 'bad'); } return !b; },
      async save(ids) { await ready; if (!t) return null;   // повертає помилку або null
        for (const sid of sids) { const sel = of(sid).filter((x) => ids.includes(x.id)); if (!sel.length) continue;
          const to = sel.find((x) => t[x.id]) || sel[0], v = val(sid);
          for (const x of of(sid)) { const n = x === to ? v : 0, w = way(sid); if ((t[x.id] || 0) === n && (!n || !how || tm[x.id] === w)) continue;
            const { error } = await tipSave(x.id, n, w, how); if (error) return error; t[x.id] = n; tm[x.id] = n ? w : ''; } }
        return null; } };
  }

  /* ================= фотозвітність: фото до / після ================= */
  // працює після update-36 (settings.photo_on). Фото — у закритому сховищі work: відкриваються лише за тимчасовим посиланням.
  // Один набір — на прихід клієнтки до майстрині (клієнтка + майстриня + день), навіть якщо послуг кілька.
  const photoOn = () => !!S.settings?.photo_on;
  const PH = { before: 'До', after: 'Після' }, PH_MAX = 5, PH_WHY = ['Клієнтка відмовилась', 'Забула зробити', 'Послуга без фото'];
  const phMine = (staffId) => isBoss() || staffId === S.me.id;
  // при закритті візиту фото просимо в усіх, крім власниць (Наталка, 22.12); додати їх самим можна в картці запису
  const phNeed = (staffId) => byId(staffId)?.role !== 'owner';
  const phKey = (x) => `${x.client_id}|${x.staff_id}|${dayOf(x.starts_at)}`;
  const phMiss = (b) => (!b.before && !b.after ? '«до» і «після»' : !b.before ? '«до»' : !b.after ? '«після»' : '');
  async function phLoad(clientId, { staffId = null, day = null } = {}) {
    let q = sb.from('appt_photos').select('*,appointments!inner(client_id,staff_id,starts_at)').eq('appointments.client_id', clientId);
    if (staffId) q = q.eq('appointments.staff_id', staffId);
    if (day) q = q.gte('appointments.starts_at', kDate(day, 0).toISOString()).lt('appointments.starts_at', kDate(addDays(day, 1), 0).toISOString());
    const { data, error } = await q.order('created_at'); if (error) throw error;
    const rows = data.map((x) => ({ ...x, a: Array.isArray(x.appointments) ? x.appointments[0] : x.appointments })).filter((x) => x.a && phMine(x.a.staff_id));
    return phSign(rows);
  }
  async function phSign(rows) {   // тимчасові посилання (1 год) на фото із закритого сховища
    if (!rows.length) return rows;
    const { data: u, error } = await sb.storage.from('work').createSignedUrls(rows.map((x) => x.path), 3600); if (error) throw error;
    const by = Object.fromEntries(u.map((x) => [x.path, x.signedUrl])); rows.forEach((x) => (x.url = by[x.path] || ''));
    return rows;
  }
  // дві колонки «До» / «Після» з кнопкою «Додати»; a — запис, до якого прикріпляються нові фото; ro — лише перегляд (фотозвітність на дашборді)
  function photoBox(host, a, rows = [], onChange = () => {}, ro = false) {
    const load = { before: 0, after: 0 }, of = (k) => rows.filter((x) => x.kind === k), all = () => [...of('before'), ...of('after')];
    const cap = (x) => `${PH[x.kind]} · ${fmtDay(dayOf(a.starts_at), { day: 'numeric', month: 'short', year: 'numeric' })} · ${byId(a.staff_id)?.first_name || ''}`;
    const remove = async (x) => {
      if (!(await confirmBox('Видалити це фото?', { ok: 'Видалити', danger: true, sub: 'Повернути його не можна. Видалення запишеться в журнал змін.' }))) return;
      const r = await sb.storage.from('work').remove([x.path]); if (r.error) return toast('Фото не видалено: ' + errMsg(r.error), 'bad', 5000);
      const { error } = await sb.from('appt_photos').delete().eq('id', x.id); if (error) return toast('Фото не видалено: ' + errMsg(error), 'bad', 5000);
      rows.splice(rows.indexOf(x), 1); draw(x.kind); onChange(); toast('Фото видалено');
    };
    const add = async (k, files) => {
      if (S.viewAs) return toast('Режим перегляду — фото не додаються', 'bad');
      const fs = [...files].slice(0, PH_MAX - of(k).length - load[k]); if (!fs.length) return;
      load[k] += fs.length; draw(k); onChange();
      for (const f of fs) {
        try {
          const blob = await resizeImg(f, 1600).catch(() => null); if (!blob) throw new Error('файл не схожий на фото');
          const path = `${a.id}/${k}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
          const up = await sb.storage.from('work').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
          const { data, error } = await sb.from('appt_photos').insert({ appointment_id: a.id, kind: k, path }).select('*').single(); if (error) throw error;
          rows.push({ ...data, a, url: URL.createObjectURL(blob) });
        } catch (e) { toast('Фото не збережено: ' + errMsg(e), 'bad', 6000); }
        load[k]--; draw(k); onChange();
      }
    };
    // поворот: показуємо одразу, зберігаємо через пів секунди після останнього натиску; колонка rot — після update-37
    const turn = (x, d) => {
      if (x.canRot === undefined) x.canRot = 'rot' in x;
      x.rot = d; draw(x.kind);
      if (!x.canRot) return toast('Повернуто лише для перегляду. Щоб поворот зберігався, потрібне оновлення бази 37', '', 5000);
      clearTimeout(x.rotT); x.rotT = setTimeout(async () => {
        const { data, error } = await sb.from('appt_photos').update({ rot: d }).eq('id', x.id).select('id');
        if (error || !data.length) toast('Поворот не збережено: ' + (error ? errMsg(error) : 'фото вже видалено'), 'bad', 5000); else toast('Поворот збережено'); }, 500);
    };
    const draw = (k) => {
      const c = $(`[data-phc="${k}"]`, host), l = of(k); if (!c) return;
      c.innerHTML = `<div class="ph2-t">${PH[k]}${l.length ? ' <span style="color:var(--ok)">✓</span>' : ''}</div><div class="ph2-g">
        ${l.map((x) => `<button type="button" class="ph2-i" data-ph="${x.id}" title="Відкрити на весь екран"><img src="${esc(x.url)}" alt="Фото ${PH[k].toLowerCase()}" loading="lazy"${x.rot ? ` style="transform:rotate(${+x.rot}deg)"` : ''}></button>`).join('')}${'<span class="ph2-i ph2-w"><i class="spin"></i></span>'.repeat(load[k])}
        ${ro ? (l.length ? '' : '<span class="xs mut">немає фото</span>') : l.length + load[k] < PH_MAX ? `<label class="ph2-i ph2-add" title="Зробити фото або вибрати з галереї"><input type="file" accept="image/*" multiple hidden><b>📷</b><span>Додати</span></label>` : ''}</div>`;
      $$('[data-ph]', c).forEach((b) => (b.onclick = () => { const L = all().filter((x) => x.url), i = L.findIndex((x) => x.id === b.dataset.ph);
        lightbox(L.map((x) => x.url), i, { captions: L.map(cap),
          save: isOwner() && !S.viewAs ? (n) => `nana-${dayOf(a.starts_at)}-${L[n].kind === 'before' ? 'do' : 'pislia'}-${L.filter((x, m) => m <= n && x.kind === L[n].kind).length}.jpg` : null, rotate: { deg: (n) => L[n].rot || 0, set: phMine(a.staff_id) && !S.viewAs ? (n, d) => turn(L[n], d) : null }, action: isOwner() && !S.viewAs ? { label: '🗑 Видалити фото', title: 'Видалити це фото (можуть лише власниці)', danger: true, fn: (n) => remove(L[n]) } : null }); }));
      const inp = $('input', c); if (inp) inp.onchange = () => add(k, inp.files);
      // колаж — лише власницям, коли є обидва фото; у вікні оплати не показуємо
      const g = $('[data-clg]', host), P = { before: of('before').filter((x) => x.url), after: of('after').filter((x) => x.url) }, can = isOwner() && !S.viewAs && P.before.length && P.after.length && !host.closest('[data-pg]');
      g.innerHTML = can ? '<button type="button" class="btn sm mt" title="Два фото поруч з логотипом студії — одним файлом для Instagram">🖼 Колаж «до і після»</button>' : ''; if (can) g.firstChild.onclick = () => collageSheet(P, dayOf(a.starts_at));
    };
    host.innerHTML = `<div class="ph2"><div data-phc="before"></div><div data-phc="after"></div></div><div data-clg></div>`; draw('before'); draw('after');
    return { has: () => ({ before: of('before').length, after: of('after').length }), busy: () => load.before + load.after > 0 };
  }
  // колаж «до і після» для Instagram: квадрат 1080×1080, два фото поруч і смужка з логотипом. P — { before: [], after: [] } (рядки appt_photos з url)
  function collageSheet(P, day) {
    const W = 1080, H = 900, GAP = 6, CW = (W - GAP) / 2, KS = ['before', 'after'], side = {}, urls = []; let logo = null, file = null, tm;
    const s = sheet({ title: 'Колаж «до і після»', body: `<canvas class="clg" width="${W}" height="${W}" role="img" aria-label="Колаж: фото до і після"></canvas><div class="hint mt">Посуньте фото, щоб робота була в кадрі. Кнопками − і + можна змінити розмір.</div>
        <div class="ph2 mt">${KS.map((k) => `<div data-cs="${k}"><div class="row" style="gap:8px"><b class="grow sm">${PH[k]}</b><button type="button" class="btn sm ico" data-z="-1" title="Зменшити фото «${PH[k].toLowerCase()}»">−</button><button type="button" class="btn sm ico" data-z="1" title="Збільшити фото «${PH[k].toLowerCase()}»">+</button></div>
          ${P[k].length > 1 ? `<div class="ph2-g clg-t">${P[k].map((x, i) => `<button type="button" class="ph2-i" data-ci="${i}" title="Взяти це фото"><img src="${esc(x.url)}" alt=""${x.rot ? ` style="transform:rotate(${+x.rot}deg)"` : ''}></button>`).join('')}</div>` : ''}</div>`).join('')}</div>`,
      foot: '<button class="btn pri" data-save disabled title="Зберегти колаж собі. На iPhone далі виберіть «Зберегти зображення»">⬇ Завантажити</button>', onClose: () => { clearTimeout(tm); urls.forEach((u) => URL.revokeObjectURL(u)); } });
    const cv = $('.clg', s.el), g = cv.getContext('2d'), btn = $('[data-save]', s.el), pic = (u) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = u; });
    const size = (o) => { const k = Math.max(CW / o.im.width, H / o.im.height) * o.z; return [o.im.width * k, o.im.height * k]; };
    const paint = () => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, W);
      KS.forEach((k, n) => { const o = side[k], x0 = n * (CW + GAP);
        g.save(); g.beginPath(); g.rect(x0, 0, CW, H); g.clip(); g.fillStyle = '#DEDED7'; g.fillRect(x0, 0, CW, H);
        if (o?.im) { const [w, h] = size(o); g.drawImage(o.im, x0 - (w - CW) * o.fx, -(h - H) * o.fy, w, h); }
        g.restore(); const t = PH[k].toUpperCase(); g.font = '800 30px Manrope, sans-serif'; g.textBaseline = 'middle'; const tw = g.measureText(t).width;
        g.strokeStyle = '#E4EA20'; g.lineWidth = 56; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0 + 56, 56); g.lineTo(x0 + 56 + Math.max(0, tw - 8), 56); g.stroke(); g.fillStyle = '#2B2B29'; g.fillText(t, x0 + 52, 58); });
      g.fillStyle = '#4E4E4C'; g.fillRect(0, H, W, W - H); if (logo) { const h = 148, w = (h * logo.width) / logo.height; g.drawImage(logo, (W - w) / 2, H + (W - H - h) / 2, w, h); }
      const ok = !!(side.before?.im && side.after?.im && logo); btn.disabled = !ok; file = null; clearTimeout(tm); if (ok) tm = setTimeout(() => make().catch(() => {}), 350); };
    // файл готуємо наперед: iPhone відкриває своє віконце лише відразу після натиску
    const make = () => (file ||= new Promise((ok, bad) => cv.toBlob((b) => (b ? ok(new File([b], `nana-${day}-do-pislia.jpg`, { type: 'image/jpeg' })) : bad(new Error('blob'))), 'image/jpeg', 0.93)));
    const take = async (k, i) => { const x = P[k][i], o = (side[k] = { im: null, fx: 0.5, fy: 0.5, z: 1 }); $$(`[data-cs="${k}"] [data-ci]`, s.el).forEach((b) => b.classList.toggle('on', +b.dataset.ci === i)); paint();
      try { const u = await rotImg(x.url, x.rot || 0); if (!s.ov.isConnected) return URL.revokeObjectURL(u); urls.push(u); o.im = await pic(u); if (side[k] === o && s.ov.isConnected) paint(); }
      catch (e) { if (side[k] === o && s.ov.isConnected) toast('Фото не завантажилось. Перевірте інтернет і відкрийте колаж ще раз', 'bad', 5000); } };
    const zoom = (o, z) => { o.z = Math.max(1, Math.min(4, z)); paint(); };
    $$('[data-cs]', s.el).forEach((c) => { const k = c.dataset.cs; $$('[data-z]', c).forEach((b) => (b.onclick = () => { const o = side[k]; if (o?.im) zoom(o, o.z * (b.dataset.z > 0 ? 1.15 : 1 / 1.15)); })); $$('[data-ci]', c).forEach((b) => (b.onclick = () => take(k, +b.dataset.ci))); });
    // пальцем або мишкою: один дотик — посунути, два — змінити розмір
    const pt = new Map(); let cur = null, gap = 0; const dist = () => { const [a, b] = [...pt.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    cv.onpointerdown = (e) => { const r = cv.getBoundingClientRect(); if (!pt.size) { const o = (e.clientY - r.top) / r.height * W < H ? side[(e.clientX - r.left) / r.width < 0.5 ? 'before' : 'after'] : null; if (!o?.im) return; cur = o; }
      if (pt.size > 1) return; cv.setPointerCapture(e.pointerId); pt.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pt.size === 2) gap = dist(); };
    cv.onpointermove = (e) => { const p = pt.get(e.pointerId); if (!p || !cur) return; const q = { x: e.clientX, y: e.clientY }, f = W / cv.getBoundingClientRect().width; pt.set(e.pointerId, q);
      if (pt.size === 2) { const d = dist(); if (gap > 0) zoom(cur, (cur.z * d) / gap); gap = d; return; }
      const [w, h] = size(cur), mv = (v, d, room) => (room < 1 ? 0.5 : Math.max(0, Math.min(1, v - (d * f) / room))); cur.fx = mv(cur.fx, q.x - p.x, w - CW); cur.fy = mv(cur.fy, q.y - p.y, h - H); paint(); };
    cv.onpointerup = cv.onpointercancel = (e) => { pt.delete(e.pointerId); if (!pt.size) cur = null; };
    btn.onclick = async () => { try { const f = await busy(btn, make); if (f) await saveFile(f); } catch (e) { toast('Колаж не збережено. Спробуйте ще раз', 'bad', 5000); } };
    take('before', 0); take('after', 0); pic('img/logo.png').then((i) => { logo = i; paint(); }, () => toast('Логотип не завантажився. Перевірте інтернет і відкрийте колаж ще раз', 'bad', 5000));
    document.fonts?.load('800 30px Manrope', 'ДО ПІСЛЯ').then(() => s.ov.isConnected && paint()).catch(() => {});
  }
  // фото у вікні оплати: окремо по кожній майстрині візиту; без «до» чи «після» — потрібна причина
  async function payPhotos(host, a, items) {
    if (!photoOn() || a.status !== 'booked' || dayOf(a.starts_at) > today()) return null;
    const G = {}; items.filter((x) => phMine(x.staff_id) && phNeed(x.staff_id)).forEach((x) => (G[x.staff_id] = G[x.staff_id] || { x: { ...x, client_id: a.client_id }, ids: [], why: '' }).ids.push(x.id));
    const gs = Object.values(G), many = new Set(items.map((x) => x.staff_id)).size > 1; if (!gs.length) return null; host.innerHTML = '<div class="spin"></div>';
    let rows; try { rows = await phLoad(a.client_id, { day: dayOf(a.starts_at) }); }
    catch (e) { host.innerHTML = `<div class="hint">📷 Фото зараз не завантажились — візит можна закрити без них, а фото додати пізніше в записі.</div>`; return null; }
    host.innerHTML = gs.map((g) => `<div class="sect" data-pg="${g.x.staff_id}"><h3>📷 Фото роботи${many ? ' — ' + esc(byId(g.x.staff_id)?.first_name || '') : ''}</h3><div data-pb></div><div data-pw class="hide"><div class="hint" data-pt></div>
      <div class="chips mt">${PH_WHY.map((w) => `<button type="button" class="chip" data-w="${esc(w)}" title="Закрити без фото: ${esc(w.toLowerCase())}">${esc(w)}</button>`).join('')}</div><input class="inp mt" data-wi maxlength="200" placeholder="або своя причина"></div></div>`).join('');
    gs.forEach((g) => { const el = $(`[data-pg="${g.x.staff_id}"]`, host), wi = $('[data-wi]', el);
      const mark = () => { $$('[data-w]', el).forEach((b) => b.classList.toggle('on', b.dataset.w === g.why)); wi.classList.remove('err'); };
      const upd = () => { const m = phMiss(g.box.has()); $('[data-pw]', el).classList.toggle('hide', !m); $('[data-pt]', el).textContent = m ? `Немає фото ${m}. Додайте або вкажіть, чому без нього:` : ''; };
      g.box = photoBox($('[data-pb]', el), g.x, rows.filter((r) => r.a.staff_id === g.x.staff_id), () => upd()); upd();
      $$('[data-w]', el).forEach((b) => (b.onclick = () => { g.why = g.why === b.dataset.w ? '' : b.dataset.w; wi.value = ''; mark(); }));
      wi.oninput = () => { g.why = wi.value.trim(); mark(); }; g.el = el; g.wi = wi; g.mark = mark; });
    return { get: () => Object.fromEntries(gs.map((g) => [g.x.staff_id, g.why])),
      put(o) { gs.forEach((g) => { const y = o?.[g.x.staff_id]; if (y) { g.why = y; g.wi.value = PH_WHY.includes(y) ? '' : y; g.mark(); } }); },
      check(ids) { for (const g of gs) { if (!g.ids.some((i) => ids.includes(i))) continue;
        if (g.box.busy()) { toast('Зачекайте — фото ще зберігається', 'bad'); return false; }
        const m = phMiss(g.box.has()); if (m && !g.why) { g.wi.classList.add('err'); g.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast(`Додайте фото ${m} або вкажіть причину`, 'bad', 4500); return false; } }
        return true; },
      async save(ids) { for (const g of gs) { const l = g.ids.filter((i) => ids.includes(i)); if (!l.length || !phMiss(g.box.has())) continue;
        const { error } = await sb.from('appointments').update({ photo_skip: g.why }).in('id', l); if (error) toast('Причину «без фото» не збережено: ' + errMsg(error), 'bad', 5000); } } };
  }
  // «Фотозвітність» у картці клієнта: по приходах, нові вгорі; є фото або причина, чому без фото
  async function phHistory(host, c, hist, onCount) {
    host.innerHTML = '<div class="spin"></div>';
    let rows; try { rows = await phLoad(c.id); } catch (e) { host.innerHTML = `<div class="empty">Фото не завантажились: ${esc(errMsg(e))}</div>`; return; }
    const G = {}, get = (x) => (G[phKey(x)] = G[phKey(x)] || { x, sv: [], rows: [], why: '' });
    rows.forEach((r) => { const g = get({ ...r.a, id: r.appointment_id }); g.rows.push(r); });
    hist.filter((h) => h.status !== 'cancel' && phMine(h.staff_id)).forEach((h) => { const x = { ...h, client_id: c.id }; if (!G[phKey(x)] && !(h.status === 'done' && h.photo_skip)) return;
      const g = get(x); g.sv.unshift(svcById(h.service_id)?.name || ''); if (h.photo_skip) g.why = h.photo_skip; });
    const l = Object.values(G).sort((p, q) => Date.parse(q.x.starts_at) - Date.parse(p.x.starts_at)); onCount(l.filter((g) => g.rows.length).length);
    host.innerHTML = l.map((g, i) => `<div class="ph-v" data-pv2="${i}"><div class="b sm">${esc(fmtDay(dayOf(g.x.starts_at), { day: 'numeric', month: 'long', year: 'numeric' }))} · ${esc(byId(g.x.staff_id)?.first_name || '')}</div>
      <div class="xs mut">${esc(g.sv.filter(Boolean).join(', '))}</div><div class="ph-why xs hide" data-ps></div><div data-pb></div></div>`).join('') || '<div class="mut">Ще немає фото. Їх додають у записі або коли завершують візит.</div>';
    l.forEach((g, i) => { const el = $(`[data-pv2="${i}"]`, host), upd = () => { const m = phMiss(box.has()), p = $('[data-ps]', el); p.classList.toggle('hide', !m || !g.why); p.textContent = `Без фото ${m}: ${g.why}`; onCount(l.filter((y) => y.box && (y.box.has().before || y.box.has().after)).length); };
      const box = (g.box = photoBox($('[data-pb]', el), g.x, g.rows, () => upd())); });
    l.forEach((g, i) => { const m = phMiss(g.box.has()), p = $(`[data-pv2="${i}"] [data-ps]`, host); p.classList.toggle('hide', !m || !g.why); p.textContent = `Без фото ${m}: ${g.why}`; });
  }

  // «Завершити й оплатити»: якщо у візиті кілька незавершених послуг — закриваємо всі разом (кожна — своя оплата)
  // знижка при оплаті: готові відсотки або свій, і обовʼязковий коментар «за що»
  const DISC = [5, 10, 15, 20], FREE = 100;   // FREE — «Безкоштовно» (знижка 100%), теж з обовʼязковим коментарем
  const isPreset = (p) => DISC.includes(p) || p === FREE;
  const discHtml = (p0 = 0, n0 = '') => `<label class="lb">Знижка</label>
      <div class="disc"><div class="chips">${[0, ...DISC, FREE].map((p) => `<button class="chip ${p === p0 || (!p && !p0) ? 'on' : ''}" data-dp="${p}" title="${p === FREE ? 'Безкоштовно — сума 0 ₴, обовʼязково напишіть чому' : p ? 'Знижка ' + p + '%' : 'Без знижки'}">${p === FREE ? '🎁 Безкоштовно' : p ? '−' + p + '%' : 'Без знижки'}</button>`).join('')}</div>
        <label class="disc-own" title="Свій відсоток знижки"><input class="inp" id="d-pct" type="number" inputmode="decimal" min="0" max="100" step="1" placeholder="свій" value="${p0 && !isPreset(p0) ? p0 : ''}"><span>%</span></label></div>
      <div id="d-nw" class="${p0 ? '' : 'hide'}"><input class="inp mt" id="d-note" maxlength="200" placeholder="${p0 === FREE ? 'Чому безкоштовно? (обовʼязково)' : 'За що знижка? (обовʼязково)'}" value="${esc(n0)}"></div>
      <div class="hint" id="d-h"></div>`;
  function discWire(s, onPct) {   // повертає { pct(), note(), set(p, note) }
    let pct = 0; const own = $('#d-pct', s.el), nw = $('#d-nw', s.el), note = $('#d-note', s.el);
    const mark = () => { $$('[data-dp]', s.el).forEach((b) => b.classList.toggle('on', +b.dataset.dp === pct || (!pct && b.dataset.dp === '0'))); nw.classList.toggle('hide', !pct);
      note.placeholder = pct === FREE ? 'Чому безкоштовно? (обовʼязково)' : 'За що знижка? (обовʼязково)'; };
    const set = (p, n) => { pct = Math.max(0, Math.min(100, Math.round((+p || 0) * 100) / 100)); own.value = pct && !isPreset(pct) ? pct : ''; if (n != null) { note.value = n; note.classList.remove('err'); } mark(); onPct(pct); if (pct && !note.value.trim()) note.focus(); };
    $$('[data-dp]', s.el).forEach((b) => (b.onclick = () => set(+b.dataset.dp)));
    own.oninput = () => { pct = Math.max(0, Math.min(100, +own.value || 0)); mark(); onPct(pct); };
    note.oninput = () => note.classList.remove('err');
    pct = +own.value || +($('[data-dp].on', s.el)?.dataset.dp || 0); mark();
    return { pct: () => pct, note: () => note.value.trim(), set, bad: () => { note.classList.add('err'); note.focus(); toast(pct === FREE ? 'Напишіть, чому безкоштовно' : 'Напишіть, за що знижка', 'bad'); } };
  }
  const saveDisc = async (ids, pct, note) => {   // після оплати; до оновлення бази 20 — тихо пропускаємо
    for (const id of ids) { const { error } = await sb.rpc('payment_discount', { p_appt: id, p_pct: pct, p_note: note || null });
      if (error && !/payment_discount|PGRST202|function/i.test(error.message)) { toast('Знижку не збережено: ' + errMsg(error), 'bad', 5000); return; } }
  };
  // знижка з бота (update-16): активна, якщо діє на день візиту
  const promoOf = (c, day) => (c?.promo_pct && c.promo_until && c.promo_until >= day ? +c.promo_pct : 0);
  const promoBar = (p, until) => `<div class="promo-bar">🎁 У клієнтки знижка <b>${p}%</b> із запрошення в боті (до ${esc(fmtDay(until, { day: 'numeric', month: 'short' }))}) <button class="btn sm" id="p-promo" title="Поставити знижку ${p}% з коментарем «знижка із запрошення в боті»">Застосувати −${p}%</button></div>`;
  const promoUsed = (cid) => sb.from('clients').update({ promo_pct: null, promo_until: null }).eq('id', cid);
  // що потрібно формі «Додати послугу до візиту»: клієнтка, майстер, час одразу після останньої послуги
  async function addOpts(a, vq) {
    const [{ data: vis }, inOk] = await Promise.all([vq || sb.from('appointments').select('id,starts_at,ends_at,staff_id,status').eq('visit_id', a.visit_id).neq('status', 'cancel').order('starts_at'), extraOk()]);
    const c = a.clients || {}, end = new Date((vis || []).reduce((t, x) => Math.max(t, Date.parse(x.ends_at)), Date.parse(a.ends_at))).toISOString();
    return { client: { id: c.id || a.client_id, name: c.name, phone: c.phone }, mid: a.staff_id, day: dayOf(end), min: kParts(end).min, visit: a.visit_id, vis: inOk && vis ? vis : [] };
  }
  // «Додати послугу» у вікні оплати: після збереження вікно відкривається знову вже з новою послугою, а внесене (суми, знижка, чайові) лишається.
  // k — внесене раніше; k.added — послугу вже додано, тож навіть без оплати картку й календар треба оновити
  const payAddBtn = (a) => (a.status === 'booked' && a.visit_id ? `<button type="button" class="btn sm mt" id="p-add" title="Зробили ще щось? Додайте послугу до цього візиту й оплатіть разом">${IC.plus} Додати послугу</button>` : '');
  function payAddWire(s, a, done, snap) {
    const b = $('#p-add', s.el); if (b) b.onclick = () => busy(b, async () => { const o = await addOpts(a);
      newAppt({ ...o, keep: true, after: () => paySheet(a, done, { ...snap(), added: true, prev: s }) }); });
  }
  const paySnap = (s, method, dsc, tp, ph) => ({ method: method(), pct: dsc.pct(), note: dsc.note(), tips: tp?.get(), why: ph?.get(),
    off: $$('[data-pv]', s.el).filter((x) => !x.checked).map((x) => x.dataset.pv), sums: Object.fromEntries($$('[data-pa]', s.el).map((x) => [x.dataset.pa, x.value])) });
  async function paySheet(a, done, k = null) {
    if (a.status === 'booked' && a.visit_id) {
      const { data: vis } = await sb.from('appointments').select('id,staff_id,service_id,starts_at,price,status').eq('visit_id', a.visit_id).eq('status', 'booked').order('starts_at');
      const mineOk = (x) => isBoss() || x.staff_id === S.me.id;
      const items = (vis || []).filter(mineOk);
      if (items.length > 1) { k?.prev?.swap(); return payVisitSheet(a, items, (vis || []).filter((x) => !mineOk(x)), done, k); }
    }
    k?.prev?.swap(); return paySingle(a, done, k);
  }
  function payVisitSheet(a, items, others, done, k = null) {
    const methods = S.settings.pay_methods || ['Готівка'];
    let method = k?.method || methods[0], over = false;   // over — вікно закрили ми самі (оплачено або відкриваємо знову)
    const pp = promoOf(a.clients, dayOf(a.starts_at)); let pUsed = false;
    const s = sheet({ title: 'Оплата візиту', body: `<div class="sm mut mb">${esc(a.clients?.name || '')} · ${items.length} ${plural(items.length, 'послуга', 'послуги', 'послуг')}</div>${pp ? promoBar(pp, a.clients.promo_until) : ''}
      <div id="pv-l">${items.map((x) => `<label class="pv-row"><input type="checkbox" data-pv="${x.id}" checked title="Завершити й оплатити цю послугу">
        <div class="grow"><div class="b ell">${esc(svcById(x.service_id)?.name || '')}</div><div class="xs mut">${fmtT(x.starts_at)} · ${esc(byId(x.staff_id)?.first_name || '')} · ціна ${money(x.price)}</div></div>
        <input class="inp" type="number" inputmode="decimal" min="0" step="1" data-pa="${x.id}" value="${+x.price}" title="Сума за цю послугу, ₴"></label>`).join('')}</div>${payAddBtn(a)}
      ${discHtml()}
      <div class="pv-tot"><span>Разом</span><b id="pv-sum"></b></div>
      <div class="hint">Суму кожної послуги можна змінити, якщо була знижка чи доплата.${others.length ? ` Послуги інших майстрів (${others.map((x) => esc(svcById(x.service_id)?.name || '')).join(', ')}) завершують вони.` : ''}</div>
      <label class="lb">Спосіб оплати</label><div class="chips" id="p-m">${methods.map((x) => `<button class="chip ${x === method ? 'on y' : ''}" data-m="${esc(x)}" title="Оплата: ${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div id="p-qr" class="mt"></div>
      <div id="p-tip"></div><div class="hint mt">Майстрам: <b id="pv-co"></b></div><div id="p-ph"></div>`,
      foot: `<button class="btn" data-x2 title="Закрити без змін">Скасувати</button><button class="btn pri" id="p-ok" title="Завершити й оплатити обрані послуги (Ctrl/⌘+Enter)">✓ Зберегти</button>`,
      onClose: () => { if (k?.added && !over) done(); } });
    s.swap = () => { over = true; s.close(); };
    let tp = null, pho = null;
    const sel = () => items.filter((x) => $(`[data-pv="${x.id}"]`, s.el).checked).map((x) => ({ x, v: $(`[data-pa="${x.id}"]`, s.el).value }));
    const upd = async () => {
      tp?.sync(); const l = sel(); const tot = l.reduce((t, r) => t + (+r.v || 0), 0);
      $('#pv-sum', s.el).textContent = money(tot) + (l.length < items.length ? ` · ${l.length} з ${items.length}` : '');
      const per = {}; l.forEach((r) => (per[r.x.staff_id] = (per[r.x.staff_id] || 0) + Math.round((+r.v || 0) * payPct(r.x.staff_id)) / 100));
      $('#pv-co', s.el).textContent = Object.entries(per).map(([id, m]) => `${byId(id)?.first_name || ''} ${money(m)}${tp?.val(id) ? ` + чайові ${money(tp.val(id))}` : ''}`).join(' · ') || '—';
      $('#p-ok', s.el).textContent = l.length ? `✓ Зберегти · ${money(tot)}` : '✓ Зберегти';
      const box = $('#p-qr', s.el);
      if (/qr|apple|google|картк/i.test(method) && S.settings.pay_link) box.innerHTML = `<div class="qr-box">${await qrSvg(S.settings.pay_link)}</div><div class="hint" style="text-align:center">Клієнт сканує камерою телефону</div>`; else box.innerHTML = '';
    };
    $$('[data-pv],[data-pa]', s.el).forEach((x) => (x.oninput = x.onchange = upd)); upd();
    tp = tipPay($('#p-tip', s.el), items, upd, () => method);
    const phw = payPhotos($('#p-ph', s.el), a, items).then((x) => { x?.put(k?.why); return (pho = x); }).catch(() => null);
    $$('[data-m]', s.el).forEach((b) => (b.onclick = () => { method = b.dataset.m; $$('[data-m]', s.el).forEach((x) => { x.classList.toggle('on', x === b); x.classList.toggle('y', x === b); }); upd(); }));
    $('[data-x2]', s.el).onclick = s.close;
    const dsc = discWire(s, (p) => { items.forEach((x) => { $(`[data-pa="${x.id}"]`, s.el).value = Math.round((+x.price || 0) * (100 - p) / 100); }); pUsed = !!pp && p === pp;
      const full = sel().reduce((t, r) => t + (+r.x.price || 0), 0), now = sel().reduce((t, r) => t + (+r.v || 0), 0);
      $('#d-h', s.el).textContent = p === FREE ? `🎁 Безкоштовно: до оплати 0 ₴ (ціна ${money(full)}). Напишіть вище, чому.` : p ? `Ціна ${money(full)} − ${p}% = ${money(now)} (знижка ${money(full - now)}) — на всі позначені послуги` : ''; upd(); });
    if (k) {   // повертаємо внесене до «Додати послугу»
      if (k.pct) dsc.set(k.pct, k.note);
      items.forEach((x) => { if (k.sums?.[x.id] != null) $(`[data-pa="${x.id}"]`, s.el).value = k.sums[x.id]; if (k.off?.includes(x.id)) $(`[data-pv="${x.id}"]`, s.el).checked = false; });
      upd(); tp.put(k.tips);
    }
    payAddWire(s, a, done, () => paySnap(s, () => method, dsc, tp, pho));
    const pb = $('#p-promo', s.el); if (pb) pb.onclick = () => dsc.set(pp, 'Знижка із запрошення в Telegram-боті');
    s.el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('#p-ok', s.el).click(); });
    $('#p-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const l = sel(); if (!l.length) return toast('Позначте хоча б одну послугу', 'bad');
      if (dsc.pct() && !dsc.note()) return dsc.bad();
      const bad = l.filter((r) => r.v === '' || !(+r.v >= 0)); if (bad.length) { bad.forEach((r) => $(`[data-pa="${r.x.id}"]`, s.el).classList.add('err')); return toast('Перевірте суми', 'bad'); }
      if (!tp.check()) return;
      const ph = await phw; if (ph && !ph.check(l.map((r) => r.x.id))) return;
      const te = await tp.save(l.map((r) => r.x.id)); if (te) return toast('Чайові не збережено: ' + errMsg(te), 'bad', 5000);
      let ok = 0, sum = 0;
      for (const r of l) { const { error } = await sb.rpc('appt_status', { p_appt: r.x.id, p_status: 'done', p_amount: +r.v, p_method: method });
        if (error) { toast(`${svcById(r.x.service_id)?.name}: ${errMsg(error)}`, 'bad', 6000); break; } ok++; sum += +r.v; }
      if (!ok) return;
      if (ph) await ph.save(l.slice(0, ok).map((r) => r.x.id));
      if (dsc.pct()) await saveDisc(l.slice(0, ok).map((r) => r.x.id), dsc.pct(), dsc.note());
      if (pUsed && a.client_id) await promoUsed(a.client_id);
      over = true; s.close(); toast(`Оплату збережено · ${ok} ${plural(ok, 'послуга', 'послуги', 'послуг')} · ${money(sum)}`); done();
    });
  }
  function paySingle(a, done, k = null) {
    const methods = S.settings.pay_methods || ['Готівка'];
    let method = k?.method || a.payments?.method || methods[0], over = false;
    const pp = a.status === 'booked' ? promoOf(a.clients, dayOf(a.starts_at)) : 0; let pUsed = false;
    const s = sheet({ title: 'Оплата', body: `<div class="sm mut mb">${esc(svcById(a.service_id)?.name)} · ${esc(a.clients?.name || '')}</div>${pp ? promoBar(pp, a.clients.promo_until) : ''}${payAddBtn(a)}
      ${discHtml(+(a.payments?.discount_pct || 0), a.payments?.discount_note || '')}
      <label class="lb" for="p-am">Сума, ₴</label><input class="inp" id="p-am" type="number" inputmode="decimal" min="0" step="1" value="${+(a.payments?.amount ?? a.price)}" style="font-size:22px;font-weight:800">
      <div class="hint">Ціна послуги: ${money(a.price)}. Суму можна змінити й вручну (доплата, округлення).</div>
      <label class="lb">Спосіб оплати</label><div class="chips" id="p-m">${methods.map((x) => `<button class="chip ${x === method ? 'on y' : ''}" data-m="${esc(x)}" title="Оплата: ${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div id="p-qr" class="mt"></div>
      <div id="p-tip"></div><div class="hint mt" ${seesMoney() || a.staff_id === S.me.id ? '' : 'hidden'}>Майстру: ${payPct(a.staff_id)}% = <b id="p-co"></b></div><div id="p-ph"></div>`,
      foot: `<button class="btn" data-x2 title="Закрити без змін">Скасувати</button><button class="btn pri" id="p-ok" title="Зберегти оплату й завершити запис (Ctrl/⌘+Enter)">✓ Зберегти</button>`,
      onClose: () => { if (k?.added && !over) done(); } });
    s.swap = () => { over = true; s.close(); };
    const am = $('#p-am', s.el); let tp = null, pho = null;
    const dsc = discWire(s, (p) => { am.value = Math.round((+a.price || 0) * (100 - p) / 100); pUsed = !!pp && p === pp;
      $('#d-h', s.el).textContent = p === FREE ? `🎁 Безкоштовно: до оплати 0 ₴ (ціна ${money(a.price)}). Напишіть вище, чому.` : p ? `Ціна ${money(a.price)} − ${p}% = ${money(+am.value)} (знижка ${money((+a.price || 0) - +am.value)})` : ''; upd(); });
    const upd = async () => {
      tp?.sync(); $('#p-co', s.el).textContent = money(Math.round((+am.value || 0) * payPct(a.staff_id)) / 100) + (tp?.val(a.staff_id) ? ` + чайові ${money(tp.val(a.staff_id))}` : '');
      const box = $('#p-qr', s.el);
      if (/qr|apple|google|картк/i.test(method) && S.settings.pay_link) { box.innerHTML = `<div class="qr-box">${await qrSvg(S.settings.pay_link)}</div><div class="hint" style="text-align:center">Клієнт сканує камерою телефону</div>`; }
      else box.innerHTML = '';
    };
    am.oninput = upd; upd(); tp = tipPay($('#p-tip', s.el), [a], upd, () => method);
    const phw = payPhotos($('#p-ph', s.el), a, [a]).then((x) => { x?.put(k?.why); return (pho = x); }).catch(() => null);
    if (k) { if (k.pct) dsc.set(k.pct, k.note); if (k.sums?.[a.id] != null) am.value = k.sums[a.id]; upd(); tp.put(k.tips); }
    payAddWire(s, a, done, () => ({ ...paySnap(s, () => method, dsc, tp, pho), sums: { [a.id]: am.value } }));
    $$('[data-m]', s.el).forEach((b) => (b.onclick = () => { method = b.dataset.m; $$('[data-m]', s.el).forEach((x) => { x.classList.toggle('on', x === b); x.classList.toggle('y', x === b); }); upd(); }));
    $('[data-x2]', s.el).onclick = s.close;
    s.el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('#p-ok', s.el).click(); });
    const pb = $('#p-promo', s.el); if (pb) pb.onclick = () => dsc.set(pp, 'Знижка із запрошення в Telegram-боті');
    $('#p-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const v = +am.value; if (!(v >= 0) || am.value === '') { am.classList.add('err'); return; }
      if (dsc.pct() && !dsc.note()) return dsc.bad();
      if (!tp.check()) return;
      const ph = await phw; if (ph && !ph.check([a.id])) return;
      const te = await tp.save([a.id]); if (te) return toast('Чайові не збережено: ' + errMsg(te), 'bad', 5000);
      const { error } = await sb.rpc('appt_status', { p_appt: a.id, p_status: 'done', p_amount: v, p_method: method });
      if (error) return toast(errMsg(error), 'bad', 5000);
      if (ph) await ph.save([a.id]);
      if (dsc.pct() || +(a.payments?.discount_pct || 0)) await saveDisc([a.id], dsc.pct(), dsc.note());
      if (pUsed && a.client_id) await promoUsed(a.client_id);
      over = true; s.close(); toast('Оплату збережено · ' + money(v)); done();
    });
  }
  function cancelSheet(a, done) {
    const s = sheet({ title: 'Скасувати запис?', body: `<div class="sm mut mb">${esc(svcById(a.service_id)?.name)} · ${esc(a.clients?.name || '')} · ${esc(relDay(dayOf(a.starts_at)))}, ${fmtT(a.starts_at)}</div>
      <label class="lb" for="cn-r">Причина <span class="mut" style="font-weight:600">(необовʼязково)</span></label><input class="inp" id="cn-r" placeholder="Наприклад: клієнт захворів" autofocus>
      <div class="chips mt">${['Клієнт попросив', 'Захворів(ла)', 'Майстер не може', 'Не підтвердив(ла)'].map((r) => `<button class="chip" data-r="${r}" title="Вставити причину">${r}</button>`).join('')}</div>`,
      foot: `<button class="btn" data-x2 title="Не скасовувати">Ні</button><button class="btn red" id="cn-ok" title="Скасувати запис">Скасувати запис</button>` });
    $$('[data-r]', s.el).forEach((b) => (b.onclick = () => ($('#cn-r', s.el).value = b.dataset.r)));
    $('[data-x2]', s.el).onclick = s.close;
    $('#cn-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const { error } = await sb.rpc('appt_status', { p_appt: a.id, p_status: 'cancel', p_reason: $('#cn-r', s.el).value });
      if (error) return toast(errMsg(error), 'bad', 5000);
      s.close(); toast('Запис скасовано'); done();
    });
  }

  /* ---------- вибір часу (спільне для нового запису й перенесення) ---------- */
  // у списку — рівні чверті (Наталка, 28.12); точний час — у полі «Або свій час». Крім чвертей показуємо вже обраний час і віконце, куди послуга входить лише з «нерівного» часу
  const quarters = (fs, min) => fs.filter((m, i) => { if (m % 15 === 0 || m === min) return true; if (fs[i - 1] === m - STEP) return false;
    for (let k = i; fs[k] === m + (k - i) * STEP; k++) if (fs[k] % 15 === 0) return false; return true; });
  function timePicker(box, { mid, dur, day, min, ignoreId, onPick }) {
    box.innerHTML = '<div class="spin" style="margin:14px auto;width:24px;height:24px"></div>';
    return dayData(day).then((dd) => {
      const fs = mid ? quarters(freeSlots(mid, dur, day, dd, ignoreId), min) : [];
      const hh = mid ? hoursFor(mid, day, dd.over) : null;
      box.innerHTML = `${mid ? `<div class="hint" style="margin:0 0 8px">${hh ? `Майстер працює ${toHM(hh[0])}–${toHM(hh[1])}` : '⚠️ У майстра в цей день вихідний'} · вільних віконець: ${fs.length}</div>` : ''}
        ${fs.length ? `<div class="slots">${fs.map((m) => `<button type="button" class="slot ${m === min ? 'on' : ''}" data-t="${m}" title="Обрати ${toHM(m)}–${toHM(m + dur)}">${toHM(m)}</button>`).join('')}</div>` : ''}
        <div class="row mt"><label class="sm b nw" for="tp-t">Або свій час:</label><input class="inp" type="time" id="tp-t" step="300" value="${min != null ? toHM(min) : ''}" style="max-width:140px"></div>`;
      $$('[data-t]', box).forEach((b) => (b.onclick = () => { $$('[data-t]', box).forEach((x) => x.classList.toggle('on', x === b)); $('#tp-t', box).value = toHM(+b.dataset.t); onPick(+b.dataset.t); }));
      $('#tp-t', box).onchange = (e) => { $$('[data-t]', box).forEach((x) => x.classList.toggle('on', x.dataset.t == toMin(e.target.value))); onPick(e.target.value ? toMin(e.target.value) : null); };
      if (min != null) onPick(min);
    });
  }
  /* ---------- змінити послугу в записі (фактично зробили іншу) ---------- */
  async function svcEditOk() {   // працює, коли в базі є функція appt_service
    if (S.svcEditOk == null) { const { error } = await sb.rpc('appt_service', { p_appt: null, p_service: null });
      S.svcEditOk = !(error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''))); }
    return S.svcEditOk;
  }
  // «Час візиту не змінювати» (update-50): коли візит уже почався, послугу міняють або додають у межах його часу — далі може бути інша клієнтка.
  // Увімкнено одразу, якщо час візиту вже минув; поки він триває — за бажанням (довша послуга може справді зайняти більше часу)
  async function extraOk() {   // додавання всередину працює, коли в базі є функція visit_extra
    if (S.extraOk == null) { const { error } = await sb.rpc('visit_extra', { p_visit: null, p_staff: null, p_service: null });
      S.extraOk = !(error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''))); }
    return S.extraOk;
  }
  const keepSpan = (l) => { if (!l.length) return null;   // { t: «14:00–16:00», on: чи ввімкнено одразу }; null — візит ще не почався
    const b = Math.min(...l.map((x) => Date.parse(x.starts_at))), e = Math.max(...l.map((x) => Date.parse(x.ends_at)));
    return b > nowMs() ? null : { t: `${fmtT(new Date(b).toISOString())}–${fmtT(new Date(e).toISOString())}`, on: e <= nowMs() }; };
  const keepSw = (id, on) => `<label class="sw" title="Візит у календарі лишиться «від–до», як був — зручно, коли далі вже записана інша клієнтка"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i><span class="b">Час візиту не змінювати</span></label>`;
  function keepAsk(msg, span) {   // час зайнятий: лишити час візиту / усе одно подовжити / нічого
    return new Promise((res) => { let v = null;
      const s = sheet({ title: esc(msg), body: `<p class="mut" style="margin:0">Подовжити візит не вийде без накладання або виходу за графік. Можна лишити його час <b>${span}</b> — послуга й ціна запишуться, а календар не зміниться.</p>`,
        foot: '<button class="btn" data-c title="Нічого не змінювати">Скасувати</button><button class="btn" data-f title="Записати з новим часом — вийде, лише якщо в майстра немає іншого запису">Подовжити</button><button class="btn pri" data-k title="Візит лишиться в тому самому часі">Час не змінювати</button>', onClose: () => res(v) });
      for (const [k, x] of [['c', null], ['f', 'force'], ['k', 'keep']]) $(`[data-${k}]`, s.el).onclick = () => { v = x; s.close(); }; });
  }
  async function changeSvcSheet(a, done) {
    if (!(await svcEditOk())) return toast('Зміна послуги ще не увімкнена в базі — потрібне оновлення бази', 'bad', 5000);
    const own = msOf(a.staff_id);   // лише послуги, закріплені за цим майстром
    if (!own.length) return toast(`У ${byId(a.staff_id)?.first_name || 'майстра'} немає закріплених послуг — додайте їх у «Послуги»`, 'bad', 5000);
    const st = { sid: a.service_id }, kp = keepSpan([a]), dur0 = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4);
    const s = sheet({ title: 'Змінити послугу', body: `<div class="sm mut mb">${esc(a.clients?.name || '')} · ${esc(relDay(dayOf(a.starts_at)))}, ${fmtT(a.starts_at)} · ${esc(byId(a.staff_id)?.first_name || '')}</div>
      <label class="lb" for="cs-s">Послуга <span class="mut" style="font-weight:600">· лише послуги ${esc(byId(a.staff_id)?.first_name || 'майстра')}</span></label><select class="inp" id="cs-s">${own.map((x) => `<option value="${x.service_id}">${esc(x.svc.name)} — ${durTxt(x.dur)} · ${money(x.price)}</option>`).join('')}</select>
      <div class="two"><div id="cs-ub"><label class="lb" for="cs-u">Тривалість, хв</label><input class="inp" id="cs-u" type="number" min="5" step="5"></div><div><label class="lb" for="cs-p">Ціна, ₴</label><input class="inp" id="cs-p" type="number" min="0" step="10"></div></div>
      ${kp ? `<div class="mt">${keepSw('cs-k', kp.on)}</div>` : ''}<div class="hint"><span id="cs-h"></span>${a.status === 'done' ? ' Візит уже оплачено — суму оплати змініть окремо кнопкою «Змінити оплату».' : ''}</div>`,
      foot: `<button class="btn" data-x2 title="Закрити без змін">Скасувати</button><button class="btn pri" id="cs-ok" title="Зберегти іншу послугу">Зберегти</button>` });
    const sel = $('#cs-s', s.el), u = $('#cs-u', s.el), pr = $('#cs-p', s.el); niceSelect(sel);
    const fill = (keep) => { const o = S.ms.find((x) => x.staff_id === a.staff_id && x.service_id === sel.value && x.is_active), sv = svcById(sel.value);
      if (keep) { u.value = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4); pr.value = +a.price; }
      else { u.value = o?.dur || sv?.dur || ''; pr.value = +(o?.price ?? sv?.price ?? 0); } };
    if ([...sel.options].some((o) => o.value === a.service_id)) { sel.value = a.service_id; fill(true); } else fill(false);
    sel.onchange = () => fill(false);
    const kb = $('#cs-k', s.el), draw = () => { const k = !!kb?.checked; $('#cs-ub', s.el).classList.toggle('hide', k);
      $('#cs-h', s.el).innerHTML = k ? `Час лишається <b>${kp.t}</b>, зміняться лише послуга й ціна.` : `Початок лишається ${fmtT(a.starts_at)}, кінець зміниться за новою тривалістю.`; };
    if (kb) kb.onchange = draw; draw();
    $('[data-x2]', s.el).onclick = s.close;
    $('#cs-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const keep = !!kb?.checked, dur = keep ? dur0 : +u.value, price = +pr.value;
      if (!sel.value) return toast('Оберіть послугу', 'bad'); if (!(dur >= 5 || keep) || !(price >= 0)) return toast('Перевірте тривалість і ціну', 'bad');
      const call = (d, force) => sb.rpc('appt_service', { p_appt: a.id, p_service: sel.value, p_dur: Math.max(5, d), p_price: price, p_force: force });
      const r = keep ? await call(dur0, true) : await withForce((force) => call(dur, force), kp && { t: kp.t, run: () => call(dur0, true) });   // той самий час — перевіряти нічого
      if (r.cancelled) return; if (r.error) return toast(errMsg(r.error), 'bad', 5000);
      s.close(); toast(keep || r.kept ? 'Послугу змінено, час візиту той самий' : 'Послугу змінено'); done();
    });
  }
  const askForce = (t) => confirmBox(t, { ok: 'Все одно записати', sub: 'Час поза графіком майстра або занадто близько до іншого запису.' });
  async function withForce(fn, keep) {   // якщо час поза графіком/зайнятий — запитати «все одно?»; keep: { t, run } — або лишити час візиту
    let { data, error } = await fn(false);
    if (error && /^CHECK:/.test(error.message) && keep) {
      const c = await keepAsk(error.message.slice(6), keep.t);
      if (!c) return { cancelled: true };
      ({ data, error } = await (c === 'keep' ? keep.run() : fn(true)));
      return { data, error, kept: c === 'keep' };
    }
    if (error && /^CHECK:/.test(error.message)) {
      if (!(await askForce(error.message.slice(6)))) return { cancelled: true };
      ({ data, error } = await fn(true));
    }
    return { data, error };
  }
  const durA = (a) => Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4), movErr = (r) => (r.part ? 'Перенеслось не все, перевірте візит. ' : '') + errMsg(r.error);
  // «додатково», що йде одразу після основної в тієї ж майстрині: переноситься разом з нею (те саме правило, що й client_move у «Моєму записі»)
  async function extrasOf(a) {
    const sv = svcById(a.service_id); if (!sv || sv.is_addon) return [];
    const { data, error } = await sb.from('appointments').select('*').eq('visit_id', a.visit_id).eq('staff_id', a.staff_id).eq('status', 'booked').order('starts_at'); if (error) throw error;
    const out = []; let e = Date.parse(a.ends_at);
    for (const x of data.filter((y) => y.id !== a.id && svcById(y.service_id)?.is_addon && svcById(y.service_id).category === sv.category && Date.parse(y.starts_at) >= e)) {
      if (Date.parse(x.starts_at) !== e || !(isBoss() || x.staff_id === S.me.id || madeByMe(x))) break; out.push(x); e = Date.parse(x.ends_at); }
    return out;
  }
  // перенести послуги візиту разом: l — [{ a, s: новий початок (мс), dur }] по порядку. Весь проміжок перевіряємо наперед, щоб не перенести лише половину
  async function moveAll(l, mid, day) {
    let dd; try { dd = await dayData(day); } catch (error) { return { error }; }
    const ids = l.map((x) => x.a.id), z = l[l.length - 1], end = (x) => x.s + x.dur * 6e4, base = kDate(day, 720).getTime() - 720 * 6e4, m0 = (l[0].s - base) / 6e4, m1 = (end(z) - base) / 6e4, hh = hoursFor(mid, day, dd.over);
    const hit = (ys, gap = 0) => l.some((x) => ys.some((y) => Date.parse(y.starts_at) < end(x) + gap && Date.parse(y.ends_at) > x.s - gap));
    const on = dd.appts.filter((y) => y.staff_id === mid && ['booked', 'done'].includes(y.status) && !ids.includes(y.id));
    if (hit(on)) return { error: { message: 'У майстра вже є запис на цей час' } };
    const warn = !hh ? 'Майстер у цей день не працює' : m0 < hh[0] || m1 > hh[1] ? `Майстер цього дня працює з ${toHM(hh[0])} до ${toHM(hh[1])}` : hit(on.filter((y) => y.visit_id !== l[0].a.visit_id), S.settings.buffer_min * 6e4) ? 'Цей час уже зайнятий' : hit(dd.blocks.filter((b) => b.staff_id === mid)) ? 'Майстер закрив цей час' : '';
    let force = false, n = 0; if (warn) { if (!(await askForce(warn))) return { cancelled: true }; force = true; }
    for (const x of z.s > Date.parse(z.a.starts_at) ? [...l].reverse() : l) {   // по черзі, щоб послуги візиту не «наїхали» одна на одну
      if (mid === x.a.staff_id && x.s === Date.parse(x.a.starts_at) && x.dur === durA(x.a)) continue;
      const run = (f) => sb.rpc('staff_move', { p_appt: x.a.id, p_staff: mid, p_start: new Date(x.s).toISOString(), p_dur: x.dur, p_force: f });
      const r = force ? await run(true) : await withForce((f) => { force = force || f; return run(f); });
      if (r.cancelled || r.error) return n ? { error: r.error || { message: 'Решту послуг не перенесено' }, part: true } : r;
      n++;
    }
    return {};
  }
  function moveSheet(a, ex = []) {   // ex — додаткові послуги, що переносяться разом
    const st = { mid: a.staff_id, day: dayOf(a.starts_at), min: kParts(a.starts_at).min, dur: durA(a), ex }, nm = (x) => svcById(x.service_id)?.name || '';
    const s = sheet({ title: 'Перенести запис', body: `<div class="sm mut mb">${esc(nm(a))} · ${esc(a.clients?.name || '')} · зараз ${esc(relDay(st.day))}, ${fmtT(a.starts_at)}</div>
      ${ex.length ? `<label class="sw mb" title="Вимкніть, якщо ${ex.length > 1 ? 'додаткові послуги мають' : 'додаткова послуга має'} лишитись на своєму часі"><input type="checkbox" id="mv-x" checked><i></i><span class="b">Перенести разом: ${esc(ex.map(nm).join(', '))} <span class="mut nw" style="font-weight:600">+${ex.reduce((t, x) => t + durA(x), 0)} хв</span></span></label>` : ''}
      ${isBoss() || madeByMe(a) ? `<label class="lb" for="mv-m">Майстер <span class="mut" style="font-weight:600">· хто виконує цю послугу</span></label><select class="inp" id="mv-m">${masters().filter((m) => m.id === st.mid || msOf(m.id).some((x) => x.service_id === a.service_id)).map((m) => `<option value="${m.id}" ${m.id === st.mid ? 'selected' : ''}>${esc(fullName(m))}</option>`).join('')}</select>` : ''}
      <div class="two"><div><label class="lb" for="mv-d">Дата</label><input class="inp" type="date" id="mv-d" value="${st.day}"></div>
      <div><label class="lb" for="mv-u">Тривалість, хв</label><input class="inp" type="number" id="mv-u" min="5" step="5" value="${st.dur}"${ex.length ? ' title="Лише основна послуга, без додаткових"' : ''}></div></div>
      <label class="lb">Час</label><div id="mv-t"></div>`,
      foot: `<button class="btn" data-x2 title="Не переносити">Скасувати</button><button class="btn pri" id="mv-ok" title="Зберегти новий час">Перенести</button>` });
    const tp = () => timePicker($('#mv-t', s.el), { mid: st.mid, dur: st.ex.reduce((t, x) => t + durA(x), st.dur), day: st.day, min: st.min, ignoreId: [a, ...st.ex].map((x) => x.id), onPick: (m) => (st.min = m) });
    tp();
    const xb = $('#mv-x', s.el); if (xb) xb.onchange = () => { st.ex = xb.checked ? ex : []; tp(); };
    const mm = $('#mv-m', s.el); if (mm) { niceSelect(mm); mm.onchange = () => { st.mid = mm.value; tp(); }; }
    $('#mv-d', s.el).onchange = (e) => { if (e.target.value) { st.day = e.target.value; st.min = null; tp(); } };
    $('#mv-u', s.el).onchange = (e) => { st.dur = Math.max(5, +e.target.value || st.dur); tp(); };
    $('[data-x2]', s.el).onclick = s.close;
    $('#mv-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      if (st.min == null) return toast('Оберіть час', 'bad');
      const bad = st.ex.find((x) => !msOf(st.mid).some((m) => m.service_id === x.service_id));
      if (bad) return toast(`${byId(st.mid)?.first_name || 'Цей майстер'} не виконує «${nm(bad)}». Оберіть іншого майстра або вимкніть «Перенести разом»`, 'bad', 6000);
      let t = kDate(st.day, st.min).getTime(); const l = [{ a, dur: st.dur }, ...st.ex.map((x) => ({ a: x, dur: durA(x) }))]; l.forEach((x) => { x.s = t; t += x.dur * 6e4; });
      const r = await moveAll(l, st.mid, st.day);
      if (r.cancelled) return; if (r.error) { toast(movErr(r), 'bad', 5000); if (r.part) { s.close(); go('#/staff/cal/' + st.day); } return; }
      s.close(); toast(st.ex.length ? 'Перенесено разом з додатковими' : 'Запис перенесено'); go('#/staff/cal/' + st.day);
    });
  }

  /* ================= новий запис ================= */
  function newAppt({ mid = null, day = today(), min = null, client = null, visit = null, vis = [], keep = null, after = null } = {}) {
    const ms = masters();
    if (!mid) mid = ms.length === 1 ? ms[0].id : null;
    const st = { mid, day, min, client, sid: null, dur: null, price: null, contact: 'call', keep };
    const s = sheet({ title: visit ? 'Додати послугу до візиту' : 'Новий запис', wide: false, body: `
      <label class="lb">Клієнт <span class="req">*</span></label><div id="na-c"></div>
      <label class="lb" for="na-m">Майстер <span class="req">*</span></label>
      <select class="inp" id="na-m" title="До якого майстра записати клієнта (можна до будь-кого)"><option value="">— оберіть майстра —</option>${ms.map((m) => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>${esc(fullName(m))}</option>`).join('')}</select>
      <label class="lb" for="na-s">Послуга <span class="req">*</span></label><select class="inp" id="na-s"></select>
      <div class="two"><div id="na-ub"><label class="lb" for="na-u">Тривалість, хв</label><input class="inp" id="na-u" type="number" min="5" step="5"></div><div><label class="lb" for="na-p">Ціна, ₴</label><input class="inp" id="na-p" type="number" min="0" step="10"></div></div>
      <label class="lb ${visit ? 'hide' : ''}" for="na-d">Дата <span class="req">*</span></label><input class="inp ${visit ? 'hide' : ''}" id="na-d" type="date" value="${day}">
      <label class="lb">Час <span class="req">*</span></label><div id="na-t"><div class="hint">Спершу оберіть майстра й послугу</div></div>
      ${visit ? '' : `<div id="na-x"></div>
      <button type="button" class="btn sm mt" id="na-more" title="Додати до цього візиту ще одну послугу — до будь-якої майстрині, одразу після попередньої">${IC.plus} Додати ще послугу</button>
      <div class="hint na-sum" id="na-sum"></div>`}
      <label class="lb" for="na-n">Нотатка</label><input class="inp" id="na-n" placeholder="Видно лише персоналу">`,
      foot: `<button class="btn" data-x2 title="Закрити без збереження">Скасувати</button><button class="btn pri" id="na-ok" title="Створити запис (Ctrl/⌘+Enter)">Записати</button>` });
    const el = s.el;
    // клієнт
    const drawClient = () => {
      const c = $('#na-c', el);
      if (st.client) {
        c.innerHTML = `<div class="list-row" style="cursor:default;margin:0"><span class="ava s y">${esc((st.client.name || '?')[0])}</span><div class="grow"><div class="nm">${esc(st.client.name)}</div><div class="sub">${esc(fmtPhone(st.client.phone))}</div></div><button class="btn ghost ico sm" id="na-cx" title="Обрати іншого клієнта">${IC.x}</button></div>`;
        if (visit) $('#na-cx', c)?.remove(); else $('#na-cx', c).onclick = () => { st.client = null; drawClient(); };   // у візиті клієнт той самий
        return;
      }
      c.innerHTML = `<div class="search">${IC.search}<input class="inp" id="na-q" placeholder="Пошук: імʼя, телефон або Instagram" autocomplete="off" autofocus></div><div id="na-sg"></div>
        <div id="na-newc" class="hide"><div class="two mt"><input class="inp" id="na-cn" placeholder="Імʼя *" autocomplete="off"><input class="inp" id="na-cl" placeholder="Прізвище" autocomplete="off"></div><div class="two mt"><input class="inp" id="na-cp" type="tel" placeholder="+380…"><div></div></div><div id="na-dup"></div>
        <div class="chips mt" id="na-cc">${Object.entries(CONTACTS).map(([k, [n]]) => `<button type="button" class="chip ${k === st.contact ? 'on' : ''}" data-cc="${k}" title="Клієнту зручно: ${n}">${n}</button>`).join('')}</div></div>`;
      const q = $('#na-q', c), sg = $('#na-sg', c);
      let tmr;
      q.oninput = () => { clearTimeout(tmr); tmr = setTimeout(async () => {
        const v = q.value.trim().replace(/[,()*%\\"]/g, ' ').trim();
        if (v.length < 2) { sg.innerHTML = ''; $('#na-newc', c).classList.add('hide'); return; }
        const digits = v.replace(/\D/g, '');
        let rq = sb.from('clients').select('id,name,phone,contact,instagram').limit(8);
        const vi = igNick(v) || v.replace(/^@/, '');
        rq = digits.length >= 3 && !/[a-z]/i.test(v) ? rq.ilike('phone', '%' + digits + '%') : rq.or(`name.ilike.*${v}*,instagram.ilike.*${vi}*`);
        const { data } = await rq;
        sg.innerHTML = `<div class="sugg">${(data || []).map((x) => `<div data-cid="${x.id}" title="Обрати цього клієнта"><b>${esc(x.name)}</b> <span class="mut sm">${esc(fmtPhone(x.phone))}${x.instagram ? ' · @' + esc(x.instagram) : ''}</span></div>`).join('')}
          <div data-newc title="Створити нового клієнта">${IC.plus} <b>Новий клієнт</b>${digits.length >= 9 ? ' ' + esc(v) : ''}</div></div>`;
        $$('[data-cid]', sg).forEach((d) => (d.onclick = () => { st.client = data.find((x) => x.id === d.dataset.cid); drawClient(); }));
        $('[data-newc]', sg).onclick = () => { sg.innerHTML = ''; $('#na-newc', c).classList.remove('hide'); if (digits.length >= 9) $('#na-cp', c).value = v; else { const [f0, l0] = splitName(v); $('#na-cn', c).value = f0; $('#na-cl', c).value = l0; } (!$('#na-cn', c).value ? $('#na-cn', c) : !$('#na-cl', c).value ? $('#na-cl', c) : $('#na-cp', c)).focus(); };
      }, 220); };
      $$('[data-cc]', c).forEach((b) => (b.onclick = () => { st.contact = b.dataset.cc; $$('[data-cc]', c).forEach((x) => x.classList.toggle('on', x === b)); }));
      phoneDupWatch($('#na-cp', c), $('#na-dup', c), { label: 'Обрати цього клієнта', onPick: (x) => { st.client = x; drawClient(); } });
    };
    drawClient();
    // майстер і послуга
    const msel = $('#na-m', el), ssel = $('#na-s', el); niceSelect(msel); niceSelect(ssel);
    const fillSvc = () => {
      // лише послуги, закріплені за майстром (інших майстер не виконує)
      const own = st.mid ? msOf(st.mid) : [];
      ssel.innerHTML = !st.mid ? `<option value="">— спершу оберіть майстра —</option>`
        : !own.length ? `<option value="">— у майстра немає послуг (додайте в «Послуги») —</option>`
        : `<option value="">— оберіть послугу —</option>` + own.map((x) => `<option value="${x.service_id}">${esc(x.svc.name)} — ${durTxt(x.dur)} · ${money(x.price)}</option>`).join('');
      if (st.sid && [...ssel.options].some((o) => o.value === st.sid)) ssel.value = st.sid; else st.sid = null;
      pickSvc();
    };
    const pickSvc = () => {
      st.sid = ssel.value || null;
      const own = st.mid && st.sid ? S.ms.find((x) => x.staff_id === st.mid && x.service_id === st.sid) : null, sv = svcById(st.sid);
      st.dur = own?.dur || sv?.dur || null; st.price = own?.price ?? sv?.price ?? null;
      $('#na-u', el).value = st.dur || ''; $('#na-p', el).value = st.price != null ? +st.price : '';
      drawTime();
    };
    // чи можна додати в межах часу візиту: він почався, і в обраного майстра в ньому вже є послуга (своя — для майстрині)
    const keepOf = () => (visit && st.mid && (isBoss() || st.mid === S.me.id) ? keepSpan(vis.filter((x) => x.staff_id === st.mid && ['booked', 'done'].includes(x.status))) : null);
    const keepOn = () => { const k = keepOf(); return !!k && (st.keep ?? k.on); };
    const drawTime = () => {
      if (visit) { const k = keepOf(), on = keepOn();
        $('#na-ub', el).classList.toggle('hide', on);
        $('#na-t', el).innerHTML = `${k ? `<div style="margin-bottom:6px">${keepSw('na-k', on)}</div>` : ''}<div class="hint" style="margin:0">${on ? `Візит лишається <b>${k.t}</b>, нова послуга запишеться в межах цього часу.`
          : `Одразу після попередньої послуги, без перерви: <b>${toHM(st.min)}${st.dur ? '–' + toHM(st.min + st.dur) : ''}</b>`}</div>`;
        const kb = $('#na-k', el); if (kb) kb.onchange = () => { st.keep = kb.checked; drawTime(); }; return; }
      if (!st.mid || !st.dur) { $('#na-t', el).innerHTML = `<div class="hint">${st.min != null ? `Обрано <b>${toHM(st.min)}</b>. Тепер оберіть ${st.mid ? '' : 'майстра й '}послугу` : 'Спершу оберіть майстра й послугу'}</div>`; return; }
      timePicker($('#na-t', el), { mid: st.mid, dur: st.dur, day: st.day, min: st.min, onPick: (m) => { st.min = m; chainFrom(0); } }); };
    msel.onchange = () => { st.mid = msel.value || null; fillSvc(); };
    ssel.onchange = pickSvc;
    $('#na-u', el).onchange = (e) => { st.dur = Math.max(5, +e.target.value || 0) || null; drawTime(); chainFrom(0); };
    $('#na-p', el).onchange = (e) => { st.price = e.target.value === '' ? null : +e.target.value; xSum(); };
    $('#na-d', el).onchange = (e) => { if (e.target.value) { st.day = e.target.value; drawTime(); xs.forEach((x) => x.drawT()); } };
    // ще послуги в цьому ж візиті (як в EasyWeek): кожна — до своєї майстрині, час — одразу після попередньої (можна змінити)
    const xs = [];   // { mid, sid, dur, price, min, auto, el, drawT }; auto — час іде слідом за попередньою послугою
    const prevEnd = (i) => { const p = i === 0 ? st : xs[i - 1]; return p && p.min != null && p.dur ? p.min + p.dur : null; };
    function xSum() {
      const box = $('#na-sum', el); if (!box) return;
      if (!xs.length) { box.innerHTML = ''; return; }
      const all = [st, ...xs], ok = all.every((x) => x.min != null && x.dur), tot = all.reduce((a, x) => a + (+x.price || 0), 0);
      const t0 = ok ? Math.min(...all.map((x) => x.min)) : 0, t1 = ok ? Math.max(...all.map((x) => x.min + x.dur)) : 0;
      box.innerHTML = `Разом: <b>${all.length} ${plural(all.length, 'послуга', 'послуги', 'послуг')}</b> · <b>${money(tot)}</b>${ok ? ` · ${toHM(t0)}–${toHM(t1)} (${durTxt(t1 - t0)})` : ''}`;
    }
    function chainFrom(k) {   // попередня послуга змінилась — наступна «слідом» переїжджає за нею
      const x = xs[k];
      if (x && x.auto) x.drawT(); else xSum();
    }
    const xRow = (x) => {
      const r = x.el, i = () => xs.indexOf(x);
      r.innerHTML = `<div class="na-x-h"><b>Послуга ${i() + 2}</b><button type="button" class="btn ghost ico sm" data-rm title="Прибрати цю послугу з запису">${IC.x}</button></div>
        <label class="lb">Майстер <span class="req">*</span></label><select class="inp" data-m title="До якої майстрині ця послуга"><option value="">— оберіть майстра —</option>${ms.map((m) => `<option value="${m.id}" ${m.id === x.mid ? 'selected' : ''}>${esc(fullName(m))}</option>`).join('')}</select>
        <label class="lb">Послуга <span class="req">*</span></label><select class="inp" data-s></select>
        <div class="two"><div><label class="lb">Тривалість, хв</label><input class="inp" data-u type="number" min="5" step="5"></div><div><label class="lb">Ціна, ₴</label><input class="inp" data-p type="number" min="0" step="10"></div></div>
        <label class="lb">Час <span class="req">*</span></label><div data-t></div>`;
      const m = $('[data-m]', r), sv = $('[data-s]', r), u = $('[data-u]', r), p = $('[data-p]', r), tb = $('[data-t]', r);
      niceSelect(m); niceSelect(sv);
      x.drawT = () => {
        if (x.auto) x.min = prevEnd(i());
        if (!x.mid || !x.dur) { tb.innerHTML = '<div class="hint">Спершу оберіть майстра й послугу</div>'; chainFrom(i() + 1); return; }
        const pe = prevEnd(i());
        timePicker(tb, { mid: x.mid, dur: x.dur, day: st.day, min: x.min, onPick: (v) => { if (v !== x.min) x.auto = v != null && v === prevEnd(i()); x.min = v; chainFrom(i() + 1); } })
          .then(() => { if (pe != null) tb.insertAdjacentHTML('afterbegin', `<div class="hint" style="margin:0 0 6px">Одразу після попередньої послуги — <b>${toHM(pe)}</b>${x.auto ? ' ✓' : ''}</div>`); if (x.min == null) chainFrom(i() + 1); });
      };
      const pick = () => {
        x.sid = sv.value || null;
        const own = x.mid && x.sid ? S.ms.find((y) => y.staff_id === x.mid && y.service_id === x.sid) : null, s0 = svcById(x.sid);
        x.dur = own?.dur || s0?.dur || null; x.price = own?.price ?? s0?.price ?? null;
        u.value = x.dur || ''; p.value = x.price != null ? +x.price : '';
        x.drawT();
      };
      const fill = () => {
        const own = x.mid ? msOf(x.mid) : [];
        sv.innerHTML = !x.mid ? `<option value="">— спершу оберіть майстра —</option>`
          : !own.length ? `<option value="">— у майстра немає послуг (додайте в «Послуги») —</option>`
          : `<option value="">— оберіть послугу —</option>` + own.map((y) => `<option value="${y.service_id}">${esc(y.svc.name)} — ${durTxt(y.dur)} · ${money(y.price)}</option>`).join('');
        if (x.sid && [...sv.options].some((o) => o.value === x.sid)) sv.value = x.sid; else x.sid = null;
        pick();
      };
      m.onchange = () => { x.mid = m.value || null; fill(); };
      sv.onchange = pick;
      u.onchange = (e) => { x.dur = Math.max(5, +e.target.value || 0) || null; x.drawT(); };
      p.onchange = (e) => { x.price = e.target.value === '' ? null : +e.target.value; xSum(); };
      $('[data-rm]', r).onclick = () => {
        const k = i(); xs.splice(k, 1); r.remove();
        $$('.na-x-h b', el).forEach((b, j) => (b.textContent = 'Послуга ' + (j + 2)));
        chainFrom(k);
      };
      fill();
    };
    $('#na-more', el)?.addEventListener('click', () => {
      const last = xs.length ? xs[xs.length - 1] : st;
      const x = { mid: last.mid, sid: null, dur: null, price: null, min: null, auto: true, el: document.createElement('div') };
      x.el.className = 'na-x';
      xs.push(x); $('#na-x', el).append(x.el); xRow(x);
      x.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    if (!isBoss() && !st.mid && S.me.is_bookable) { st.mid = S.me.id; msel.value = S.me.id; }   // за замовчуванням — до себе, але можна обрати будь-кого
    fillSvc();
    $('[data-x2]', el).onclick = s.close;
    el.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('#na-ok', el).click(); });
    $('#na-ok', el).onclick = (e) => busy(e.currentTarget, async () => {
      const bad = [];
      let cl = st.client, name = null, phone = null;
      if (!cl) { const f0 = ($('#na-cn', el)?.value || '').trim(), l0 = ($('#na-cl', el)?.value || '').trim(); name = joinName(f0, l0); phone = normPhone($('#na-cp', el)?.value);
        $('#na-cn', el)?.classList.toggle('err', f0.length < 2);
        if (f0.length < 2 || !phone) bad.push('клієнта (імʼя і телефон)'); }
      if (!st.mid) bad.push('майстра'); if (!st.sid) bad.push('послугу'); if (st.min == null) bad.push('час');
      xs.forEach((x, j) => { const miss = [!x.mid && 'майстра', !x.sid && 'послугу', x.min == null && 'час'].filter(Boolean); if (miss.length) bad.push(`для послуги ${j + 2} — ${miss.join(', ')}`); });
      if (bad.length) return toast('Оберіть ' + bad.join('; '), 'bad', 5000);
      const items = [st, ...xs];
      // одна майстриня не може робити дві послуги одночасно
      for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
        const A = items[a], B = items[b];
        if (A.mid === B.mid && A.min < B.min + B.dur && B.min < A.min + A.dur) return toast(`У ${byId(A.mid)?.first_name || 'майстрині'} послуги ${a + 1} і ${b + 1} накладаються за часом`, 'bad', 5000);
      }
      // перша послуга створює візит (і клієнта, якщо новий), решта — додаються в той самий візит
      let first = null, saved = 0, fail = null, kept = false;
      for (const [j, x] of items.entries()) {
        const k = j ? null : keepOf(), inside = () => sb.rpc('visit_extra', { p_visit: visit, p_staff: x.mid, p_service: x.sid, p_price: x.price, p_note: $('#na-n', el).value });
        const r = k && keepOn() ? { ...(await inside()), kept: true } : await withForce((force) => sb.rpc('staff_book', { p_client: j ? first.client_id : cl?.id || null, p_name: j ? null : name, p_phone: j ? null : phone, p_contact: st.contact,
          p_staff: x.mid, p_service: x.sid, p_start: kDate(st.day, x.min).toISOString(), p_dur: x.dur, p_price: x.price,
          p_note: j ? null : $('#na-n', el).value, p_force: force, p_visit: j ? first.visit_id : visit }), k && { t: k.t, run: inside });
        if (r.kept) kept = true;
        if (!j) {
          if (r.cancelled) return; if (r.error) return toast(errMsg(r.error), 'bad', 5000);
          const { data: a0 } = await sb.from('appointments').select('id, visit_id, client_id').eq('id', r.data).maybeSingle();
          first = a0 || { id: r.data };
          if (items.length > 1 && !first.visit_id) { fail = { j, msg: 'не вдалося знайти щойно створений запис' }; break; }
        } else if (r.cancelled || r.error) { fail = { j, msg: r.cancelled ? 'не записано (скасовано)' : errMsg(r.error) }; break; }
        saved++;
      }
      s.close(); S.clientsCache = null;
      if (fail) toast(`Записано ${saved} з ${items.length}. ${svcById(items[fail.j].sid)?.name || 'Послуга ' + (fail.j + 1)}: ${fail.msg}. Додайте її через «Додати послугу» в картці запису.`, 'bad', 9000);
      else toast(visit ? (kept ? 'Послугу додано, час візиту той самий' : 'Послугу додано до візиту') : items.length > 1 ? `Записано ${items.length} ${plural(items.length, 'послугу', 'послуги', 'послуг')}` : 'Запис створено');
      if (after) return after();
      const r = { data: first?.id };
      if (location.hash.startsWith('#/staff/cal')) go('#/staff/cal/' + st.day); else go('#/staff/cal/' + st.day);
      if (!visit && r.data && S.settings.tg_bot) {
        const { data: ap } = await sb.from('appointments').select('id, clients(id,name,phone,contact,instagram,tg_chat_id)').eq('id', r.data).maybeSingle();
        if (ap?.clients && !ap.clients.tg_chat_id) setTimeout(() => remindSheet(ap.id, ap.clients, true), 350);   // після переходу на день запису (перехід закриває вікна)
      }
    });
  }

  /* ================= закрити час ================= */
  function blockSheet({ mid = null, day = today(), from = 780, to = 840 } = {}) {
    if (!isBoss()) mid = S.me.id;
    const s = sheet({ title: 'Закрити час для запису', body: `
      <label class="lb" for="bl-m">Майстер</label><select class="inp" id="bl-m" ${isBoss() ? '' : 'disabled'}>${(isBoss() ? masters() : [S.me]).map((m) => `<option value="${m.id}" ${m.id === mid ? 'selected' : ''}>${esc(fullName(m))}</option>`).join('')}</select>
      <label class="lb" for="bl-d">Дата</label><input class="inp" type="date" id="bl-d" value="${day}">
      <label class="sw mt" title="Закрити весь день — клієнти не зможуть записатись"><input type="checkbox" id="bl-all"><i></i><span class="b">Вихідний на весь день</span></label>
      <div id="bl-part"><div class="two"><div><label class="lb" for="bl-a">З</label><input class="inp" type="time" id="bl-a" step="300" value="${toHM(from)}"></div><div><label class="lb" for="bl-b">До</label><input class="inp" type="time" id="bl-b" step="300" value="${toHM(to)}"></div></div></div>
      <label class="lb" for="bl-r">Причина <span class="req">*</span></label><input class="inp" id="bl-r" placeholder="Обід, лікар, навчання…" maxlength="80">
      <div class="chips mt">${['Обід', 'Особисті справи', 'Лікар', 'Навчання', 'Відпустка'].map((r) => `<button class="chip" data-r="${r}" title="Вставити причину">${r}</button>`).join('')}</div>`,
      foot: `<button class="btn" data-x2 title="Закрити без збереження">Скасувати</button><button class="btn dark" id="bl-ok" title="Закрити цей час для запису">${IC.lock} Закрити час</button>` });
    const el = s.el;
    $('#bl-all', el).onchange = (e) => $('#bl-part', el).classList.toggle('hide', e.target.checked);
    $$('[data-r]', el).forEach((b) => (b.onclick = () => ($('#bl-r', el).value = b.dataset.r)));
    $('[data-x2]', el).onclick = s.close;
    $('#bl-ok', el).onclick = (e) => busy(e.currentTarget, async () => {
      const m = $('#bl-m', el).value, d = $('#bl-d', el).value, r = $('#bl-r', el).value.trim(), all = $('#bl-all', el).checked;
      if (!d) return toast('Оберіть дату', 'bad');
      let error;
      if (all) ({ error } = await sb.from('day_overrides').upsert({ staff_id: m, day: d, is_off: true, start_time: null, end_time: null }));
      else {
        if (!r) { $('#bl-r', el).classList.add('err'); return toast('Вкажіть причину', 'bad'); }
        const a = toMin($('#bl-a', el).value), b = toMin($('#bl-b', el).value);
        if (!(b > a)) return toast('Час «до» має бути пізніше за «з»', 'bad');
        ({ error } = await sb.from('blocks').insert({ staff_id: m, starts_at: kDate(d, a).toISOString(), ends_at: kDate(d, b).toISOString(), reason: r }));
      }
      if (error) return toast(errMsg(error), 'bad');
      s.close(); toast(all ? 'День закрито' : 'Час закрито'); refresh();
    });
  }

  /* ================= графік ================= */
  async function pSched(main, arg) {
    const list = isBoss() ? masters() : [S.me];
    const mid = list.find((m) => m.id === arg)?.id || (list.find((m) => m.id === S.me.id) && S.me.is_bookable ? S.me.id : list[0]?.id);
    if (!mid) { main.innerHTML = '<div class="card empty">Немає майстрів. Додайте їх у «Персонал».</div>'; return; }
    const m = byId(mid);
    S.schedMonth = S.schedMonth || today().slice(0, 7) + '-01';
    const mon = S.schedMonth, mEnd = addDays(mon.slice(0, 8) + '01', 40).slice(0, 8) + '01', last = addDays(mEnd, -1);
    const [{ data: ov }, { data: bl }, { data: mo, error: moErr }] = await Promise.all([
      sb.from('day_overrides').select('*').eq('staff_id', mid).gte('day', mon).lte('day', last),
      sb.from('blocks').select('*').eq('staff_id', mid).gte('starts_at', kDate(mon, 0).toISOString()).lt('starts_at', kDate(mEnd, 0).toISOString()).order('starts_at'),
      sb.from('month_open').select('staff_id,month,opened_at,opened_by').eq('month', mon)]);
    const canEdit = isBoss() || mid === S.me.id;
    // онлайн-запис на місяць відкривається кнопкою (update-14); до оновлення бази — блоку немає
    const moOk = !moErr, isPast = mon < today().slice(0, 7) + '-01', openOf = (id) => (mo || []).find((x) => x.staff_id === id), op = openOf(mid);
    const mName = MONTHS[+mon.slice(5, 7) - 1];
    const moBar = !moOk || isPast || !m.is_bookable ? '' : op
      ? `<div class="mo-st ok">✅ Онлайн-запис на ${mName} відкрито${op.opened_at ? ' · ' + esc(fmtDay(dayOf(op.opened_at), { day: 'numeric', month: 'short' })) : ''}${op.opened_by ? ', ' + esc(staffByUser(op.opened_by)?.first_name || '') : ''}
          ${canEdit ? `<button class="btn sm ghost" id="mo-close" title="Закрити онлайн-запис на ${mName} (записи, що вже є, залишаться)">Закрити</button>` : ''}</div>`
      : `<div class="mo-st lock">🔒 Онлайн-запис на ${mName} ще закритий — клієнтки не бачать вільного часу.${canEdit ? ' Перевірте вихідні й особливі дні нижче, потім натисніть кнопку.' : ''}</div>
         ${canEdit ? `<button class="btn pri wide mb" id="mo-open" title="Відкрити онлайн-запис на ${mName} за цим графіком">Відкрити графік на ${mName}</button>` : ''}`;
    const wh = S.hours.filter((h) => h.staff_id === mid);
    const rows = [1, 2, 3, 4, 5, 6, 7].map((d) => { const h = wh.find((x) => x.weekday === d);
      return `<div class="wh-row"><label class="sw" title="${WDL[d]}: робочий чи вихідний"><input type="checkbox" data-wd="${d}" ${h ? 'checked' : ''} ${canEdit ? '' : 'disabled'}><i></i><b>${WD[d]}</b></label>
        <input class="inp" type="time" step="600" data-a="${d}" value="${h ? h.start_time.slice(0, 5) : toHM(toMin(S.settings.open_time))}" ${h && canEdit ? '' : 'disabled'} title="Початок роботи">
        <input class="inp" type="time" step="600" data-b="${d}" value="${h ? h.end_time.slice(0, 5) : toHM(toMin(S.settings.close_time))}" ${h && canEdit ? '' : 'disabled'} title="Кінець роботи"></div>`; }).join('');
    // місяць
    const first = isoDow(mon); let cells = WD.slice(1).map((w) => `<div class="h">${w}</div>`).join('');
    for (let i = 1; i < first; i++) cells += '<div class="c out"></div>';
    for (let d = mon; d < mEnd; d = addDays(d, 1)) {
      const o = ov.find((x) => x.day === d), w = wh.find((x) => x.weekday === isoDow(d)), nb = bl.filter((b) => dayOf(b.starts_at) === d).length;
      const cls = o ? (o.is_off ? 'off' : 'cus') : w ? '' : 'off';
      const txt = o ? (o.is_off ? 'вихідний' : o.start_time.slice(0, 5) + '–' + o.end_time.slice(0, 5)) : w ? w.start_time.slice(0, 5) + '–' + w.end_time.slice(0, 5) : 'вихідний';
      cells += `<div class="c ${cls} ${d === today() ? 'today' : ''}" data-day="${d}" title="${esc(fmtDay(d, { weekday: 'long', day: 'numeric', month: 'long' }))}: ${txt}${o ? ' (окремо)' : ''}${nb ? ', закрито проміжків: ' + nb : ''}. Натисніть, щоб змінити"><b>${+d.slice(8)}</b><div class="xs">${txt}</div>${nb ? `<div class="xs">${IC.lock.replace('width="17" height="17"', 'width="11" height="11"')} ${nb}</div>` : ''}</div>`;
    }
    const [yy, mm] = mon.split('-');
    main.innerHTML = `<div class="pg-h"><h1>Графік</h1>${canEdit ? `<button class="btn" id="s-blk" title="Закрити частину дня або весь день">${IC.lock} Закрити час</button>` : ''}</div>
      ${list.length > 1 ? `<div class="chips scroll mb">${list.map((x) => `<a class="chip ${x.id === mid ? 'on' : ''}" href="#/staff/sched/${x.id}" title="Графік: ${esc(fullName(x))}${moOk && !isPast && x.is_bookable && !openOf(x.id) ? ' — графік на ' + mName + ' ще не відкрито' : ''}">${esc(x.first_name)}${moOk && !isPast && x.is_bookable && !openOf(x.id) ? ' 🔒' : ''}</a>`).join('')}</div>` : ''}
      <div class="dgrid" style="margin-top:0"><div class="card"><h3>Звичайний тиждень ${avatar(m, 's')}</h3><div class="hint mb" style="margin-top:-6px">У ці години клієнти можуть записатись онлайн — у місяцях, на які відкрито графік.</div>${rows}
        ${canEdit ? '<button class="btn pri wide mt" id="s-save" title="Зберегти години роботи">Зберегти тиждень</button>' : ''}</div>
      <div class="card"><div class="row sp mb"><button class="btn ico sm" id="s-pm" title="Попередній місяць">${IC.back}</button><h3 style="margin:0;text-transform:capitalize">${MONTHS[+mm - 1]} ${yy}</h3><button class="btn ico sm" id="s-nm" title="Наступний місяць">${IC.fwd}</button></div>
        ${moBar}<div class="mcal">${cells}</div><div class="legend"><span><i style="background:var(--card);border:1.5px solid var(--line2)"></i>за графіком</span><span><i style="background:var(--yels);border:1.5px solid var(--yelb)"></i>особливі години</span><span><i style="background:var(--st4)"></i>вихідний</span></div></div></div>
      ${bl.length ? `<div class="card mt"><h3>Закритий час у цьому місяці</h3>${bl.map((b) => `<div class="list-row" style="cursor:default"><div class="grow"><div class="nm">${esc(relDay(dayOf(b.starts_at)))}, ${fmtT(b.starts_at)}–${fmtT(b.ends_at)}</div><div class="sub">${esc(b.reason)}</div></div>${canEdit ? `<button class="btn sm red" data-unb="${b.id}" title="Відкрити цей час для запису">Відкрити</button>` : ''}</div>`).join('')}</div>` : ''}`;
    $$('[data-wd]', main).forEach((c) => (c.onchange = () => { const d = c.dataset.wd; $(`[data-a="${d}"]`, main).disabled = !c.checked; $(`[data-b="${d}"]`, main).disabled = !c.checked; }));
    const sv = $('#s-save', main); if (sv) sv.onclick = () => busy(sv, async () => {
      const on = [], off = [];
      for (let d = 1; d <= 7; d++) { if ($(`[data-wd="${d}"]`, main).checked) { const a = $(`[data-a="${d}"]`, main).value, b = $(`[data-b="${d}"]`, main).value;
        if (!(toMin(b) > toMin(a))) return toast(`${WDL[d]}: кінець має бути пізніше за початок`, 'bad'); on.push({ staff_id: mid, weekday: d, start_time: a, end_time: b }); } else off.push(d); }
      if (off.length) { const { error } = await sb.from('work_hours').delete().eq('staff_id', mid).in('weekday', off); if (error) return toast(errMsg(error), 'bad'); }
      if (on.length) { const { error } = await sb.from('work_hours').upsert(on); if (error) return toast(errMsg(error), 'bad'); }
      await reload(); toast('Графік збережено — онлайн-запис оновився'); pSched(main, mid);
    });
    const mv = (n) => { const [y, m2] = S.schedMonth.split('-').map(Number); const d = new Date(Date.UTC(y, m2 - 1 + n, 1)); S.schedMonth = d.toISOString().slice(0, 10); pSched(main, mid); };
    $('#s-pm', main).onclick = () => mv(-1); $('#s-nm', main).onclick = () => mv(1);
    const mop = $('#mo-open', main); if (mop) mop.onclick = () => busy(mop, async () => {
      const { error } = await sb.rpc('month_open_set', { p_staff: mid, p_month: mon, p_open: true }); if (error) return toast(errMsg(error), 'bad', 5000);
      toast(`Графік на ${mName} відкрито — клієнтки вже можуть записуватись`, 'ok', 4500); pSched(main, mid); });
    const mcl = $('#mo-close', main); if (mcl) mcl.onclick = () => busy(mcl, async () => {
      if (!(await confirmBox(`Закрити онлайн-запис на ${mName}?`, { ok: 'Закрити', danger: true, sub: 'Клієнтки не зможуть записатись онлайн на цей місяць. Записи, що вже є, залишаться.' }))) return;
      const { error } = await sb.rpc('month_open_set', { p_staff: mid, p_month: mon, p_open: false }); if (error) return toast(errMsg(error), 'bad', 5000);
      toast(`Онлайн-запис на ${mName} закрито`); pSched(main, mid); });
    const sb2 = $('#s-blk', main); if (sb2) sb2.onclick = () => blockSheet({ mid, day: today() });
    $$('[data-unb]', main).forEach((b) => (b.onclick = () => busy(b, async () => { const { error } = await sb.from('blocks').delete().eq('id', b.dataset.unb); if (error) return toast(errMsg(error), 'bad'); toast('Час відкрито'); pSched(main, mid); })));
    if (canEdit) $$('.mcal .c[data-day]', main).forEach((c) => (c.onclick = () => daySheet(mid, c.dataset.day, ov.find((x) => x.day === c.dataset.day), wh.find((x) => x.weekday === isoDow(c.dataset.day)), () => pSched(main, mid))));
  }
  function daySheet(mid, day, o, w, done) {
    const mode = o ? (o.is_off ? 'off' : 'custom') : 'normal';
    const s = sheet({ title: esc(fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })), body: `
      <div class="col">
        <label class="list-row" style="margin:0" title="Як у звичайному тижні"><input type="radio" name="dm" value="normal" ${mode === 'normal' ? 'checked' : ''} style="accent-color:var(--gr);width:18px;height:18px"><div class="grow"><div class="nm">За графіком</div><div class="sub">${w ? w.start_time.slice(0, 5) + '–' + w.end_time.slice(0, 5) : 'вихідний за тижневим графіком'}</div></div></label>
        <label class="list-row" style="margin:0" title="Закрити день для запису"><input type="radio" name="dm" value="off" ${mode === 'off' ? 'checked' : ''} style="accent-color:var(--gr);width:18px;height:18px"><div class="grow"><div class="nm">Вихідний</div><div class="sub">Клієнти не зможуть записатись</div></div></label>
        <label class="list-row" style="margin:0" title="Працювати в інші години цього дня"><input type="radio" name="dm" value="custom" ${mode === 'custom' ? 'checked' : ''} style="accent-color:var(--gr);width:18px;height:18px"><div class="grow"><div class="nm">Особливі години</div><div class="sub">Відкрити запис у вибрані години</div></div></label></div>
      <div class="two mt" id="dm-h"><div><label class="lb" for="dm-a">З</label><input class="inp" type="time" step="600" id="dm-a" value="${o && !o.is_off ? o.start_time.slice(0, 5) : w ? w.start_time.slice(0, 5) : '10:00'}"></div>
      <div><label class="lb" for="dm-b">До</label><input class="inp" type="time" step="600" id="dm-b" value="${o && !o.is_off ? o.end_time.slice(0, 5) : w ? w.end_time.slice(0, 5) : '19:00'}"></div></div>`,
      foot: `<button class="btn" data-blk title="Закрити лише частину цього дня">${IC.lock} Закрити частину дня</button><button class="btn pri" id="dm-ok" title="Зберегти цей день">Зберегти</button>` });
    const el = s.el;
    const sync = () => $('#dm-h', el).classList.toggle('hide', $('input[name=dm]:checked', el).value !== 'custom'); sync();
    $$('input[name=dm]', el).forEach((r) => (r.onchange = sync));
    $('[data-blk]', el).onclick = () => { s.close(); blockSheet({ mid, day }); };
    $('#dm-ok', el).onclick = (e) => busy(e.currentTarget, async () => {
      const v = $('input[name=dm]:checked', el).value; let error;
      if (v === 'normal') ({ error } = await sb.from('day_overrides').delete().eq('staff_id', mid).eq('day', day));
      else if (v === 'off') ({ error } = await sb.from('day_overrides').upsert({ staff_id: mid, day, is_off: true, start_time: null, end_time: null }));
      else { const a = $('#dm-a', el).value, b = $('#dm-b', el).value; if (!(toMin(b) > toMin(a))) return toast('Кінець має бути пізніше за початок', 'bad');
        ({ error } = await sb.from('day_overrides').upsert({ staff_id: mid, day, is_off: false, start_time: a, end_time: b })); }
      if (error) return toast(errMsg(error), 'bad');
      s.close(); toast('День збережено'); done();
    });
  }

  /* ================= клієнти ================= */
  async function clientsAll(force) {
    if (S.clientsCache && !force && Date.now() - S.clientsCache.t < 60000) return S.clientsCache.rows;
    let rows = [], i = 0;
    for (;;) { const { data, error } = await sb.rpc('clients_stats').range(i, i + 999); if (error) throw error; rows = rows.concat(data); if (data.length < 1000) break; i += 1000; }
    S.clientsCache = { t: Date.now(), rows }; return rows;
  }
  async function pClients(main, arg) {
    const rows = await clientsAll(true);
    const stale = S.settings.stale_days, t = today();
    const lastDays = (c) => (c.last_visit ? daysBetween(dayOf(c.last_visit), t) : null);
    const isStale = (c) => c.last_visit && !c.next_visit && lastDays(c) >= stale;
    const F = { all: ['Усі', () => true], stale: [`Застарілі (${stale}+ днів)`, isStale], next: ['Мають запис', (c) => !!c.next_visit],
      fresh: ['Нові за 30 днів', (c) => daysBetween(dayOf(c.created_at), t) <= 30], ig: ['Є Instagram', (c) => !!c.instagram], nolast: ['Без прізвища', (c) => !splitName(c.name)[1]],
      ...(S.settings.tg_bot ? { nobot: ['Без бота', (c) => !c.tg], soon: ['Візит скоро, без бота', (c) => !c.tg && !!c.next_visit && daysBetween(t, dayOf(c.next_visit)) <= 7] } : {}), noshow: ['Не приходили', (c) => c.noshows > 0], never: ['Без візитів', (c) => !c.visits && !c.next_visit] };
    S.cf = arg && F[arg] ? arg : S.cf || 'all'; S.cq = S.cq || ''; S.csort = S.csort || 'last';
    main.innerHTML = `<div class="pg-h"><h1>Клієнти</h1>${isBoss() ? `<button class="btn" id="cl-exp" title="Завантажити клієнтів у таблицю Excel за тиждень, місяць або свій період">⬇ Експорт</button><button class="btn" id="cl-imp" title="Додати клієнтів з таблиці Excel (наприклад, експорт з EasyWeek)">⬆ Імпорт</button><button class="btn" id="cl-copy" title="Скопіювати телефони клієнтів зі списку нижче — для розсилки"><span class="lg-t">Скопіювати номери</span><span class="ph-t">📋 Номери</span></button><button class="btn" id="cl-copyig" title="Скопіювати нікнейми Instagram клієнтів зі списку нижче — для розсилки в директ"><span class="lg-t">Скопіювати нікнейми</span><span class="ph-t">📋 Нікнейми</span></button>` : ''}<button class="btn pri" id="cl-new" title="Записати клієнта">${IC.plus} Запис</button></div>
      <div class="search mb">${IC.search}<input class="inp" id="cl-q" placeholder="Пошук за імʼям, телефоном або Instagram" value="${esc(S.cq)}"></div>
      <div class="chips scroll mb">${Object.entries(F).map(([k, [n, f]]) => `<button class="chip ${S.cf === k ? 'on' : ''}" data-f="${k}" title="Фільтр: ${esc(n)}">${esc(n)} <span class="n">${rows.filter(f).length}</span></button>`).join('')}</div>
      <div class="row sp mb"><div class="sm mut" id="cl-cnt"></div><select class="inp" id="cl-sort" style="max-width:230px;min-height:36px;padding:6px 10px" title="Сортування списку">
        <option value="last">Давно не були — вгорі</option><option value="recent">Нещодавні візити</option><option value="spent">Більше витратили</option><option value="visits">Більше візитів</option><option value="name">За імʼям</option></select></div>
      <div id="cl-list"></div>`;
    $('#cl-sort').value = S.csort;
    const draw = () => {
      const q = S.cq.toLowerCase(), qd = q.replace(/\D/g, '');
      const qi = igNick(q) || q.replace(/^@/, '');
      let list = rows.filter(F[S.cf][1]).filter((c) => !q || c.name.toLowerCase().includes(q) || (qd.length >= 3 && c.phone.replace(/\D/g, '').includes(qd)) || (qi.length >= 2 && (c.instagram || '').toLowerCase().includes(qi.toLowerCase())));
      const lv = (c) => (c.last_visit ? Date.parse(c.last_visit) : 0);
      list.sort({ last: (a, b) => lv(a) - lv(b) || a.name.localeCompare(b.name), recent: (a, b) => lv(b) - lv(a), spent: (a, b) => b.spent - a.spent, visits: (a, b) => b.visits - a.visits, name: (a, b) => a.name.localeCompare(b.name, 'uk') }[S.csort]);
      if (S.csort === 'last') list.sort((a, b) => (a.last_visit ? 0 : 1) - (b.last_visit ? 0 : 1) || lv(a) - lv(b));
      $('#cl-cnt').textContent = `${list.length} ${plural(list.length, 'клієнт', 'клієнти', 'клієнтів')}`;
      S.cshown = list;
      $('#cl-list').innerHTML = list.slice(0, 300).map((c) => { const ld = lastDays(c);
        return `<div class="list-row" data-c="${c.id}" title="Відкрити картку клієнта"><span class="ava s ${isStale(c) ? '' : 'y'}">${esc(c.name[0] || '?')}</span><div class="grow">
          <div class="nm ell">${esc(c.name)} ${c.tg ? '<span class="tg-on" title="Telegram-бот підключено: нагадування й підтвердження візиту приходять автоматично">🔔</span>' : ''}${igLink(c.instagram)}${isStale(c) ? `<span class="pill w" title="Не було понад ${stale} днів і немає запису — варто нагадати про себе">не було ${ld} ${plural(ld, 'день', 'дні', 'днів')}</span>` : ''}${c.next_visit ? `<span class="pill booked" title="Найближчий запис">${esc(relDay(dayOf(c.next_visit)))}</span>` : ''}${c.demo ? ' <span class="pill g">демо</span>' : ''}</div>
          <div class="sub ell">${esc(fmtPhone(c.phone))} · ${c.last_visit ? 'був(ла) ' + esc(relDay(dayOf(c.last_visit))) : 'ще не був(ла)'} · ${c.visits} ${plural(c.visits, 'візит', 'візити', 'візитів')}${seesMoney() ? ' · ' + money(c.spent) : ''}</div></div>
          ${isStale(c) ? `<button class="btn sm inv-b" data-inv="${c.id}" title="Чому: не була ${ld} ${plural(ld, 'день', 'дні', 'днів')} (з ${esc(fmtDay(dayOf(c.last_visit), { day: 'numeric', month: 'short' }))}) і нового запису немає. Натисніть — готовий текст запрошення для Viber / Telegram / Instagram">${IC.bell}<span>Нагадати</span></button>`
            : !c.tg && c.next_visit && S.settings.tg_bot ? `<button class="btn sm inv-b" data-bot="${c.id}" title="Чому: запис ${esc(fmtDay(dayOf(c.next_visit), { weekday: 'short', day: 'numeric', month: 'short' }))} о ${fmtT(c.next_visit)}, а Telegram-бот не підключено — нагадування за добу не дійде. Натисніть — надіслати підтвердження з посиланням на бота">${IC.tg}<span>Бот</span></button>` : ''}
          <span class="mut" style="width:20px" title="Зручний спосіб звʼязку: ${esc(CONTACTS[c.contact]?.[0] || '')}">${CONTACTS[c.contact]?.[1] || ''}</span></div>`; }).join('') +
        (list.length > 300 ? `<div class="hint" style="text-align:center">Показано 300 з ${list.length}. Уточніть пошук.</div>` : '') || '<div class="card empty"><div class="big">🔎</div>Нікого не знайдено</div>';
      $$('[data-c]', main).forEach((r) => (r.onclick = () => clientSheet(r.dataset.c)));
      $$('[data-inv]', main).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); inviteSheet(rows.find((x) => x.id === b.dataset.inv)); }));
      $$('[data-bot]', main).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); busy(b, async () => {
        const c = rows.find((x) => x.id === b.dataset.bot);
        const { data: ap } = await sb.from('appointments').select('id').eq('client_id', c.id).eq('status', 'booked').gt('starts_at', new Date().toISOString()).order('starts_at').limit(1).maybeSingle();
        if (!ap) return toast('Не знайшли найближчого запису', 'bad');
        remindSheet(ap.id, { ...c, tg_chat_id: null }, true); }); }));
    };
    draw();
    let tmr; $('#cl-q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { S.cq = e.target.value.trim(); draw(); }, 150); };
    $('#cl-sort').onchange = (e) => { S.csort = e.target.value; draw(); };
    $$('[data-f]', main).forEach((b) => (b.onclick = () => { S.cf = b.dataset.f; $$('[data-f]', main).forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    $('#cl-new').onclick = () => newAppt({ mid: isBoss() ? null : S.me.id });
    const cp = $('#cl-copy'); if (cp) cp.onclick = async () => {
      const txt = (S.cshown || []).map((c) => `${c.name}\t${c.phone}`).join('\n');
      try { await navigator.clipboard.writeText(txt); toast(`Скопійовано ${S.cshown.length} номерів`); } catch (e) { toast('Не вдалося скопіювати', 'bad'); }
    };
    const im = $('#cl-imp'); if (im) im.onclick = () => importSheet(rows);
    const ex = $('#cl-exp'); if (ex) ex.onclick = () => exportSheet(rows, S.cf !== 'all' || S.cq ? { ids: new Set((S.cshown || []).map((c) => c.id)), label: [F[S.cf]?.[0], S.cq ? `пошук «${S.cq}»` : ''].filter((x, i) => x && !(i === 0 && S.cf === 'all')).join(', ') } : null);
    const ci = $('#cl-copyig'); if (ci) ci.onclick = async () => {
      const L = (S.cshown || []).filter((c) => c.instagram);
      if (!L.length) return toast('У списку нижче немає клієнтів з Instagram', 'bad');
      try { await navigator.clipboard.writeText(L.map((c) => `${c.name}\t@${c.instagram}\thttps://instagram.com/${c.instagram}`).join('\n')); toast(`Скопійовано ${L.length} ${plural(L.length, 'нікнейм', 'нікнейми', 'нікнеймів')}`); } catch (e) { toast('Не вдалося скопіювати', 'bad'); }
    };
  }

  /* імпорт клієнтів з Excel / CSV (EasyWeek: Клієнти → Експорт) — лише імʼя, телефон, день народження, дата створення */
  let _xlsx;
  const loadXlsx = () => (window.XLSX ? Promise.resolve() : (_xlsx ||= new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = () => { _xlsx = null; bad(new Error('Не вдалося завантажити читач Excel. Перевірте інтернет.')); }; document.head.appendChild(s); })));
  function parseClients(table) {   // table: масив рядків (масивів); 1-й рядок — заголовки
    const H = (table[0] || []).map((h) => String(h ?? '').trim().toLowerCase().replace(/[ʼ’`]/g, "'"));
    const col = (...names) => H.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
    const iN = col("ім'я", 'імя', 'имя', 'name', 'first name'), iL = col('прізвище', 'фамилия', 'last name', 'surname'), iP = col('телефон', 'phone', 'мобільний'),
      iB = col('день народження', 'дата народження', 'birthday', 'день рождения'), iC = col('дата створення', 'created');
    if (iN < 0 || iP < 0) return { err: 'У таблиці не знайдено колонок «Імʼя» і «Телефон».' };
    const dmy = (v) => { if (v instanceof Date) return { day: `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`, min: v.getHours() * 60 + v.getMinutes() };
      const m = String(v ?? '').match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:\D+(\d{1,2}):(\d{2}))?/) || String(v ?? '').match(/(\d{4})-(\d{2})-(\d{2})(?:\D+(\d{1,2}):(\d{2}))?/);
      if (!m) return null; const [y, mo, d] = m[3].length === 4 ? [m[3], m[2], m[1]] : [m[1], m[2], m[3]];
      if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null; return { day: `${y}-${pad(+mo)}-${pad(+d)}`, min: m[4] ? +m[4] * 60 + +m[5] : 12 * 60 }; };
    const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
    const out = new Map(); let bad = 0;
    table.slice(1).forEach((r) => {
      if (!r || r.every((x) => x == null || x === '')) return;
      const a = clean(r[iN]), b = iL >= 0 ? clean(r[iL]) : '', phone = normPhone(r[iP]);
      const name = !b || b.toLowerCase() === a.toLowerCase() ? a : a ? `${a} ${b}` : b;
      if (!phone || !name) { bad++; return; }
      const bd = iB >= 0 ? dmy(r[iB]) : null, cr = iC >= 0 ? dmy(r[iC]) : null;
      if (!out.has(phone)) out.set(phone, { name, phone, birthday: bd ? bd.day : null, created_at: cr ? kDate(cr.day, cr.min).toISOString() : undefined });
    });
    return { list: [...out.values()], bad };
  }
  /* експорт клієнтів у Excel: хто був у салоні за період, від найранішої дати; або вся база */
  function exportSheet(rows, flt = null) {   // flt — поточний фільтр / пошук списку клієнтів
    const t = today(), mon = addDays(t, 1 - isoDow(t)), m1 = t.slice(0, 8) + '01';
    const pm = (() => { const [y, m] = t.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return d.toISOString().slice(0, 10); })();
    const P = { week: ['Цей тиждень', mon, t], month: ['Цей місяць', m1, t], prev: ['Минулий місяць', pm, addDays(m1, -1)], custom: ['Свій період'], all: ['Уся база'] };
    let cur = 'month';
    const s = sheet({ title: 'Експорт клієнтів у Excel', body: `
      <div class="chips mb">${Object.entries(P).map(([k, [n]]) => `<button class="chip ${k === cur ? 'on' : ''}" data-xp="${k}" title="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="two"><div><label class="lb" for="xp-f">Від</label><input class="inp" id="xp-f" type="date" value="${m1}"></div><div><label class="lb" for="xp-t">До</label><input class="inp" id="xp-t" type="date" value="${t}"></div></div>
      <div class="hint" id="xp-h"></div>
      ${flt ? `<label class="check mt" title="Взяти лише клієнток, які зараз видно у списку"><input type="checkbox" id="xp-flt" checked> Лише з поточного фільтра: <b>${esc(flt.label)}</b> (${flt.ids.size})</label>` : ''}`,
      foot: `<button class="btn" data-x2 title="Закрити">Скасувати</button><button class="btn pri" id="xp-go" title="Завантажити файл Excel">⬇ Завантажити Excel</button>` });
    const f = $('#xp-f', s.el), to = $('#xp-t', s.el), h = $('#xp-h', s.el);
    const hint = () => { h.innerHTML = cur === 'all' ? 'Усі клієнти бази, від найдавнішого останнього візиту до найсвіжішого (ті, хто ще не був, — у кінці).'
      : 'Клієнти, які були в салоні за період (завершені візити), від найранішої дати: спочатку ті, хто був першого дня, потім наступного… Якщо клієнтка була кілька разів — кожен візит окремим рядком.';
      f.disabled = to.disabled = cur === 'all'; };
    $$('[data-xp]', s.el).forEach((b) => (b.onclick = () => { cur = b.dataset.xp; $$('[data-xp]', s.el).forEach((x) => x.classList.toggle('on', x === b));
      if (P[cur][1]) { f.value = P[cur][1]; to.value = P[cur][2]; } hint(); }));
    [f, to].forEach((i) => (i.oninput = () => { if (cur !== 'all') { cur = 'custom'; $$('[data-xp]', s.el).forEach((x) => x.classList.toggle('on', x.dataset.xp === 'custom')); } }));
    hint();
    $('#xp-go', s.el).onclick = (e) => busy(e.currentTarget, async () => {
      const from = f.value, till = to.value;
      if (cur !== 'all' && (!from || !till || from > till)) return toast('Перевірте дати періоду', 'bad');
      await loadXlsx();
      const useF = flt && $('#xp-flt', s.el)?.checked;
      const clMap = Object.fromEntries(rows.filter((c) => !c.demo && (!useF || flt.ids.has(c.id))).map((c) => [c.id, c]));
      const D = (iso) => { if (!iso) return ''; const p = kParts(new Date(iso)); const [y, m, d] = p.day.split('-').map(Number); return { xd: Date.UTC(y, m - 1, d, Math.floor(p.min / 60), p.min % 60) / 864e5 + 25569 }; };
      const ig = (c) => igUrl(c.instagram) || '';
      let head, data, name;
      if (cur === 'all') {
        const list = Object.values(clMap).sort((a, b) => (a.last_visit ? 0 : 1) - (b.last_visit ? 0 : 1) || (a.last_visit || '').localeCompare(b.last_visit || '') || a.name.localeCompare(b.name, 'uk'));
        head = ['ПІБ', 'Телефон', 'Instagram', 'Останній візит', 'Візитів усього', 'Наступний запис', 'Нотатки'];
        data = list.map((c) => [c.name, fmtPhone(c.phone), ig(c), D(c.last_visit), c.visits || 0, D(c.next_visit), c.note || '']);
        name = `NaNa клієнти — ${useF ? flt.label : 'уся база'} ${t}.xlsx`.replace(/[\\/:*?"<>|«»]/g, '');
      } else {
        let ap = [], i = 0; const [fa, ta] = [kDate(from, 0).toISOString(), kDate(addDays(till, 1), 0).toISOString()];
        for (;;) { const { data: d, error } = await sb.from('appointments').select('client_id,starts_at,service_id,staff_id,visit_id,payments(amount)').eq('status', 'done').eq('demo', false)
            .gte('starts_at', fa).lt('starts_at', ta).order('starts_at').range(i, i + 999);
          if (error) throw error; ap = ap.concat(d); if (d.length < 1000) break; i += 1000; }
        // один рядок = клієнтка в один день (усі послуги того дня разом)
        const G = new Map();
        ap.forEach((a) => { const k = a.client_id + '|' + dayOf(a.starts_at); if (!G.has(k)) G.set(k, { c: a.client_id, at: a.starts_at, sv: [], ms: new Set(), sum: 0 });
          const g = G.get(k); g.sv.push(svcById(a.service_id)?.name || ''); g.ms.add(byId_(a.staff_id)); g.sum += +(Array.isArray(a.payments) ? a.payments[0]?.amount : a.payments?.amount) || 0; });
        head = ['Дата візиту', 'ПІБ', 'Телефон', 'Instagram', 'Послуги', 'Майстер', 'Сума, ₴', 'Останній візит', 'Візитів усього'];
        data = [...G.values()].filter((g) => clMap[g.c]).sort((a, b) => a.at.localeCompare(b.at)).map((g) => { const c = clMap[g.c];
          return [D(g.at), c.name, fmtPhone(c.phone), ig(c), g.sv.join(', '), [...g.ms].filter(Boolean).join(', '), g.sum, D(c.last_visit), c.visits || 0]; });
        name = `NaNa клієнти ${useF ? flt.label + ' ' : ''}${from.split('-').reverse().join('.')}–${till.split('-').reverse().join('.')}.xlsx`.replace(/[\\/:*?"<>|«»]/g, '');
      }
      if (!data.length) return toast('За цей період візитів не знайдено', 'bad');
      const ws = XLSX.utils.aoa_to_sheet([head, ...data.map((r) => r.map((v) => (v && v.xd ? null : v)))]);
      const dateCols = head.map((x, j) => (/Дата|візит$|запис$/i.test(x) && !/Візитів/.test(x) ? j : -1)).filter((j) => j >= 0);
      for (let r = 1; r <= data.length; r++) {
        dateCols.forEach((j) => { const v = data[r - 1][j]; if (v && v.xd) ws[XLSX.utils.encode_cell({ r, c: j })] = { t: 'n', v: v.xd, z: j === 0 && cur !== 'all' ? 'dd.mm.yyyy hh:mm' : 'dd.mm.yyyy' }; });
        const igc = head.indexOf('Instagram'), a = XLSX.utils.encode_cell({ r, c: igc }); if (ws[a] && ws[a].v) ws[a].l = { Target: ws[a].v };
      }
      ws['!cols'] = head.map((x) => ({ wch: { 'ПІБ': 26, 'Телефон': 18, 'Instagram': 34, 'Послуги': 44, 'Нотатки': 40, 'Майстер': 16, 'Дата візиту': 17 }[x] || 15 }));
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.length, c: head.length - 1 } }) };
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Клієнти');
      XLSX.writeFile(wb, name);
      toast(`Завантажено: ${data.length} ${plural(data.length, 'рядок', 'рядки', 'рядків')}`); s.close();
    });
  }
  const byId_ = (id) => byId(id)?.first_name || '';
  function importSheet(existing) {
    const have = new Set(existing.map((c) => c.phone));
    const s = sheet({ title: 'Імпорт клієнтів', body: `<p class="mut sm" style="margin:0 0 12px">Оберіть таблицю Excel (.xlsx) або CSV. Потрібні колонки «Імʼя» і «Телефон». Також беруться «Прізвище», «День народження» і «Дата створення», якщо вони є. Підходить експорт клієнтів з EasyWeek.</p>
      <input type="file" class="inp" id="im-f" accept=".xlsx,.xls,.csv"><div id="im-r" class="mt"></div>` });
    let ready = [];
    $('#im-f', s.el).onchange = async (e) => {
      const f = e.target.files[0], box = $('#im-r', s.el); if (!f) return;
      box.innerHTML = '<div class="spin"></div>';
      try {
        await loadXlsx();
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        const r = parseClients(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }));
        if (r.err) { box.innerHTML = `<div class="hint" style="color:var(--bad)">${esc(r.err)}</div>`; return; }
        ready = r.list.filter((c) => !have.has(c.phone)); const dup = r.list.length - ready.length;
        box.innerHTML = `<div class="card" style="padding:12px 14px"><b>Нових клієнтів: ${ready.length}</b>
          <div class="sm mut">${dup ? `Уже є в системі (той самий телефон), їх не чіпаю: ${dup}<br>` : ''}${r.bad ? `Без телефону або імені, пропущено: ${r.bad}<br>` : ''}Записи й візити з файлу не переносяться, лише картки клієнтів.</div></div>
          ${ready.length ? `<div class="sm mut mt">Приклад:</div>${ready.slice(0, 5).map((c) => `<div class="list-row"><div class="grow"><div class="nm ell">${esc(c.name)}</div><div class="sub">${esc(fmtPhone(c.phone))}${c.birthday ? ' · 🎂 ' + esc(fmtDay(c.birthday, { day: 'numeric', month: 'long', year: 'numeric' })) : ''}</div></div></div>`).join('')}
          <button class="btn pri wide mt" id="im-go">Додати ${ready.length} ${plural(ready.length, 'клієнта', 'клієнтів', 'клієнтів')}</button>` : ''}`;
        const go = $('#im-go', s.el); if (go) go.onclick = () => busy(go, async () => {
          let done = 0;
          for (let i = 0; i < ready.length; i += 400) {
            const { error } = await sb.from('clients').upsert(ready.slice(i, i + 400), { onConflict: 'phone', ignoreDuplicates: true });
            if (error) { toast(`Додано ${done}. Помилка: ${errMsg(error)}`, 'bad', 6000); return; }
            done += Math.min(400, ready.length - i); go.textContent = `Додаю… ${done} з ${ready.length}`;
          }
          S.clientsCache = null; s.close(); toast(`Додано ${done} ${plural(done, 'клієнта', 'клієнтів', 'клієнтів')}`); refresh();
        });
      } catch (x) { box.innerHTML = `<div class="hint" style="color:var(--bad)">${esc(errMsg(x))}</div>`; }
    };
  }
  async function clientSheet(id) {
    const s = sheet({ title: 'Клієнт', wide: true, body: '<div class="spin"></div>' });
    const [{ data: c, error }, { data: hist }] = await Promise.all([
      sb.from('clients').select('*').eq('id', id).single(),
      sb.from('appointments').select('id,starts_at,ends_at,status,price,staff_id,service_id,note,payments(amount,method)' + (photoOn() ? ',photo_skip' : '')).eq('client_id', id).order('starts_at', { ascending: false }).limit(100)]);
    if (error) { s.el.querySelector('.sh-b').innerHTML = `<div class="empty">${esc(errMsg(error))}</div>`; return; }
    (hist || []).forEach((x) => { if (Array.isArray(x.payments)) x.payments = x.payments[0] || null; });
    const done = hist.filter((x) => x.status === 'done'), spent = done.reduce((a, x) => a + +(x.payments?.amount || 0), 0);
    const next = hist.filter((x) => x.status === 'booked' && Date.parse(x.starts_at) > nowMs()).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    const last = done[0], visits = new Set(done.map((x) => dayOf(x.starts_at))).size;   // кілька послуг за один день — один візит
    const fav = Object.entries(done.reduce((m, x) => ((m[x.service_id] = (m[x.service_id] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0];
    $('.sh-h h2', s.el).textContent = c.name;
    $('.sh-b', s.el).innerHTML = `${contactLinks(c)}
      <div class="kpis mt" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))">
        <div class="kpi"><div class="l">Візитів</div><div class="v">${visits}</div></div>
        ${seesMoney() ? `<div class="kpi"><div class="l">Витратив(ла)</div><div class="v">${money(spent)}</div></div><div class="kpi"><div class="l">Середній чек</div><div class="v">${money(visits ? spent / visits : 0)}</div></div>` : ''}
        <div class="kpi"><div class="l">Останній візит</div><div class="v" style="font-size:17px">${last ? esc(relDay(dayOf(last.starts_at))) : '—'}</div>${last ? `<div class="d mut">${daysBetween(dayOf(last.starts_at), today())} дн. тому</div>` : ''}</div>
        <div class="kpi"><div class="l">Скасувань / неявок</div><div class="v">${hist.filter((x) => x.status === 'cancel').length} / ${hist.filter((x) => x.status === 'noshow').length}</div></div></div>
      ${fav ? `<div class="hint mt">💛 Улюблена послуга: <b>${esc(svcById(fav[0])?.name || '')}</b> (${fav[1]} р.)</div>` : ''}
      ${!next && last && daysBetween(dayOf(last.starts_at), today()) >= S.settings.stale_days ? `<div class="hint row wrap" style="gap:8px">⏳ Не було ${daysBetween(dayOf(last.starts_at), today())} днів і немає запису<button class="btn sm" id="c-inv" title="Готовий текст запрошення для Viber, Telegram або SMS">${IC.bell} Нагадати</button></div>` : ''}
      ${next ? `<div class="hint row wrap" style="gap:8px">📅 Наступний запис: <b>${esc(relDay(dayOf(next.starts_at)))}, ${fmtT(next.starts_at)}</b><button class="btn sm" id="c-rem" title="Готовий текст нагадування для Viber, Telegram або SMS">${IC.bell} Нагадати</button></div>` : ''}
      <div class="sect"><h3>Дані клієнта</h3>
        <div class="two"><div><label class="lb" for="c-n">Імʼя <span class="req">*</span></label><input class="inp" id="c-n" value="${esc(splitName(c.name)[0])}" autocomplete="off"></div><div><label class="lb" for="c-ln">Прізвище</label><input class="inp" id="c-ln" value="${esc(splitName(c.name)[1])}" autocomplete="off"></div></div>
        <div class="two"><div><label class="lb" for="c-p">Телефон</label><input class="inp" id="c-p" type="tel" value="${esc(c.phone)}"></div><div><label class="lb" for="c-b">День народження</label><input class="inp" id="c-b" type="date" value="${c.birthday || ''}"></div></div><div id="c-dup"></div>
        <label class="lb">Зручний звʼязок</label><div class="chips" id="c-c">${Object.entries(CONTACTS).map(([k, [n]]) => `<button class="chip ${c.contact === k ? 'on' : ''}" data-cc="${k}" title="Клієнту зручно: ${n}">${n}</button>`).join('')}</div>
        <div id="c-igw" class="${c.contact === 'instagram' || c.instagram ? '' : 'hide'}"><label class="lb" for="c-ig">Посилання на Instagram</label><div class="row" style="gap:8px;flex-wrap:nowrap">
          <input class="inp" id="c-ig" style="flex:1;min-width:0" value="${esc(igUrl(c.instagram).slice(8))}" placeholder="Вставте посилання або @нікнейм" autocomplete="off">
          <button class="btn nw" id="c-igp" type="button" title="Вставити скопійоване посилання на Instagram">📋<span>Вставити</span></button>
          <a class="btn nw" id="c-igo" target="_blank" rel="noopener" href="${esc(igUrl(c.instagram) || '#')}" title="Відкрити профіль клієнта в Instagram" style="${igUrl(c.instagram) ? '' : 'opacity:.4;pointer-events:none'}">${IC.ig}<span>Відкрити</span></a></div>
          <div class="hint" id="c-igh"></div></div>
        <label class="lb" for="c-no">Нотатки</label><textarea class="inp" id="c-no" rows="2" placeholder="Вподобання">${esc(c.note || '')}</textarea>
        <button class="btn pri mt" id="c-save" title="Зберегти дані клієнта">Зберегти</button></div>
      <div class="sect">${photoOn() ? `<div class="h-tabs" role="tablist"><button type="button" class="on" data-ht="h" title="Усі записи клієнтки">Історія (${hist.length})</button><button type="button" data-ht="p" title="Фото до і після — по візитах">📷 Фотозвітність <span id="c-phn"></span></button></div>` : `<h3>Історія (${hist.length})</h3>`}<div id="c-ph" class="hide"></div><div id="c-hl">${hist.map((x) => `<div class="list-row" style="cursor:default"><div class="grow"><div class="nm sm">${esc(svcById(x.service_id)?.name || '')} <span class="pill ${x.status}">${STATUS[x.status]}</span></div>
        <div class="sub">${esc(fmtDay(dayOf(x.starts_at), { day: 'numeric', month: 'short', year: 'numeric' }))}, ${fmtT(x.starts_at)} · ${esc(byId(x.staff_id)?.first_name || '')}${x.note ? ' · ' + esc(x.note) : ''}</div></div>
        <div class="b sm nw">${x.payments ? money(x.payments.amount) : x.status === 'booked' ? money(x.price) : ''}</div></div>`).join('') || '<div class="mut">Ще не було записів</div>'}</div></div>`;
    if (photoOn()) { phHistory($('#c-ph', s.el), c, hist, (n) => { const e = $('#c-phn', s.el); if (e) e.textContent = `(${n})`; });
      $$('[data-ht]', s.el).forEach((b) => (b.onclick = () => { $$('[data-ht]', s.el).forEach((x) => x.classList.toggle('on', x === b)); $('#c-ph', s.el).classList.toggle('hide', b.dataset.ht !== 'p'); $('#c-hl', s.el).classList.toggle('hide', b.dataset.ht !== 'h'); })); }
    s.el.querySelector('.sh-f')?.remove();
    s.el.insertAdjacentHTML('beforeend', `<div class="sh-f"><button class="btn pri" id="c-book" title="Створити новий запис для цього клієнта">${IC.plus} Записати</button></div>`);
    phoneDupWatch($('#c-p', s.el), $('#c-dup', s.el), { exceptId: c.id, label: 'Відкрити картку', onPick: (x) => clientSheet(x.id) });
    let contact = c.contact;
    $$('[data-cc]', s.el).forEach((b) => (b.onclick = () => { contact = b.dataset.cc; $$('[data-cc]', s.el).forEach((x) => x.classList.toggle('on', x === b));
      const show = contact === 'instagram' || !!$('#c-ig', s.el).value.trim(); $('#c-igw', s.el).classList.toggle('hide', !show);
      if (contact === 'instagram' && !$('#c-ig', s.el).value.trim()) $('#c-ig', s.el).focus(); }));
    const igIn = $('#c-ig', s.el), igGo = $('#c-igo', s.el), igH = $('#c-igh', s.el);
    // підказка під полем: нікнейм, що не так з посиланням, і чи не записано цей Instagram в іншої клієнтки
    const igWhy = (v) => { const t = v.replace(/^https?:\/\/(www\.)?/i, '');
      if (/instagram\.com\/(p|reel|reels|stories|explore)\//i.test(t)) return 'Це посилання на допис чи сторіз, а не на профіль. Відкрийте профіль клієнтки й скопіюйте його посилання.';
      const n = (t.match(/instagram\.com\/(?:_u\/)?([^/?#]+)/i) || [, t])[1].replace(/^@/, '');
      if (/\s/.test(n)) return 'У нікнеймі не буває пробілів.';
      if (/[^A-Za-z0-9._]/.test(n)) return 'Нікнейм Instagram — лише латинські літери, цифри, крапка й «_».';
      if (n.length > 30) return 'Задовгий нікнейм — у Instagram до 30 символів.';
      return 'Не схоже на посилання Instagram.'; };
    let igT = null;
    const igSync = () => { const v = igIn.value.trim(), u = igUrl(v), nick = igNick(v); igGo.href = u || '#'; igGo.style.opacity = u ? '' : '.4'; igGo.style.pointerEvents = u ? '' : 'none';
      igH.className = 'hint'; clearTimeout(igT);
      if (!v) { igH.textContent = ''; return; }
      if (!u) { igH.textContent = igWhy(v); igH.classList.add('bad-t'); return; }
      igH.innerHTML = `<span class="ok-t">✓ @${esc(nick)}</span> — натисніть ${IC.ig.replace('<svg', '<svg width="13" height="13" style="vertical-align:-2px"')}, щоб перевірити профіль`;
      igT = setTimeout(async () => {   // той самий Instagram в іншої клієнтки?
        const { data } = await sb.from('clients').select('id, name').ilike('instagram', nick).neq('id', c.id).limit(1);
        if (data?.[0] && igNick(igIn.value) === nick) igH.insertAdjacentHTML('beforeend', `<div class="warn-t">⚠️ Цей Instagram уже записаний у клієнтки «${esc(data[0].name)}» — можливо, це та сама людина (тоді «Обʼєднати з іншим клієнтом»).</div>`);
      }, 500); };
    const igNorm = () => { const u = igUrl(igIn.value); if (u) igIn.value = u.slice(8); igSync(); };
    igIn.oninput = igSync; igIn.onblur = igNorm; igIn.addEventListener('paste', () => setTimeout(igNorm, 0));
    igSync();
    $('#c-igp', s.el).onclick = async () => {   // «Вставити»: з буфера обміну одним натиском (телефон може спитати дозвіл)
      try { const t = (await navigator.clipboard.readText()).trim(); if (!t) throw 0;
        igIn.value = t; igNorm(); igIn.dispatchEvent(new Event('input', { bubbles: true }));
        if (!igUrl(t)) toast('У буфері не посилання на Instagram — скопіюйте посилання на профіль', 'bad', 4500);
      } catch (e) { igIn.focus(); toast('Не вдалося вставити автоматично — натисніть на поле й утримуйте → «Вставити»', 'bad', 5000); } };
    // є незбережені зміни → кнопка «Зберегти зміни» пульсує, щоб її не шукати
    const csb = $('#c-save', s.el), cw = watchDirty(csb.closest('.card') || s.el, csb, { sheet: s }), dirty = () => cw.reset();
    csb.onclick = async (e) => { if (await busy(e.currentTarget, async () => {
      const fn = $('#c-n', s.el).value.trim(), ln = $('#c-ln', s.el).value.trim(), phone = normPhone($('#c-p', s.el).value), name = joinName(fn, ln);
      $('#c-n', s.el).classList.toggle('err', fn.length < 2);
      if (fn.length < 2) return toast('Вкажіть імʼя клієнта', 'bad');
      if (!phone) return toast('Перевірте телефон', 'bad');
      if ($('#c-ig', s.el).value.trim() && !igNick($('#c-ig', s.el).value)) return toast('Перевірте посилання на Instagram', 'bad');
      const { error } = await sb.from('clients').update({ name, phone, contact, instagram: igNick($('#c-ig', s.el).value) || null, birthday: $('#c-b', s.el).value || null, note: $('#c-no', s.el).value.trim() || null }).eq('id', id);
      if (error) return toast(/duplicate|unique/i.test(error.message) ? 'Клієнт з таким телефоном уже є' : errMsg(error), 'bad');
      toast('Збережено'); S.clientsCache = null; $('.sh-h h2', s.el).textContent = name; return true;
    })) dirty(false); };
    $('#c-book', s.el).onclick = () => { s.close(); newAppt({ client: c, mid: isBoss() ? null : S.me.id }); };
    const rb = $('#c-rem', s.el); if (rb) rb.onclick = () => remindSheet(next.id, c);
    const ib = $('#c-inv', s.el); if (ib) ib.onclick = () => inviteSheet({ ...c, last_visit: last.starts_at });
    if (isBoss() && (await mergeOk()) && s.ov.isConnected) {
      $('#c-save', s.el).insertAdjacentHTML('afterend', `<button class="btn mt" id="c-merge" title="Якщо це та сама людина, що й в іншій картці — зібрати все в одну" style="margin-left:8px">⇄ Обʼєднати з іншим клієнтом</button>`);
      $('#c-merge', s.el).onclick = () => mergeSheet(c, s);
    }
  }

  /* ================= нагадування клієнту ================= */
  async function remindSheet(apptId, c, confirm = false) {   // confirm — одразу після запису: «Ви записані…» + посилання на бота
    const s = sheet({ title: confirm ? 'Надіслати клієнтці підтвердження' : 'Нагадати про візит', body: '<div class="spin"></div>' });
    const body = $('.sh-b', s.el);
    const { data: a0, error } = await sb.from('appointments').select('visit_id, client_id, starts_at, clients(id,name,phone,contact,instagram,tg_chat_id)').eq('id', apptId).single();
    if (error) { body.innerHTML = `<div class="empty">${esc(errMsg(error))}</div>`; return; }
    if (a0.clients) c = { ...c, ...a0.clients, tg_chat_id: confirm ? null : a0.clients.tg_chat_id };
    // усі записи цієї клієнтки на цей день — і до інших майстрів — в одному повідомленні
    const d0 = dayOf(a0.starts_at);
    const [{ data: list }, { data: v }] = await Promise.all([
      sb.from('appointments').select('starts_at,service_id,staff_id').eq('client_id', a0.client_id).eq('status', 'booked')
        .gte('starts_at', kDate(d0, 0).toISOString()).lt('starts_at', kDate(addDays(d0, 1), 0).toISOString()).order('starts_at'),
      sb.from('visits').select('token').eq('id', a0.visit_id).single()]);
    if (!list?.length) { body.innerHTML = '<div class="empty">Немає майбутніх записів для нагадування</div>'; return; }
    const set = S.settings, t0 = list[0].starts_at, nm = String(c.name || '').trim().split(/\s+/)[0];
    const site = String(set.site_url || location.origin + location.pathname).replace(/#.*$/, '');
    const bot = set.tg_bot && !c.tg_chat_id && v?.token ? `https://t.me/${set.tg_bot}?start=v_${v.token}` : '';
    const txt = [`Вітаємо${nm ? ', ' + nm : ''}! 💛`, confirm ? `Ви записані в ${set.salon_name || 'NaNa studio'}:` : `Нагадуємо про ваш запис у ${set.salon_name || 'NaNa studio'}:`,
      `📅 ${fmtDay(dayOf(t0), { weekday: 'long', day: 'numeric', month: 'long' })} о ${fmtT(t0)}`,
      ...list.map((x) => `• ${list.length > 1 ? fmtT(x.starts_at) + ' ' : ''}${svcById(x.service_id)?.name || ''} — майстер ${byId(x.staff_id)?.first_name || ''}`),
      set.address ? `📍 ${set.address}` : '',
      bot ? `\n🔔 Підтвердіть запис у Telegram — бот нагадає про візит за добу (натисніть «Почати»): ${bot}` : '',
      v?.token ? `Переглянути, перенести чи скасувати: ${site}#/v/${v.token}` : '',
      confirm ? '' : 'Якщо плани змінились — напишіть нам, будь ласка.'].filter(Boolean).join('\n');
    msgBox(s, c, txt, 9, 'Текст можна змінити. Натисніть месенджер — текст скопіюється й відкриється чат клієнта, залишиться лише вставити. Клієнти, які підключили Telegram-бота салону, отримують нагадування й автоматично.');
  }
  // текст + кнопки Viber / Telegram / SMS / Instagram: копіює текст і відкриває чат клієнта
  function msgBox(s, c, txt, rows, hint, onSent = () => {}) {
    const body = $('.sh-b', s.el);
    const p = String(c.phone || '').replace(/[^\d+]/g, ''), pref = c.contact === 'call' ? 'sms' : c.contact;
    const B = [['viber', `${IC.vb} Viber`], ['telegram', `${IC.tg} Telegram`], ['sms', '💬 SMS'], ...(igNick(c.instagram) ? [['instagram', `${IC.ig} Директ`]] : []), ['copy', '📋 Лише скопіювати']];
    body.innerHTML = `<div class="sm mb"><b>${esc(c.name || '')}</b> · ${esc(fmtPhone(c.phone))}</div>
      <textarea class="inp" id="rm-t" rows="${rows}">${esc(txt)}</textarea>
      <div class="hint">${hint}</div>
      <div class="contact-btns">${B.map(([k, n]) => `<button class="btn sm ${k === pref ? 'pri' : ''}" data-rm="${k}" title="${k === 'copy' ? 'Скопіювати текст' : k === 'instagram' ? 'Скопіювати текст і відкрити директ Instagram @' + igNick(c.instagram) : 'Скопіювати текст і відкрити ' + k}${k === pref ? ' — клієнту так зручніше' : ''}">${n}</button>`).join('')}</div>`;
    $$('[data-rm]', s.el).forEach((b) => (b.onclick = async () => {
      const k = b.dataset.rm, text = $('#rm-t', s.el).value;
      let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { /* без доступу до буфера */ }
      onSent(k);
      if (k === 'sms') { location.href = `sms:${p}?&body=${encodeURIComponent(text)}`; return; }
      if (k === 'copy') return toast(ok ? 'Текст скопійовано' : 'Не вдалося скопіювати — виділіть текст вручну', ok ? '' : 'bad');
      const url = { viber: `viber://chat?number=${encodeURIComponent(p)}`, telegram: `https://t.me/${p}`, instagram: igDm(c.instagram) }[k];
      toast(ok ? 'Текст скопійовано — вставте його в чат' : 'Скопіюйте текст вручну', ok ? '' : 'bad', 4000);
      if (k === 'viber') location.href = url; else window.open(url, '_blank', 'noopener');
    }));
  }

  /* ================= запросити знову (застарілі клієнти) ================= */
  async function inviteSheet(c) {
    const s = sheet({ title: 'Запросити знову', body: '<div class="spin"></div>' });
    const { data: hist } = await sb.from('appointments').select('starts_at,service_id,staff_id').eq('client_id', c.id).eq('status', 'done').order('starts_at', { ascending: false }).limit(50);
    if (!s.ov.isConnected) return;
    const done = hist || [], top = (key) => Object.entries(done.reduce((m, x) => ((m[x[key]] = (m[x[key]] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
    const fav = svcById(top('service_id')), mst = byId(top('staff_id')), last = done[0]?.starts_at || c.last_visit;
    const set = S.settings, nm = String(c.name || '').trim().split(/\s+/)[0];
    const site = String(set.site_url || location.origin + location.pathname).replace(/#.*$/, '');
    const days = last ? daysBetween(dayOf(last), today()) : 0;
    const txt = [`Вітаємо${nm ? ', ' + nm : ''}! 💛`,
      `Давно не бачились у ${set.salon_name || 'NaNa studio'}${days >= 60 ? ` — минуло вже ${days >= 90 ? Math.floor(days / 30) + ' ' + plural(Math.floor(days / 30), 'місяць', 'місяці', 'місяців') : days + ' днів'}` : ''}. Ми скучили!`,
      fav ? `Можемо записати вас на «${fav.name}»${mst?.first_name ? ` (майстер — ${mst.first_name})` : ''} у зручний для вас час.` : 'Будемо раді бачити вас знову — підберемо зручний час.',
      `Записатися онлайн: ${site}`,
      'Або просто напишіть у відповідь, коли вам зручно 😊'].join('\n');
    msgBox(s, c, txt, 7, `Останній візит: <b>${last ? esc(fmtDay(dayOf(last), { day: 'numeric', month: 'long', year: 'numeric' })) : '—'}</b>${fav ? ` · улюблена послуга: <b>${esc(fav.name)}</b>` : ''}. Текст можна змінити. Натисніть месенджер — текст скопіюється й відкриється чат клієнта, залишиться лише вставити.`);
  }

  /* ================= обʼєднання дублів ================= */
  async function mergeOk() {   // кнопка зʼявляється, лише коли в базі є функція client_merge
    if (S.mergeOk == null) { const { error } = await sb.rpc('client_merge', { p_from: null, p_to: null });
      S.mergeOk = !(error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''))); }
    return S.mergeOk;
  }
  function mergeSheet(c, cardSheet) {
    const s = sheet({ title: 'Обʼєднати клієнтів', body: `<div class="hint mb">Знайдіть іншу картку тієї ж людини, що й <b>${esc(c.name)}</b> (${esc(fmtPhone(c.phone))}).</div>
      <div class="search">${IC.search}<input class="inp" id="mg-q" placeholder="Пошук: імʼя, телефон або Instagram" autocomplete="off" autofocus></div><div id="mg-sg"></div>` });
    const q = $('#mg-q', s.el), sg = $('#mg-sg', s.el); let tmr;
    q.oninput = () => { clearTimeout(tmr); tmr = setTimeout(async () => {
      const v = q.value.trim().replace(/[,()*%\\"]/g, ' ').trim(), digits = v.replace(/\D/g, ''), vi = igNick(v) || v.replace(/^@/, '');
      if (v.length < 2) { sg.innerHTML = ''; return; }
      let rq = sb.from('clients').select('id,name,phone,contact,instagram').neq('id', c.id).limit(8);
      rq = digits.length >= 3 && !/[a-z]/i.test(v) ? rq.ilike('phone', '%' + digits + '%') : rq.or(`name.ilike.*${v}*,instagram.ilike.*${vi}*`);
      const { data } = await rq;
      sg.innerHTML = `<div class="sugg">${(data || []).map((x) => `<div data-mg="${x.id}" title="Обрати цю картку"><b>${esc(x.name)}</b> <span class="mut sm">${esc(fmtPhone(x.phone))}${x.instagram ? ' · @' + esc(x.instagram) : ''}</span></div>`).join('') || '<div class="mut" style="cursor:default">Нікого не знайдено</div>'}</div>`;
      $$('[data-mg]', sg).forEach((d) => (d.onclick = () => pick(data.find((x) => x.id === d.dataset.mg))));
    }, 220); };
    const cnt = async (id) => (await sb.from('appointments').select('id', { count: 'exact', head: true }).eq('client_id', id).eq('status', 'done')).count || 0;
    async function pick(x) {
      const [n1, n2] = await Promise.all([cnt(c.id), cnt(x.id)]);
      let keep = n2 > n1 ? x.id : c.id;
      const row = (y, n) => `<label class="list-row" style="margin:0 0 8px"><input type="radio" name="mg-k" value="${y.id}" ${y.id === keep ? 'checked' : ''} style="accent-color:var(--gr)"><div class="grow"><div class="nm">${esc(y.name)}</div><div class="sub">${esc(fmtPhone(y.phone))} · ${n} ${plural(n, 'візит', 'візити', 'візитів')}</div></div></label>`;
      const draw = () => { const drop = keep === c.id ? x : c, kp = keep === c.id ? c : x;
        $('.sh-b', s.el).innerHTML = `<div class="b mb">Яку картку залишити?</div>${row(c, n1)}${row(x, n2)}
          <div class="dup" style="display:block">Усі візити, записи й оплати з картки «${esc(drop.name)}» перейдуть у «${esc(kp.name)}». Її номер і нотатки допишуться в нотатки, а сама картка зникне. <b>Це не можна скасувати.</b></div>`;
        $$('[name="mg-k"]', s.el).forEach((r) => (r.onchange = () => { keep = r.value; draw(); })); };
      draw();
      s.el.insertAdjacentHTML('beforeend', `<div class="sh-f"><button class="btn" id="mg-back" title="Обрати іншу картку">Назад</button><button class="btn red" id="mg-ok" title="Обʼєднати дві картки в одну">Обʼєднати</button></div>`);
      $('#mg-back', s.el).onclick = () => { s.close(); mergeSheet(c, cardSheet); };
      $('#mg-ok', s.el).onclick = (e) => busy(e.currentTarget, async () => {
        const from = keep === c.id ? x.id : c.id;
        const { error } = await sb.rpc('client_merge', { p_from: from, p_to: keep });
        if (error) return toast(errMsg(error), 'bad', 5000);
        S.clientsCache = null; s.close(); cardSheet?.close(); toast('Клієнтів обʼєднано'); clientSheet(keep);
        if (location.hash.startsWith('#/staff/clients')) open('clients');
      });
    }
  }

  return { open, quick, pwLink, S, taskBadge, phMiss, phNeed, phKey, phSign, photoBox, isBoss, isOwner, seesMoney, masters, byId, svcById, msOf, payPct, reload, newAppt, clientSheet, loginPage, dayData, hoursFor };
})();
