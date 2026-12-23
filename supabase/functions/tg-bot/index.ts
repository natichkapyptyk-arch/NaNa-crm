// Telegram-бот NaNa studio: сповіщення персоналу, нагадування клієнтам.
// Токен бота — секрет TELEGRAM_BOT_TOKEN (або TG_BOT_TOKEN) у Supabase (у репозиторій не додавати).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import * as XLSX from 'npm:xlsx@0.18.5';

const TOKEN = (Deno.env.get('TG_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim().replace(/^bot/i, '').replace(/^['"]|['"]$/g, '');
const SB_URL = 'https://arkwtpihdaqnwhdcjpqf.supabase.co';
const db = createClient(Deno.env.get('SUPABASE_URL') ?? SB_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const API = `https://api.telegram.org/bot${TOKEN}`;
const TZ = 'Europe/Kyiv';
// Instagram клієнта → лише нік (з «@nick», «instagram.com/nick?igsh=…» тощо); посилання веде в Instagram, а не на Telegram-нік
const igNick = (v: unknown) => { let x = String(v ?? '').trim(); const m = x.match(/instagram\.com\/([^/?#\s]+)/i); if (m) x = m[1];
  x = x.replace(/^@+/, '').replace(/[/?#].*$/, ''); return /^[A-Za-z0-9._]{1,30}$/.test(x) ? x : ''; };
const CONTACT: Record<string, string> = { telegram: 'Telegram', viber: 'Viber', call: 'дзвінок', instagram: 'Instagram' };

async function tg(method: string, body: Record<string, unknown> = {}) {
  const r = await fetch(`${API}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return await r.json();
}
type Btn = { text: string; url?: string; callback_data?: string };
// запасна адреса сайту (GitHub Pages) — для працівниць, у яких мобільний оператор не знаходить основну адресу:
// перемикач «Посилання з бота — на запасну адресу» у картці співробітника (staff.notify.alt). Міняються лише посилання в панель (#/staff)
const ALT_SITE = 'https://natichkapyptyk-arch.github.io/NaNa-crm/';
const toAlt = (t: string) => t.replace(/https:\/\/[^\s"'<>#]+#\/staff/g, ALT_SITE + '#/staff');
async function wantsAlt(chat_id: number) {
  try {
    const { data } = await db.from('staff').select('notify').eq('tg_chat_id', chat_id).eq('is_active', true);
    return (data ?? []).some((x: any) => x.notify?.alt === true);
  } catch (_) { return false; }   // не вдалося дізнатись — надсилаємо з основною адресою
}
async function send(chat_id: number, text: string, buttons?: Btn[][]) {
  if ((text + JSON.stringify(buttons ?? [])).includes('#/staff') && await wantsAlt(chat_id)) {
    text = toAlt(text);
    buttons = buttons?.map((r) => r.map((b) => (b.url ? { ...b, url: toAlt(b.url) } : b)));
  }
  return tg('sendMessage', { chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) });
}

// фото із закритого сховища tasks → у чат (update-46): відповіддю на повідомлення replyTo, без другого звуку; по 10 в альбомі
async function sendPhotos(chat_id: number, list: unknown, replyTo?: number) {
  const paths = (Array.isArray(list) ? list : []).map(String).filter((x) => /^[0-9a-f-]{36}\/[\w.-]+\.jpg$/i.test(x)).slice(0, 20);
  const files = (await Promise.all(paths.map(async (x) => { try { return (await db.storage.from('tasks').download(x)).data; } catch (_) { return null; } }))).filter(Boolean) as Blob[];
  let sent = 0;
  for (let i = 0; i < files.length; i += 10) {
    const part = files.slice(i, i + 10), one = part.length === 1, fd = new FormData();
    fd.append('chat_id', String(chat_id)); fd.append('disable_notification', 'true');
    if (replyTo) fd.append('reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
    if (!one) fd.append('media', JSON.stringify(part.map((_, k) => ({ type: 'photo', media: 'attach://p' + k }))));
    part.forEach((b, k) => fd.append(one ? 'photo' : 'p' + k, b, `photo${i + k + 1}.jpg`));
    try {
      const r = await (await fetch(`${API}/${one ? 'sendPhoto' : 'sendMediaGroup'}`, { method: 'POST', body: fd })).json();
      if (r.ok) sent += part.length; else console.error('photos', r.description);
    } catch (e) { console.error('photos', e); }
  }
  return sent;
}

async function webhookSecret() {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('nana:' + TOKEN));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('uk-UA', { timeZone: TZ, ...o }).format(new Date(iso));
const day = (iso: string) => f(iso, { weekday: 'short', day: 'numeric', month: 'long' });
const hm = (iso: string) => f(iso, { hour: '2-digit', minute: '2-digit' });
const money = (n: number) => new Intl.NumberFormat('uk-UA').format(Math.round(Number(n) || 0)) + ' ₴';
const isUuid = (s: string) => /^[0-9a-f-]{36}$/i.test(s);
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });

async function settings() {
  const { data } = await db.from('settings').select('*').eq('id', 1).single();
  return data ?? {};
}
const site = (st: any) => String(st.site_url || 'https://nanastudio.com.ua/').replace(/#.*$/, '');

// ---------- вечірня перевірка: чи закрила майстриня записи за день ----------
const kDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
function kRange(d: string) {   // доба за Києвом → [початок, кінець) в UTC
  const noon = new Date(d + 'T12:00:00Z');
  const off = +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(noon) - 12;
  const s = Date.parse(d + 'T00:00:00Z') - off * 3600e3;
  return [new Date(s).toISOString(), new Date(s + 864e5).toISOString()];
}
const plural = (n: number, a: string, b: string, c: string) => { const m = Math.abs(n) % 100, d = m % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d >= 2 && d <= 4 ? b : c; };
async function dayAppts(staffId: string, d: string) {
  const [from, to] = kRange(d);
  const { data } = await db.from('appointments').select('starts_at, status, services(name), clients(name)')
    .eq('staff_id', staffId).eq('demo', false).neq('status', 'cancel').gte('starts_at', from).lt('starts_at', to).order('starts_at');
  return (data ?? []) as any[];
}
const calBtn = (st: any, d: string): Btn[] => [{ text: '📅 Відкрити календар', url: site(st) + '#/staff/cal/' + d }];

async function closeAsk(staffId: string, d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { skip: 'bad day' };
  const { data: s } = await db.from('staff').select('first_name, tg_chat_id, is_active, notify').eq('id', staffId).single();
  if (!s?.tg_chat_id || !s.is_active || s.notify?.tg === false || s.notify?.close === false) return { skip: 'no telegram' };
  const all = await dayAppts(staffId, d);
  if (!all.length) return { skip: 'no appointments' };
  const st = await settings();
  const r = await send(s.tg_chat_id,
    `🌙 ${esc(s.first_name)}, перевір, будь ласка, чи позакривала записи за сьогодні (${all.length}).\nКожен візит має бути «Завершено» (з оплатою) або «Не прийшла».\n\nУсе закрила?`,
    [[{ text: '✅ Так, усе закрила', callback_data: 'cl:' + d + ':' + staffId }], calBtn(st, d)]);
  return { ok: r.ok };
}

// хто натиснув кнопку: в одному Telegram-чаті можуть бути підключені кілька співробітниць (напр. власниці з одного телефона),
// тож у кнопці — id співробітниці; для старих кнопок без id — за імʼям у тексті повідомлення («⏰ Анастасія, …»)
async function whoPressed(cq: any, chat: number, id?: string) {
  const { data } = await db.from('staff').select('id, first_name').eq('tg_chat_id', chat).eq('is_active', true);
  const rows: any[] = data ?? [];
  if (id) return rows.find((r) => r.id === id) ?? null;
  if (rows.length <= 1) return rows[0] ?? null;
  const t = String(cq.message?.text ?? '');
  return rows.find((r) => t.includes(r.first_name + ',')) ?? rows[0];
}

// ---------- графік на наступний місяць: нагадування з 22 числа, кнопка «Готово» перевіряє month_open ----------
const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
const monName = (mo: string) => MONTHS[+mo.slice(5, 7) - 1] ?? mo;
const schedBtn = (st: any): Btn[] => [{ text: '🗓 Відкрити «Графік»', url: site(st) + '#/staff/sched' }];
async function isOpen(staffId: string, mo: string) {
  const { data } = await db.from('month_open').select('staff_id').eq('staff_id', staffId).eq('month', mo + '-01').maybeSingle();
  return !!data;
}
async function monthAsk(staffId: string, mo: string, first: boolean) {
  if (!/^\d{4}-\d{2}$/.test(mo)) return { skip: 'bad month' };
  const { data: s } = await db.from('staff').select('first_name, tg_chat_id, is_active, notify').eq('id', staffId).single();
  if (!s?.tg_chat_id || !s.is_active || s.notify?.tg === false || s.notify?.open === false) return { skip: 'no telegram' };
  if (await isOpen(staffId, mo)) return { skip: 'already open' };
  const st = await settings(), m = monName(mo);
  const t = first
    ? `📅 ${esc(s.first_name)}, відкрий, будь ласка, графік на <b>${m}</b> 🙏\nЗайди на сайт → «Графік», перевір вихідні й особливі дні та натисни «Відкрити графік на ${m}».\nПотім натисни «Готово» тут.`
    : `⏰ ${esc(s.first_name)}, нагадую: графік на <b>${m}</b> ще не відкрито — клієнтки не можуть записатись до тебе онлайн на ${m}.\nЗайди в «Графік», натисни «Відкрити графік на ${m}», а потім «Готово» тут.`;
  const r = await send(s.tg_chat_id, t, [[{ text: '✅ Готово', callback_data: 'mo:' + mo + ':' + staffId }], schedBtn(st)]);
  return { ok: r.ok };
}
async function onMonthDone(cq: any, chat: number, mo: string, id?: string) {
  const s = await whoPressed(cq, chat, id);
  if (!s) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Не знайшли вас серед персоналу', show_alert: true });
  const st = await settings(), m = monName(mo);
  if (cq.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (await isOpen(s.id, mo)) {
    await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Дякую! 💛' });
    return send(chat, `✅ Дякую, ${esc(s.first_name)}! Графік на ${m} відкрито — клієнтки вже можуть записуватись 💛`);
  }
  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Графік ще не відкрито' });
  return send(chat, `😬 ${esc(s.first_name)}, графік на <b>${m}</b> ще не відкрито.\nЗайди в «Графік», перевір вихідні й натисни «Відкрити графік на ${m}», потім повтори спробу й натисни «Готово».`,
    [[{ text: '✅ Готово', callback_data: 'mo:' + mo + ':' + s.id }], schedBtn(st)]);
}

// клієнтка натиснула «✅ Так, я буду»
async function onVisitConfirm(cq: any, chat: number, visitId: string) {
  const { data: r } = await db.rpc('visit_confirm_tg', { p_visit: visitId, p_chat: chat });
  const res: any = r ?? {};
  const keepUrl = (cq.message?.reply_markup?.inline_keyboard ?? []).flat().filter((b: any) => b.url).map((b: any) => [b]);
  if (cq.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: keepUrl } });
  if (res.ok || res.already) {
    await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Дякуємо! 💛' });
    if (res.already) return { ok: true };
    return send(chat, `✅ Дякуємо, що підтвердили! Чекаємо вас ${day(res.starts_at)} о ${hm(res.starts_at)} 💛`);
  }
  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: res.err === 'no_active' ? 'Цей запис уже змінено або скасовано' : 'Не вдалося підтвердити', show_alert: true });
  return { ok: false };
}

// «✅ Виконано» під завданням (update-42): id — рядок task_people; база перевіряє, що кнопку натиснули з Telegram відповідальної
async function onTaskDone(cq: any, chat: number, id: string) {
  const { data, error } = await db.rpc('task_done_tg', { p_person: id, p_chat: chat });
  const res: any = data ?? {};
  if (error) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Не вдалося позначити. Спробуйте ще раз за хвилину', show_alert: true });
  // потрібне фото результату: кнопку лишаємо — натиснуть ще раз, коли додадуть фото
  if (res.err === 'photo') return tg('answerCallbackQuery', { callback_query_id: cq.id, text: '📸 Спершу додайте фото результату: натисніть «Відкрити завдання», додайте фото, а тоді — «Виконано».', show_alert: true });
  const keepUrl = (cq.message?.reply_markup?.inline_keyboard ?? []).flat().filter((b: any) => b.url).map((b: any) => [b]);
  if (cq.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: keepUrl } });
  if (res.err) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Цього завдання вже немає', show_alert: true });
  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: res.already ? 'Уже позначено виконаним' : 'Дякую! 💛' });
  if (res.already) return { ok: true };
  return send(chat, `✅ ${esc(res.name)}, позначено виконаним:\n${esc(res.title)}${res.review ? `\n⏳ Чекає перевірки: ${esc(res.review)}` : ''}`);
}

// «👍 Прийняти» / «↩️ Відхилити» (update-47): id — рядок task_people; база перевіряє, що натиснули з Telegram того, хто поставив завдання.
// Після «Відхилити» бот просить пояснення; id завдання — у посиланні цього повідомлення (?n=…), за ним відповідь потрапляє до виконавиці
async function onTaskCheck(cq: any, chat: number, id: string, ok: boolean) {
  const { data, error } = await db.rpc('task_check_tg', { p_person: id, p_chat: chat, p_ok: ok });
  const res: any = data ?? {};
  if (error) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Не вдалося зберегти. Спробуйте ще раз за хвилину', show_alert: true });
  const keepUrl = (cq.message?.reply_markup?.inline_keyboard ?? []).flat().filter((b: any) => b.url).map((b: any) => [b]);
  if (cq.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: keepUrl } });
  if (res.err) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: res.err === 'state' ? 'Це завдання вже не чекає перевірки' : 'Цього завдання вже немає', show_alert: true });
  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: ok ? 'Прийнято 💛' : 'Повернуто' });
  if (ok) return send(chat, `👍 Прийнято: ${esc(res.name)}\n${esc(res.title)}`);
  return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true,
    text: `↩️ Повернуто: ${esc(res.name)}\n<a href="${esc(site(await settings()))}?n=${id}#/staff/tasks">${esc(res.title)}</a>\n\nЩо доробити? Напишіть відповідь на це повідомлення — я передам. Якщо пояснювати не треба, нічого не пишіть.`,
    reply_markup: { force_reply: true, input_field_placeholder: 'Що доробити' } });
}
// відповідь на «Що доробити?»
async function onTaskNote(chat: number, id: string, text: string) {
  const { data, error } = await db.rpc('task_note_tg', { p_person: id, p_chat: chat, p_text: text });
  const res: any = data ?? {};
  if (error) return send(chat, 'Не вдалося передати. Спробуйте ще раз за хвилину.');
  return send(chat, res.ok ? `💬 Передано: ${esc(res.name)}` : res.err === 'state' ? 'Не передано: це завдання вже позначили виконаним. Перевірте його ще раз.' : 'Не передано: цього завдання вже немає.');
}

async function onCallback(cq: any) {
  const chat = (cq.message?.chat?.id ?? cq.from?.id) as number;
  const vc = String(cq.data ?? '').match(/^vc:([0-9a-f-]{36})$/)?.[1];
  if (vc) return onVisitConfirm(cq, chat, vc);
  const tk = String(cq.data ?? '').match(/^tk:([0-9a-f-]{36})$/)?.[1];
  if (tk) return onTaskDone(cq, chat, tk);
  const rv = String(cq.data ?? '').match(/^t([ar]):([0-9a-f-]{36})$/);
  if (rv) return onTaskCheck(cq, chat, rv[2], rv[1] === 'a');
  const ID = '(?::([0-9a-f-]{36}))?';
  const mm = String(cq.data ?? '').match(new RegExp('^mo:(\\d{4}-\\d{2})' + ID + '$'));
  if (mm) return onMonthDone(cq, chat, mm[1], mm[2]);
  const cm = String(cq.data ?? '').match(new RegExp('^cl:(\\d{4}-\\d{2}-\\d{2})' + ID + '$'));
  if (!cm) return tg('answerCallbackQuery', { callback_query_id: cq.id });
  const d = cm[1], s = await whoPressed(cq, chat, cm[2]);
  if (!s) return tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Не знайшли вас серед персоналу', show_alert: true });
  const st = await settings();
  const open = (await dayAppts(s.id, d)).filter((a) => a.status === 'booked');   // усі незакриті записи за день, навіть пізніші
  if (cq.message) await tg('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
  if (!open.length) {
    await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Дякую! 💛' });
    return send(chat, `✅ Чудово, ${esc(s.first_name)}! Усі записи за ${day(d + 'T12:00:00Z')} закриті. Гарного вечора 💛`);
  }
  await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Ще не все закрито' });
  const lines = open.map((a) => `• ${hm(a.starts_at)} — ${esc(a.clients?.name)}, ${esc(a.services?.name)}`).join('\n');
  return send(chat, `😬 ${esc(s.first_name)}, ти не закрила ${open.length} ${plural(open.length, 'запис', 'записи', 'записів')}:\n${lines}\n\nЗакрий ${open.length > 1 ? 'їх' : 'його'} у програмі, повтори спробу й натисни «Готово».`,
    [[{ text: '✅ Готово', callback_data: 'cl:' + d + ':' + s.id }], calBtn(st, d)]);
}

// ---------- щомісячний звіт власниці: Excel з клієнтками за місяць (від найранішої дати) + коротко цифри ----------
async function pageAll(make: () => any) {
  let out: any[] = [], i = 0;
  for (;;) { const { data, error } = await make().range(i, i + 999); if (error) throw error; out = out.concat(data ?? []); if ((data ?? []).length < 1000) break; i += 1000; }
  return out;
}
const xd = (iso: string) => {   // дата-час за Києвом → число Excel
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const g = (t: string) => +(p.find((x) => x.type === t)?.value ?? 0);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) / 864e5 + 25569;
};
const phoneFmt = (p: string) => { const d = String(p || '').replace(/\D/g, ''); return /^380\d{9}$/.test(d) ? `+380 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : (p || ''); };
// цифри за період [fa, ta): виторг, візити (клієнтка × день), клієнтки, нові клієнти, скасування / неявки, по майстрах
async function periodStats(fa: string, ta: string) {
  const pays = await pageAll(() => db.from('payments').select('amount, commission, staff_id').eq('demo', false).gte('paid_at', fa).lt('paid_at', ta));
  const ap = await pageAll(() => db.from('appointments').select('client_id, staff_id, starts_at, status').eq('demo', false).in('status', ['done', 'cancel', 'noshow']).gte('starts_at', fa).lt('starts_at', ta));
  const { count: newCl } = await db.from('clients').select('id', { count: 'exact', head: true }).eq('demo', false).gte('created_at', fa).lt('created_at', ta);
  const done = ap.filter((a: any) => a.status === 'done');
  // чайові (update-38): майстрині повністю, у виторг не входять; якщо таблиці ще немає — без них
  const tips = await pageAll(() => db.from('tips').select('amount, appointment_id, appointments!inner(demo, payments!inner(staff_id, paid_at))').gt('amount', 0).eq('appointments.demo', false)
    .gte('appointments.payments.paid_at', fa).lt('appointments.payments.paid_at', ta).order('appointment_id')).catch(() => [] as any[]);
  const per: Record<string, { rev: number; com: number; tip: number; vis: Set<string> }> = {};
  pays.forEach((x: any) => { const m = (per[x.staff_id] ||= { rev: 0, com: 0, tip: 0, vis: new Set() }); m.rev += +x.amount; m.com += +x.commission; });
  const first = (x: any) => (Array.isArray(x) ? x[0] : x);
  tips.forEach((x: any) => { const id = first(first(x.appointments)?.payments)?.staff_id; if (id) (per[id] ||= { rev: 0, com: 0, tip: 0, vis: new Set() }).tip += +x.amount; });
  done.forEach((a: any) => { (per[a.staff_id] ||= { rev: 0, com: 0, tip: 0, vis: new Set() }).vis.add(a.client_id + '|' + kDay(new Date(a.starts_at))); });
  return {
    rev: pays.reduce((t: number, x: any) => t + +x.amount, 0),
    visits: new Set(done.map((a: any) => a.client_id + '|' + kDay(new Date(a.starts_at)))).size,
    clients: new Set(done.map((a: any) => a.client_id)).size,
    newCl: newCl ?? 0,
    cancels: ap.filter((a: any) => a.status === 'cancel').length, noshows: ap.filter((a: any) => a.status === 'noshow').length,
    per,
  };
}
const cmp = (a: number, b: number, what: string) => {   // «(+12% до жовтня)»
  if (!b) return a ? ` (було 0 ${what})` : '';
  const p = Math.round(((a - b) / b) * 100); return ` (${p > 0 ? '+' : ''}${p}% ${what})`;
};
const dif = (a: number, b: number, what: string) => (a === b ? '' : ` (${a > b ? '+' : ''}${a - b} ${what})`);
const MONTHS_GEN = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
async function monthlyReport(from: string, to: string, chats: number[]) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !chats.length) return { skip: 'bad args' };
  const [fa] = kRange(from), [, ta] = kRange(to);
  const ap = await pageAll(() => db.from('appointments').select('client_id, starts_at, services(name), staff(first_name), clients(name, phone, instagram), payments(amount)')
    .eq('status', 'done').eq('demo', false).gte('starts_at', fa).lt('starts_at', ta).order('starts_at'));
  const ids = [...new Set(ap.map((a: any) => a.client_id))];
  const last: Record<string, string> = {}, cnt: Record<string, number> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const h = await pageAll(() => db.from('appointments').select('client_id, starts_at').eq('status', 'done').in('client_id', ids.slice(i, i + 200)));
    h.forEach((x: any) => { if (!last[x.client_id] || x.starts_at > last[x.client_id]) last[x.client_id] = x.starts_at; });
    const days = new Set(h.map((x: any) => x.client_id + '|' + kDay(new Date(x.starts_at)))); days.forEach((k) => { const c = String(k).split('|')[0]; cnt[c] = (cnt[c] || 0) + 1; });
  }
  const G = new Map<string, any>();
  for (const a of ap as any[]) {
    const k = a.client_id + '|' + kDay(new Date(a.starts_at));
    if (!G.has(k)) G.set(k, { a, sv: [] as string[], ms: new Set<string>(), sum: 0 });
    const g = G.get(k); g.sv.push(a.services?.name ?? ''); if (a.staff?.first_name) g.ms.add(a.staff.first_name);
    g.sum += +(Array.isArray(a.payments) ? a.payments[0]?.amount : a.payments?.amount) || 0;
  }
  const head = ['Дата візиту', 'ПІБ', 'Телефон', 'Instagram', 'Послуги', 'Майстер', 'Сума, ₴', 'Останній візит', 'Візитів усього'];
  const rows = [...G.values()].map((g) => { const c = g.a.clients ?? {}, nick = String(c.instagram || '').replace(/^@/, '');
    return [null, c.name ?? '', phoneFmt(c.phone), nick ? 'https://instagram.com/' + nick : '', g.sv.join(', '), [...g.ms].join(', '), g.sum, null, cnt[g.a.client_id] || 0]; });
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
  [...G.values()].forEach((g, i) => {
    ws[XLSX.utils.encode_cell({ r: i + 1, c: 0 })] = { t: 'n', v: xd(g.a.starts_at), z: 'dd.mm.yyyy hh:mm' };
    const l = last[g.a.client_id]; if (l) ws[XLSX.utils.encode_cell({ r: i + 1, c: 7 })] = { t: 'n', v: xd(l), z: 'dd.mm.yyyy' };
    const ic = ws[XLSX.utils.encode_cell({ r: i + 1, c: 3 })]; if (ic?.v) ic.l = { Target: ic.v };
  });
  ws['!cols'] = [17, 26, 18, 34, 44, 16, 10, 14, 12].map((w) => ({ wch: w }));
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: head.length - 1 } }) };
  // цифри: цей період і такий самий попереднього місяця (повний місяць → повний; 1–10 листопада → 1–10 жовтня)
  const whole = from.slice(8) === '01' && +to.slice(8) >= 28 && to.slice(0, 7) === from.slice(0, 7);
  const pmFrom = (() => { const [y, m] = from.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); })();
  const pmLast = (() => { const [y, m] = from.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10); })();
  const pmTo = whole ? pmLast : (() => { const d = pmFrom.slice(0, 8) + to.slice(8); return d > pmLast ? pmLast : d; })();
  const [S1, S0] = await Promise.all([periodStats(fa, ta), periodStats(kRange(pmFrom)[0], kRange(pmTo)[1])]);
  const pmName = MONTHS_GEN[+pmFrom.slice(5, 7) - 1], vs = whole ? `до ${pmName.replace(/ень$/, 'ня').replace(/ий$/, 'ого').replace(/ад$/, 'ада')}` : `до тих самих днів ${pmName.replace(/ень$/, 'ня').replace(/ий$/, 'ого').replace(/ад$/, 'ада')}`;
  // аркуш «Майстри»
  const { data: staffRows } = await db.from('staff').select('id, first_name, last_name, sort').order('sort');
  const mHead = ['Майстер', 'Виторг, ₴', 'Візитів', 'Середній чек, ₴', 'Заробіток майстра, ₴', 'Чайові, ₴', 'До виплати, ₴'];
  const mRows = (staffRows ?? []).map((m: any) => { const p = S1.per[m.id]; if (!p || (!p.rev && !p.vis.size)) return null;
    return [[m.first_name, m.last_name].filter(Boolean).join(' '), Math.round(p.rev), p.vis.size, p.vis.size ? Math.round(p.rev / p.vis.size) : 0, Math.round(p.com), Math.round(p.tip), Math.round(p.com + p.tip)]; })
    .filter(Boolean).sort((a: any, b: any) => b[1] - a[1]) as any[];
  const sumOf = (f: (p: { com: number; tip: number }) => number) => Math.round(Object.values(S1.per).reduce((t, p) => t + f(p), 0));
  mRows.push(['Разом', Math.round(S1.rev), S1.visits, S1.visits ? Math.round(S1.rev / S1.visits) : 0, sumOf((p) => p.com), sumOf((p) => p.tip), sumOf((p) => p.com + p.tip)]);
  const ws2 = XLSX.utils.aoa_to_sheet([mHead, ...mRows]); ws2['!cols'] = [24, 14, 10, 16, 20, 12, 14].map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Клієнти'); XLSX.utils.book_append_sheet(wb, ws2, 'Майстри');
  const file = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const label = whole ? `${MONTHS_GEN[+from.slice(5, 7) - 1]} ${from.slice(0, 4)}` : `${from.split('-').reverse().join('.')}–${to.split('-').reverse().join('.')}`;
  const caption = `📊 Звіт NaNa studio за ${label}\n💰 Виторг: ${money(S1.rev)}${cmp(S1.rev, S0.rev, vs)}\n✅ Візитів: ${S1.visits}${dif(S1.visits, S0.visits, vs)}\n👩 Клієнток: ${S1.clients}\n🆕 Нових клієнтів: ${S1.newCl}${dif(S1.newCl, S0.newCl, vs)}`
    + `\n\nУ файлі: «Клієнти» — хто був у салоні, від найранішої дати; «Майстри» — виторг, візити, середній чек, заробіток і чайові.`;
  const name = `NaNa клієнти ${from.split('-').reverse().join('.')}–${to.split('-').reverse().join('.')}.xlsx`;
  let sent = 0;
  for (const chat of chats) {
    const fd = new FormData();
    fd.append('chat_id', String(chat)); fd.append('caption', caption);
    fd.append('document', new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
    const r = await (await fetch(`${API}/sendDocument`, { method: 'POST', body: fd })).json();
    if (r.ok) sent++;
  }
  return { sent, rows: rows.length };
}

// ---------- резервна копія: усі основні таблиці в один Excel (кожна таблиця — окремий аркуш, усі колонки як є) ----------
const BACKUP_TABLES: [string, string][] = [
  ['clients', 'Клієнти'], ['visits', 'Візити'], ['appointments', 'Записи'], ['payments', 'Оплати'], ['services', 'Послуги'],
  ['master_services', 'Послуги майстрів'], ['staff', 'Персонал'], ['staff_pay', 'Відсотки'], ['work_hours', 'Графік'],
  ['day_overrides', 'Зміни графіка'], ['blocks', 'Блоки часу'], ['month_open', 'Відкриті місяці'], ['expenses', 'Витрати'],
  ['settings', 'Налаштування'], ['appt_log', 'Історія записів'], ['salary_payouts', 'Виплати зарплати'], ['tips', 'Чайові'],
  ['tasks', 'Завдання'], ['task_people', 'Завдання — хто'],
];
const SECRET_COLS = new Set(['tg_link']);   // посилання підключення Telegram у копію не кладемо
async function backup(chats: number[]) {
  if (!chats.length) return { skip: 'no chats' };
  const wb = XLSX.utils.book_new(); const counts: string[] = [], failed: string[] = [];
  const cell = (v: any) => { const x = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v; return typeof x === 'string' && x.length > 32000 ? x.slice(0, 32000) : x; };   // у клітинці Excel до 32 767 знаків
  const sheets: [string, any[]][] = [];
  for (const [t, title] of BACKUP_TABLES) {
    let rows: any[] | null = null;
    try { rows = await pageAll(() => db.from(t).select('*').order('id')); }   // стабільний порядок для сторінок по 1000
    catch { try { rows = await pageAll(() => db.from(t).select('*')); } catch { rows = null; } }   // таблиці без id
    if (!rows) { failed.push(title); sheets.push([title, []]); continue; }
    sheets.push([title, rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SECRET_COLS.has(k)).map(([k, v]) => [k, cell(v)])))]);
    counts.push(`${title}: ${rows.length}`);
  }
  const now = new Intl.DateTimeFormat('uk-UA', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const info = XLSX.utils.aoa_to_sheet([['Резервна копія NaNa studio'], ['Створено', now], [''], ['Аркуш', 'Рядків'], ...sheets.map(([n, r]) => [n, failed.includes(n) ? 'не вдалося прочитати' : r.length]), [''],
    ['Як відновити: надішліть цей файл у чат з Claude — дані повернуть у базу. Файл не редагуйте.']]);
  info['!cols'] = [{ wch: 28 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, info, 'Про файл');
  for (const [n, r] of sheets) XLSX.utils.book_append_sheet(wb, r.length ? XLSX.utils.json_to_sheet(r) : XLSX.utils.aoa_to_sheet([['(порожньо)']]), n.slice(0, 31));
  const file = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  const day = kDay(); const name = `NaNa резервна копія ${day.split('-').reverse().join('.')}.xlsx`;
  const caption = `🗄 Резервна копія NaNa studio · ${now}\n${counts.slice(0, 5).join(' · ')}${failed.length ? `\n⚠️ Не вдалося прочитати: ${failed.join(', ')} — напишіть Claude` : ''}\n\nПросто збережіть цей файл — якщо з базою щось трапиться, з нього все відновлять.`;
  let sent = 0;
  for (const chat of chats) {
    const fd = new FormData();
    fd.append('chat_id', String(chat)); fd.append('caption', caption);
    fd.append('document', new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
    const r = await (await fetch(`${API}/sendDocument`, { method: 'POST', body: fd })).json();
    if (r.ok) sent++;
  }
  return { sent, bytes: (file as ArrayBuffer).byteLength ?? 0 };
}

// ---------- тижневий підсумок (понеділок зранку): цифри за минулий тиждень і порівняння з попереднім ----------
async function weeklySummary(from: string, to: string, chats: number[]) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !chats.length) return { skip: 'bad args' };
  const sh = (d: string, n: number) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10); };
  const [S1, S0] = await Promise.all([periodStats(kRange(from)[0], kRange(to)[1]), periodStats(kRange(sh(from, -7))[0], kRange(sh(to, -7))[1])]);
  const { data: staffRows } = await db.from('staff').select('id, first_name');
  const top = Object.entries(S1.per).sort((a, b) => b[1].rev - a[1].rev)[0];
  const topName = top && top[1].rev ? (staffRows ?? []).find((m: any) => m.id === top[0])?.first_name : '';
  const dm = (d: string) => new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  const vs = 'до минулого тижня';
  const range = from.slice(0, 7) === to.slice(0, 7) ? `${+from.slice(8)}–${dm(to)}` : `${dm(from)} – ${dm(to)}`;
  const text = `📅 Підсумок тижня ${range}\n💰 Виторг: ${money(S1.rev)}${cmp(S1.rev, S0.rev, vs)}\n✅ Візитів: ${S1.visits}${dif(S1.visits, S0.visits, vs)}`
    + `\n🆕 Нових клієнтів: ${S1.newCl}${dif(S1.newCl, S0.newCl, vs)}\n❌ Скасовано / не прийшли: ${S1.cancels} / ${S1.noshows}`
    + (topName ? `\n🏆 Найбільший виторг: ${esc(topName)} — ${money(top![1].rev)}` : '');
  let sent = 0; for (const c of chats) { const r = await send(c, text); if (r.ok) sent++; }
  return { sent };
}

// ---------- повідомлення від людей ----------
async function onUpdate(up: any) {
  if (up.callback_query) return onCallback(up.callback_query);
  const m = up.message;
  if (!m?.chat || m.chat.type !== 'private') return;
  const chat = m.chat.id as number;
  const text = String(m.text ?? '').trim();
  await db.from('tg_chats').upsert({ chat_id: chat, first_name: m.from?.first_name ?? null, username: m.from?.username ?? null, last_at: new Date().toISOString() });
  const nid = (m.reply_to_message?.entities ?? []).map((e: any) => String(e.url ?? '').match(/[?&]n=([0-9a-f-]{36})/)?.[1]).find(Boolean);
  if (nid && !text.startsWith('/')) return text || m.caption ? onTaskNote(chat, nid, text || String(m.caption)) : send(chat, 'Напишіть, будь ласка, словами — фото й голосові я не передам.');
  const st = await settings();
  const p = text.match(/^\/start\s+(\S+)/)?.[1] ?? '';

  if (p.startsWith('s_') && isUuid(p.slice(2))) {
    const { data: s } = await db.from('staff').select('id, first_name, tg_chat_id').eq('tg_link', p.slice(2)).eq('is_active', true).maybeSingle();
    if (!s) return send(chat, 'Посилання застаріло. Відкрийте свою картку в програмі й натисніть «Підключити Telegram» ще раз.');
    // посилання одноразове: після підключення — нове; якщо картку вже було підключено в іншому Telegram — попереджаємо той чат
    await db.from('staff').update({ tg_chat_id: chat, tg_link: crypto.randomUUID() }).eq('id', s.id);
    if (s.tg_chat_id && Number(s.tg_chat_id) !== chat) {
      await send(Number(s.tg_chat_id), `⚠️ Сповіщення картки «${esc(s.first_name)}» тепер надходять в інший Telegram. Якщо це були не ви — відкрийте свою картку в програмі й підключіть Telegram знову, і скажіть власниці.`);
    }
    await db.from('tg_chats').update({ staff_id: s.id }).eq('chat_id', chat);
    return send(chat, `Готово, ${esc(s.first_name)}! 🙌\nСюди приходитимуть сповіщення про нові записи, скасування й перенесення. Що саме надсилати — у вашій картці в програмі.`,
      [[{ text: 'Відкрити програму', url: site(st) + '#/staff' }]]);
  }

  if (p.startsWith('v_') && isUuid(p.slice(2))) {
    const token = p.slice(2);
    const { data: v } = await db.from('visits').select('id, client_id, token, clients(name)').eq('token', token).maybeSingle();
    if (!v) return send(chat, 'Запис не знайдено. Перевірте посилання або зателефонуйте в салон.');
    await db.from('clients').update({ tg_chat_id: chat }).eq('id', v.client_id);
    await db.from('tg_chats').update({ client_id: v.client_id }).eq('chat_id', chat);
    const { data: items } = await db.from('appointments').select('id, starts_at, ends_at, price, reminded, services(name), staff(first_name)')
      .eq('visit_id', v.id).eq('status', 'booked').order('starts_at');
    const hours: number[] = (st.remind_hours ?? [24, 2]).slice().sort((a: number, b: number) => b - a);
    for (const a of items ?? []) {   // нагадування, час яких уже минув, не дублюємо
      const left = (new Date(a.starts_at).getTime() - Date.now()) / 3600e3;
      const done = hours.filter((h) => left <= h);
      if (done.length) await db.from('appointments').update({ reminded: done }).eq('id', a.id);
    }
    const lines = (items ?? []).map((a: any) => `• <b>${esc(a.services?.name)}</b> — ${day(a.starts_at)}, ${hm(a.starts_at)}–${hm(a.ends_at)}, майстер ${esc(a.staff?.first_name)}`);
    return send(chat, `Вітаємо, ${esc((v as any).clients?.name)}! 💛\nВи підключили нагадування від ${esc(st.salon_name || 'NaNa studio')}.\n\n${lines.join('\n') || 'Активних записів немає.'}\n\nНагадаємо за ${hours.join(' і ')} год до початку.`,
      [[{ text: 'Мій запис (перенести / скасувати)', url: site(st) + '#/v/' + token }]]);
  }

  const { data: ss } = await db.from('staff').select('first_name').eq('tg_chat_id', chat).eq('is_active', true);
  const s = ss?.length ? { first_name: ss.map((x: any) => x.first_name).join(', ') } : null;
  if (s) return send(chat, `${esc(s.first_name)}, ви підключені — сповіщення приходять сюди.`, [[{ text: 'Відкрити програму', url: site(st) + '#/staff' }]]);
  return send(chat, `Вітаємо в ${esc(st.salon_name || 'NaNa studio')}! 💛\nЗаписатися онлайн — за кнопкою нижче. Після запису натисніть «Нагадування в Telegram», і ми нагадаємо про візит.`,
    [[{ text: 'Записатися онлайн', url: site(st) }]]);
}

// ---------- сповіщення персоналу ----------
async function notify(id: string) {
  const { data: n } = await db.from('notifications').select('id, kind, title, staff_id, appointment_id, day, created_at, read_at').eq('id', id).single();
  if (!n) return { skip: 'no notification' };
  const { data: s } = await db.from('staff').select('tg_chat_id, notify, is_active').eq('id', n.staff_id).single();
  if (!s?.tg_chat_id || !s.is_active || s.notify?.tg === false) return { skip: 'no telegram' };
  const st = await settings();
  const SEL = 'id, visit_id, client_id, starts_at, ends_at, price, note, cancel_reason, cancelled_by, services(name), staff(first_name, last_name), clients(name, phone, contact, instagram, created_at), visits(source, comment)';
  const { data: a0 } = await db.from('appointments').select(SEL).eq('id', n.appointment_id).maybeSingle();
  // кілька записів однієї клієнтки, зроблених разом (напр. до двох майстрів) — одне повідомлення:
  // надсилає найперше сповіщення групи, решта мовчать
  let list: any[] = a0 ? [a0] : [];
  if (a0?.client_id && n.kind !== 'add') {   // додана до візиту послуга — завжди окреме повідомлення
    await new Promise((r) => setTimeout(r, 1500));   // щоб усі записи одного збереження вже були в базі
    const t0 = new Date(n.created_at).getTime();
    // усі, хто підключений до цього ж Telegram-чату (напр. дві власниці з одного телефона) — одна група
    const { data: mates } = await db.from('staff').select('id').eq('tg_chat_id', s.tg_chat_id);
    const { data: sib } = await db.from('notifications').select('id, appointment_id, created_at, read_at, appointments!inner(client_id)')
      .in('staff_id', (mates ?? []).map((x: any) => x.id).concat(n.staff_id)).eq('kind', n.kind).eq('title', n.title).eq('appointments.client_id', a0.client_id)
      .gte('created_at', new Date(t0 - 20000).toISOString()).lte('created_at', new Date(t0 + 20000).toISOString());
    const grp = (sib ?? []).filter((x: any) => (x.read_at == null) === (n.read_at == null))
      .sort((x: any, y: any) => (x.created_at === y.created_at ? (x.id < y.id ? -1 : 1) : x.created_at < y.created_at ? -1 : 1));
    if (grp.length > 1) {
      if (grp[0].id !== n.id) return { skip: 'grouped' };
      const ids = [...new Set(grp.map((x: any) => x.appointment_id))];
      const { data: more } = await db.from('appointments').select(SEL).in('id', ids).order('starts_at');
      if (more?.length) list = more;
    }
  }
  const icon: Record<string, string> = { new: '🆕', add: '➕', cancel: '❌', move: '🔁', confirm: '✅' };
  // заголовок у базі: «Новий запис — Наталія» (хто зробив). У Telegram: у заголовку — клієнтка, а хто записав — окремим рядком унизу
  const raw = String(n.title ?? ''), tm = raw.match(/^(.*\S)\s+—\s+([^—]+)$/);
  const head = tm ? tm[1] : raw, actor = tm ? tm[2].trim() : '';
  const a: any = list[0];
  let t = `${icon[n.kind] ?? '🔔'} <b>${esc(head)}${a?.clients?.name ? ' — ' + esc(a.clients.name) : ''}</b>`;
  if (a) {
    const c: any = a.clients, v: any = a.visits;
    // нова клієнтка: картку створено щойно (≤ 24 год до сповіщення) і інших записів, крім цих, у неї немає
    // (імпортовані з EasyWeek і давні клієнтки без записів не позначаються — їхні картки старші)
    if (n.kind === 'new' && a.client_id && c?.created_at
        && new Date(n.created_at).getTime() - new Date(c.created_at).getTime() <= 24 * 3600e3) {
      const { count } = await db.from('appointments').select('id', { count: 'exact', head: true })
        .eq('client_id', a.client_id).not('id', 'in', `(${list.map((x: any) => x.id).join(',')})`);
      if (!count) t += `\n🆕 <b>Нова клієнтка</b> — раніше в салоні не була`;
    }
    if (list.length === 1) {
      t += `\n💅 ${esc(a.services?.name)} — ${money(a.price)}`;
      t += `\n📅 ${day(a.starts_at)}, ${hm(a.starts_at)}–${hm(a.ends_at)}`;
      t += `\n👩 Майстер: ${esc(a.staff?.first_name)}`;
    } else {
      const days = [...new Set(list.map((x: any) => day(x.starts_at)))];
      if (days.length === 1) t += `\n📅 ${days[0]}`;
      for (const x of list) t += `\n💅 ${days.length > 1 ? day(x.starts_at) + ', ' : ''}${hm(x.starts_at)}–${hm(x.ends_at)} · <b>${esc(x.services?.name)}</b> — ${money(x.price)} · ${esc(x.staff?.first_name)}`;
      t += `\n💰 Разом: ${money(list.reduce((sum: number, x: any) => sum + +x.price, 0))}`;
    }
    if (n.kind === 'add') {   // скільки тепер коштує весь візит
      const { data: vis } = await db.from('appointments').select('price').eq('visit_id', a.visit_id).in('status', ['booked', 'done']);
      if ((vis ?? []).length > 1) t += `\n💰 Весь візит: ${money(vis!.reduce((sum: number, x: any) => sum + +x.price, 0))} · послуг: ${vis!.length}`;
    }
    const ig = igNick(c?.instagram);
    t += `\n📞 ${esc(c?.phone)} (${CONTACT[c?.contact] ?? 'дзвінок'})`
      + (ig ? `\n📸 <a href="https://instagram.com/${encodeURIComponent(ig)}">instagram.com/${esc(ig)}</a>` : '');
    if (v?.comment && n.kind !== 'add') t += `\n💬 ${esc(v.comment)}`;
    if (n.kind === 'cancel' && a.cancel_reason) t += `\nПричина: ${esc(a.cancel_reason)}`;
    // хто зробив — останнім рядком
    const verb: Record<string, string> = { new: 'Записала', add: 'Додала', cancel: 'Скасувала', move: 'Перенесла' };
    if (actor) t += `\n✍️ ${verb[n.kind] ?? 'Змінила'}: ${esc(actor)}`;
    else if (n.kind === 'new' && v?.source === 'online') t += `\n🌐 Записалась онлайн сама`;
    else if (n.kind === 'cancel' && a.cancelled_by === 'client') t += `\n🙋 Скасувала сама клієнтка`;
  }
  const r = await send(s.tg_chat_id, t, [[{ text: 'Відкрити в програмі', url: site(st) + '#/staff/cal/' + (n.day ?? '') }]]);
  return { ok: r.ok };
}

// ---------- нагадування клієнтам ----------
async function remind() {
  const st = await settings();
  const hours: number[] = (st.remind_hours ?? [24, 2]).slice().sort((a: number, b: number) => a - b);
  const now = Date.now();
  const { data: rows } = await db.from('appointments')
    .select('id, visit_id, starts_at, ends_at, reminded, services(name), staff(first_name), clients!inner(name, tg_chat_id), visits(*)')
    .eq('status', 'booked').not('clients.tg_chat_id', 'is', null)
    .gt('starts_at', new Date(now).toISOString()).lt('starts_at', new Date(now + (Math.max(...hours) + 1) * 3600e3).toISOString())
    .order('starts_at');
  // одне нагадування на візит (усі послуги разом), з кнопкою «Так, я буду», поки клієнтка не підтвердила
  const groups = new Map<string, { h: number; items: any[] }>();
  for (const a of rows ?? []) {
    const left = (new Date(a.starts_at).getTime() - now) / 3600e3;
    const h = hours.find((x) => left <= x);
    if (h === undefined || (a.reminded ?? []).includes(h)) continue;
    // одна клієнтка, один день — одне нагадування (навіть якщо записи до різних майстрів / різні візити)
    const k = (a as any).clients.tg_chat_id + '|' + kDay(new Date(a.starts_at));
    if (!groups.has(k)) groups.set(k, { h, items: [] });
    groups.get(k)!.items.push(a);
  }
  // до групи — і пізніші записи того ж дня, яким черга нагадування ще не настала (щоб не прийшло друге повідомлення)
  for (const [k, g] of groups) for (const a of rows ?? []) {
    if ((a as any).clients.tg_chat_id + '|' + kDay(new Date(a.starts_at)) === k && !g.items.some((x) => x.id === a.id)) g.items.push(a);
  }
  for (const g of groups.values()) g.items.sort((x, y) => (x.starts_at < y.starts_at ? -1 : 1));
  let sent = 0;
  for (const { h, items } of groups.values()) {
    const a: any = items[0], c: any = a.clients, v: any = a.visits ?? {};
    const left = (new Date(a.starts_at).getTime() - now) / 3600e3;
    const when = left <= 3 ? `сьогодні о ${hm(a.starts_at)}` : `${day(a.starts_at)} о ${hm(a.starts_at)}`;
    const masters = [...new Set(items.map((x: any) => x.staff?.first_name).filter(Boolean))].join(', ');
    const many = items.length > 1;
    const svc = items.map((x: any) => `💅 <b>${esc(x.services?.name)}</b>${many ? ` — ${hm(x.starts_at)}, ${esc(x.staff?.first_name)}` : ''}`).join('\n');
    const ask = v.id && !v.confirmed_at;
    const btns: Btn[][] = [];
    if (ask) btns.push([{ text: '✅ Так, я буду', callback_data: 'vc:' + v.id }]);
    btns.push([{ text: 'Перенести / скасувати', url: site(st) + '#/v/' + v.token }]);
    const r = await send(c.tg_chat_id,
      `⏰ ${esc(c.name)}, нагадуємо про запис у ${esc(st.salon_name || 'NaNa studio')}\n${svc}\n📅 ${when}${many ? '' : `\n👩 Майстер: ${esc(masters)}`}\n📍 ${esc(st.address || '')}`
      + (ask ? '\n\nБудь ласка, підтвердіть, що прийдете 👇' : ''), btns);
    if (r.ok) { sent++; for (const x of items) await db.from('appointments').update({ reminded: hours.filter((y) => y >= h) }).eq('id', x.id); }
  }
  return { sent };
}

// ---------- налаштування бота ----------
async function setup(b: any) {
  const me = await tg('getMe');
  if (!me.ok) return { error: 'Невірний TG_BOT_TOKEN', me };
  await db.from('settings').update({ tg_bot: me.result.username }).eq('id', 1);
  const out: any = { bot: me.result.username };
  if (b.updates) {
    await tg('deleteWebhook', { drop_pending_updates: false });
    const u = await tg('getUpdates', { timeout: 0, allowed_updates: ['message'] });
    out.chats = [];
    for (const x of u.result ?? []) {
      const m = x.message; if (!m?.chat || m.chat.type !== 'private') continue;
      await db.from('tg_chats').upsert({ chat_id: m.chat.id, first_name: m.from?.first_name ?? null, username: m.from?.username ?? null, last_at: new Date(m.date * 1000).toISOString() });
      out.chats.push({ chat_id: m.chat.id, name: m.from?.first_name, username: m.from?.username, text: m.text });
    }
  }
  if (b.webhook) {
    out.webhook = await tg('setWebhook', { url: `${SB_URL}/functions/v1/tg-bot`, secret_token: await webhookSecret(), allowed_updates: ['message', 'callback_query'] });
    await tg('setMyCommands', { commands: [{ command: 'start', description: 'Почати' }] });
    await tg('setMyShortDescription', { short_description: 'NaNa studio, Львів — онлайн-запис і нагадування про візит' });
    await tg('setMyDescription', { description: 'Бот салону NaNa studio (просп. Свободи, Львів).\nНагадує клієнтам про запис, а майстрам — про нові записи.' });
  }
  return out;
}

async function avatar(url: string) {
  const img = await fetch(url);
  if (!img.ok) return { error: 'logo not found' };
  const fd = new FormData();
  fd.append('photo', JSON.stringify({ type: 'static', photo: 'attach://logo' }));
  fd.append('logo', new Blob([await img.arrayBuffer()], { type: 'image/jpeg' }), 'logo.jpg');
  const r = await fetch(`${API}/setMyProfilePhoto`, { method: 'POST', body: fd });
  return await r.json();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' } });
  if (req.method !== 'POST') return json({ ok: true });
  const body = await req.json().catch(() => ({}));

  // 1) Telegram
  const tgSecret = req.headers.get('x-telegram-bot-api-secret-token');
  if (tgSecret !== null) {
    if (tgSecret !== await webhookSecret()) return json({ error: 'forbidden' }, 403);
    try { await onUpdate(body); } catch (e) { console.error(e); }
    return json({ ok: true });
  }

  // 2) з програми: перевірка сповіщень («Надіслати тест»)
  const auth = req.headers.get('authorization') ?? '';
  if (body.action === 'test' && auth.startsWith('Bearer ')) {
    const { data: u } = await db.auth.getUser(auth.slice(7));
    if (!u?.user) return json({ error: 'Увійдіть у програму' }, 401);
    const { data: s } = await db.from('staff').select('first_name, tg_chat_id').eq('user_id', u.user.id).eq('is_active', true).maybeSingle();
    if (!s?.tg_chat_id) return json({ error: 'Telegram ще не підключено' }, 400);
    const r = await send(s.tg_chat_id, `✅ ${esc(s.first_name)}, сповіщення працюють.`);
    return json({ ok: r.ok }, r.ok ? 200 : 500);
  }

  // 3) з бази даних (тригери, нагадування) і для налаштування — за ключем
  const key = req.headers.get('x-hook-key');
  const { data: sec } = await db.from('app_secrets').select('hook_key').eq('id', 1).single();
  if (!key || !sec || key !== sec.hook_key) return json({ error: 'forbidden' }, 403);
  try {
    switch (body.action) {
      case 'notify': return json(await notify(body.id));
      case 'remind': return json(await remind());
      case 'setup': return json(await setup(body));
      case 'avatar': return json(await avatar(body.url));
      case 'diag': {   // перевірка секрету без показу самого токена
        const raw = Deno.env.get('TG_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
        return json({ names: Object.keys(Deno.env.toObject()).filter((k) => /TG|TELEGRAM|BOT/i.test(k)), len: raw.length, trimmed: TOKEN.length,
          shape: /^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(TOKEN), spaces: /\s/.test(raw) });
      }
      case 'send': {   // довільне повідомлення; buttons — [[{text, url}]] (лише посилання); task — id з task_people: додає кнопку «Виконано»; review — так само id: «Прийняти» й «Відхилити»; photos — шляхи у сховищі tasks: надсилаються слідом за текстом
        const kb = Array.isArray(body.buttons) ? body.buttons.map((r: any) => (Array.isArray(r) ? r : []).filter((x: any) => x?.text && /^https:\/\//.test(String(x.url ?? ''))).map((x: any) => ({ text: String(x.text).slice(0, 60), url: String(x.url) }))).filter((r: any[]) => r.length) : [];
        const rows: Btn[][] = isUuid(String(body.review ?? '')) ? [[{ text: '👍 Прийняти', callback_data: 'ta:' + body.review }, { text: '↩️ Відхилити', callback_data: 'tr:' + body.review }], ...kb]
          : isUuid(String(body.task ?? '')) ? [[{ text: '✅ Виконано', callback_data: 'tk:' + body.task }], ...kb] : kb;
        const r = await send(Number(body.chat_id), String(body.text ?? ''), rows.length ? rows : undefined);
        if (r.ok && Array.isArray(body.photos) && body.photos.length) r.photos = await sendPhotos(Number(body.chat_id), body.photos, r.result?.message_id);
        return json(r);
      }
      case 'weekly_summary': return json(await weeklySummary(String(body.from ?? ''), String(body.to ?? ''), (Array.isArray(body.chats) ? body.chats : []).map(Number).filter(Boolean)));
      case 'backup': return json(await backup((Array.isArray(body.chats) ? body.chats : []).map(Number).filter(Boolean)));
      case 'monthly_report': return json(await monthlyReport(String(body.from ?? ''), String(body.to ?? ''), (Array.isArray(body.chats) ? body.chats : []).map(Number).filter(Boolean)));
      case 'month_ask': return json(await monthAsk(String(body.staff_id), String(body.month ?? ''), !!body.first));
      case 'close_ask': return json(await closeAsk(String(body.staff_id), String(body.day ?? kDay())));
      default: return json({ error: 'unknown action' }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
