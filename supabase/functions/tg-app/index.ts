// Edge Function: tg-app
//
// Бэкенд Telegram Mini App (страница /tg). Приложению прямой доступ к базе не нужен:
// оно получает отсюда списки предметов/глав/тем с числом вопросов и запускает генерацию.
// Готовый файл Word/ZIP присылает бот в чат.
//
// Вход: поле `initData` в теле или заголовок X-Tg-Init-Data (Telegram initData). Подпись проверяется по токену бота,
// аккаунт определяется по telegram_links (chat_id = id пользователя в личном чате).
// Защита: CORS только для сайта (_shared/cors.ts; мини-приложение открывается с адреса сайта);
// не больше 180 запросов в минуту и 30 отправок файлов (generate, resend, daily_send, blank_send) за 10 минут
// от одного Telegram-аккаунта (RPC rate_limit_hit); неверная подпись и превышение лимита — в security_events.
// Тело запроса — не больше 512 КБ.
// Деплой:  supabase functions deploy tg-app --no-verify-jwt
// Секреты: TELEGRAM_BOT_TOKEN (тот же, что у telegram-bot).

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import * as T from '../_shared/ticketing.ts';
import { allowedSubjectIds, generateAndSend, deliverBatch, limitsFor, linkedUser, resendBatch, sendDocument, userMessage, type Limits } from '../_shared/generate.ts';
import { MATCHING_ROWS, blankFor, maxPoints, scoreAnswers, type Answers, type Composition, type TicketKey } from '../_shared/omrScore.ts';
import { canEditDailyKey, dailyGroups, dailyKeys, batchStats, checkDays, inCheckDay, dailyStats, keyOfSnapshots, withKey } from '../_shared/dailyTests.ts';
import { verifyInitData } from '../_shared/tgInitData.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';
import { asObject, isUuid, isUuidList } from '../_shared/validate.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
// Без токена подпись initData проверялась бы пустым ключом, который может вычислить кто угодно
if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');

const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const MAX_AGE_SEC = 24 * 3600;

const MAX_BODY = 512 * 1024;
/** Все действия: обычная работа (проверка бланков — 2 запроса на работу) укладывается с большим запасом */
const LIMIT_ALL = { windowSec: 60, max: 180 };
/** Действия, после которых бот присылает файл */
const LIMIT_SEND = { windowSec: 600, max: 30 };
const SEND_ACTIONS = new Set(['generate', 'resend', 'daily_send', 'blank_send']);

// CORS добавляет обёртка Deno.serve (внизу файла)
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// ---------------- Данные ----------------
type Counts = { test: number; matching: number; open: number };
const zero = (): Counts => ({ test: 0, matching: 0, open: 0 });

async function subjectList(user: { id: string; role?: string }) {
  const [{ data }, allowed] = await Promise.all([
    sb.from('subjects').select('id, name').eq('is_deleted', false).order('name'),
    allowedSubjectIds(sb, user),
  ]);
  return (data ?? []).filter((s: any) => !allowed || allowed.includes(s.id));
}

// Главы и темы предмета с числом вопросов каждого вида (счётчики считает база одним запросом)
async function tree(subjectId: string) {
  const [chRes, cntRes] = await Promise.all([
    sb.from('chapters').select('id, name').eq('subject_id', subjectId).eq('is_deleted', false).order('order_index'),
    sb.rpc('question_counts', { p_subject_id: subjectId }),
  ]);
  if (chRes.error) throw chRes.error;
  if (cntRes.error) throw cntRes.error;
  const chapters = chRes.data ?? [];
  const { data: topics, error: tErr } = chapters.length
    ? await sb.from('topics').select('id, name, chapter_id').in('chapter_id', chapters.map((c: any) => c.id)).eq('is_deleted', false).order('order_index')
    : { data: [] as any[], error: null };
  if (tErr) throw tErr;
  const chById = new Map(chapters.map((c: any) => [c.id, { id: c.id, name: c.name, counts: zero(), topics: [] as any[] }]));
  const tById = new Map<string, any>();
  for (const t of topics ?? []) {
    const ch = chById.get(t.chapter_id);
    if (!ch) continue;
    const row = { id: t.id, name: t.name, counts: zero() };
    ch.topics.push(row);
    tById.set(t.id, row);
  }
  for (const r of cntRes.data ?? []) {
    const ch = chById.get(r.chapter_id);
    const tp = r.topic_id ? tById.get(r.topic_id) : null;
    for (const c of [ch?.counts, tp?.counts]) {
      if (c && (r.type === 'test' || r.type === 'matching' || r.type === 'open')) c[r.type as keyof Counts] += r.cnt;
    }
  }
  return [...chById.values()];
}

// ---------------- Разбор запроса генерации ----------------
const isIds = (v: unknown, max: number): v is string[] => isUuidList(v, max, true);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : NaN);

function parseGenerate(b: any, limits: Limits): { error: string } | { subjectId: string; chapterIds: string[]; topicIds: string[]; settings: T.Settings; lang: 'ru' | 'tg' | 'both' } {
  if (!isUuid(b.subjectId)) return { error: 'Не выбран предмет' };
  if (!isIds(b.chapterIds, 500) || !b.chapterIds.length) return { error: 'Выберите хотя бы одну главу' };
  const topicIds = b.topicIds === undefined ? [] : b.topicIds;
  if (!isIds(topicIds, 2000)) return { error: 'Некорректный список тем' };
  const st = b.settings ?? {};
  const settings: T.Settings = {
    testCount: int(st.testCount),
    matchingCount: int(st.matchingCount),
    openCount: int(st.openCount),
    ticketCount: int(st.ticketCount),
    shuffleOptions: bool(st.shuffleOptions, true),
    shuffleMatching: bool(st.shuffleMatching, true),
    title: (typeof st.title === 'string' ? st.title : '').trim().slice(0, 100) || T.DEFAULT_SETTINGS.title,
  };
  if ([settings.testCount, settings.matchingCount, settings.openCount, settings.ticketCount].some((n) => Number.isNaN(n) || n < 0)) {
    return { error: 'Некорректное число вопросов или билетов' };
  }
  const bad = T.checkSettings(settings, limits);
  if (bad) return { error: bad };
  if (b.lang !== 'ru' && b.lang !== 'tg' && b.lang !== 'both') return { error: 'Выберите язык' };
  return { subjectId: b.subjectId, chapterIds: b.chapterIds, topicIds, settings, lang: b.lang };
}

// ---------------- Проверка бланков ----------------
/** Бланки для печати: файлы лежат в репозитории (public/blanks); бот берёт их с GitHub по фиксированному адресу */
const BLANK_FILES: Record<string, string> = {
  'chem-27': 'Бланк химия 27', 'phys-27': 'Бланк физика 27', 'math-27': 'Бланк математика 27',
  'bio-26': 'Бланк биология 26', 'bioday-26': 'Бланк биология ежедневный', 'taj-26': 'Бланк таджикский язык 26', 'hist-26': 'Бланк история 26',
  'law-26': 'Бланк право 26', 'eng-26': 'Бланк английский язык 26', 'chemphys-12': 'Бланк химия-физика-математика 12',
};
const BLANKS_URL = 'https://raw.githubusercontent.com/nodir2511/testgenerator/main/public/blanks';

/** Сколько примеров каждой цифры хранить; более старые удаляются при сохранении новых */
const MAX_DIGIT_SAMPLES = 2000;
const LAYOUT_IDS = ['chem', 'phys', 'bio', 'taj', 'chemphys', 'bioday'];

async function batchKeys(userId: string, batchId: string) {
  const { data: batch } = await sb.from('ticket_batches').select('id, title, created_by, generation_params').eq('id', batchId).maybeSingle();
  if (!batch || batch.created_by !== userId || batch.generation_params?.source === 'cluster') return null;
  await sb.from('ticket_batches').update({ last_used_at: new Date().toISOString() }).eq('id', batchId).lt('last_used_at', new Date(Date.now() - 3600_000).toISOString()); // автоочистка забытых наборов
  const { data: rows, error } = await sb.from('tickets')
    .select('ticket_number, questions:ticket_questions(order_index, question_snapshot)')
    .eq('batch_id', batchId).order('ticket_number');
  if (error || !rows?.length) return null;
  const tickets = rows.map((t: any) => ({ number: t.ticket_number as number, ...keyOfSnapshots([...(t.questions ?? [])].sort((x: any, y: any) => x.order_index - y.order_index).map((q: any) => q.question_snapshot)) }));
  return { title: batch.title as string, tickets };
}


// Ежедневный тест: проверка видимости и активности, ключи по вариантам. null — теста нет или он недоступен.
async function loadDaily(user: { id: string; role?: string }, testId: string) {
  const { data: test } = await sb.from('daily_tests').select('id, subject_id, title, group_kind, slot, section, is_active, subject:subjects(name, is_deleted)').eq('id', testId).maybeSingle();
  if (!test || !test.is_active || test.subject?.is_deleted) return null;
  const allowed = await allowedSubjectIds(sb, user);
  if (allowed && !allowed.includes(test.subject_id)) return null;
  const { data: items } = await sb.from('daily_test_items').select('variant, position, question_id, snapshot').eq('test_id', testId);
  if (!items?.length) return null;
  const { comp, keys } = dailyKeys(items as any);
  const blank = blankFor(comp);
  return { test, items: items as any[], comp, keys, layouts: blank ? blank.layouts : null, allowed };
}

const NO_BLANK = (c: Composition) => `Для состава билета ${c.test}/${c.matching}/${c.open} нет бланка. Подходят: 18/2/7, 20/4/2 и 8/2/2 (тесты / соответствия / открытые).`;
const isLetter = (v: unknown) => v === null || (typeof v === 'string' && /^[A-D]$/.test(v));
const isDigit5 = (v: unknown) => v === null || (typeof v === 'string' && /^[1-5]$/.test(v));

// Ответы приходят от приложения: проверяем форму, чтобы в базу не попал мусор
function cleanAnswers(a: any, comp: Composition): Answers | null {
  if (!a || !Array.isArray(a.tests) || !Array.isArray(a.matching) || !Array.isArray(a.open)) return null;
  if (a.tests.length !== comp.test || a.matching.length !== comp.matching || a.open.length !== comp.open) return null;
  if (!a.tests.every(isLetter)) return null;
  if (!a.matching.every((r: unknown) => Array.isArray(r) && r.length === MATCHING_ROWS && r.every(isDigit5))) return null;
  if (!a.open.every((v: unknown) => typeof v === 'string' && /^\d{0,5}$/.test(v))) return null;
  return { tests: a.tests, matching: a.matching, open: a.open } as Answers; // лишние поля в базу не идут
}

function cleanKey(k: any, comp: Composition): TicketKey | null {
  if (!k || !Array.isArray(k.tests) || !Array.isArray(k.matching) || !Array.isArray(k.open)) return null;
  if (k.tests.length !== comp.test || k.matching.length !== comp.matching || k.open.length !== comp.open) return null;
  if (!k.tests.every(isLetter)) return null;
  if (!k.matching.every((r: unknown) => Array.isArray(r) && r.length === MATCHING_ROWS && r.every(isDigit5))) return null;
  if (!k.open.every((v: unknown) => v === null || (typeof v === 'string' && /^\d{1,5}$/.test(v)))) return null;
  return { tests: k.tests, matching: k.matching, open: k.open } as TicketKey;
}

async function tgSend(chat: number, text: string) {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text }),
  }).catch(() => {});
}

async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);

  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'Слишком большой запрос' }, 413);
    let parsed: unknown = null;
    try { parsed = JSON.parse(raw || '{}'); } catch { /* не JSON — пустой объект */ }
    const body = asObject(parsed);
    // подпись Telegram: в теле (`initData`, запрос без CORS-предпроверки) или в заголовке X-Tg-Init-Data
    const initData = typeof body.initData === 'string' ? body.initData : (req.headers.get('X-Tg-Init-Data') ?? '');
    const tgUser = await verifyInitData(initData, BOT_TOKEN, MAX_AGE_SEC);
    if (!tgUser) {
      await logSecurityEvent(sb, { kind: 'bad_init_data', fn: 'tg-app', ip: clientIp(req), details: { action: String(body.action ?? '').slice(0, 40), empty: !initData } });
      return json({ error: 'bad_init_data', message: 'Откройте приложение из Telegram.' }, 401);
    }
    // Счётчик запросов — параллельно с поиском аккаунта, без лишнего ожидания
    const [user, withinLimit] = await Promise.all([linkedUser(sb, tgUser.id), rateLimitOk(sb, `tg-app:${tgUser.id}`, LIMIT_ALL)]);
    const sendOk = withinLimit && (!SEND_ACTIONS.has(body.action) || await rateLimitOk(sb, `tg-app-send:${tgUser.id}`, LIMIT_SEND));
    if (!withinLimit || !sendOk) {
      await logSecurityEvent(sb, { kind: 'rate_limited', fn: 'tg-app', tgId: tgUser.id, userId: user?.id ?? null, ip: clientIp(req), details: { action: String(body.action ?? '').slice(0, 40) } });
      return json({ error: RATE_LIMITED_TEXT }, 429);
    }
    if (!user) {
      return json({
        error: 'not_linked',
        message: 'Аккаунт не привязан. На сайте нажмите значок Telegram, получите код и отправьте боту: /start КОД',
      }, 403);
    }

    switch (body?.action) {
      case 'me':
        {
        const [subjects, limits] = await Promise.all([subjectList(user), limitsFor(sb, user)]);
        return json({ name: user.full_name || user.email, subjects, limits });
      }
      case 'history': {
        const { data } = await sb.from('ticket_batches').select('id, title, created_at, subject_id, generation_params, subject:subjects(name)')
          .eq('created_by', user.id).order('created_at', { ascending: false }).limit(24);
        // Кластерные экзамены в историю бота не попадают
        return json({ batches: (data ?? []).filter((b: any) => b.generation_params?.source !== 'cluster').slice(0, 8) });
      }
      case 'tree': {
        if (!isUuid(body.subjectId)) return json({ error: 'Не выбран предмет' }, 400);
        const allowed = await allowedSubjectIds(sb, user);
        if (allowed && !allowed.includes(body.subjectId)) return json({ error: 'Этот предмет вам не назначен' }, 403);
        return json({ chapters: await tree(body.subjectId) });
      }
      case 'generate': {
        const limits = await limitsFor(sb, user);
        const p = parseGenerate(body, limits);
        if ('error' in p) return json({ error: p.error }, 400);
        const chat = tgUser.id;
        // Ждём, пока файл уйдёт в чат: приложение показывает итог (успех или причину ошибки)
        try {
          const r = await generateAndSend({
            sb, botToken: BOT_TOKEN, chat, user, lang: p.lang, settings: p.settings, source: 'telegram-app',
            sel: { subjectId: p.subjectId, chapterIds: p.chapterIds, topicIds: p.topicIds },
            onNotes: (notes) => tgSend(chat, `ℹ️ Вопросов не хватает, билеты составлены из того, что есть:\n• ${notes.join('\n• ')}`),
          });
          return json({ ok: true, missingAnswers: r.missingAnswers, keySent: r.keySent });
        } catch (e) {
          console.error('tg-app generate failed', e);
          await logServerError(sb, 'tg-app', 'generate', e, user.id);
          return json({ error: userMessage(e, 'Не удалось создать билеты') }, 422);
        }
      }
      case 'resend': {
        if (!isUuid(body.batchId)) return json({ error: 'Не выбран набор' }, 400);
        const lang = body.lang === 'ru' || body.lang === 'tg' || body.lang === 'both' ? body.lang : undefined;
        try {
          const r = await resendBatch({ sb, botToken: BOT_TOKEN, chat: tgUser.id, user, batchId: body.batchId, lang });
          return json({ ok: true, missingAnswers: r.missingAnswers, keySent: r.keySent });
        } catch (e) {
          console.error('tg-app resend failed', e);
          await logServerError(sb, 'tg-app', 'resend', e, user.id);
          return json({ error: userMessage(e, 'Не удалось отправить файл') }, 422);
        }
      }
      // Проверка бланков по фото. Наборы — только свои; бланк подбирается по составу билета.
      case 'check_sets': {
        // Поиск q: по названию, предмету и дате (дд.мм.гггг или гггг-мм-дд) среди последних 200 наборов
        const q = typeof body.q === 'string' ? body.q.trim().toLowerCase().slice(0, 60) : '';
        const { data } = await sb.from('ticket_batches').select('id, title, created_at, generation_params, subject:subjects(name)')
          .eq('created_by', user.id).order('created_at', { ascending: false }).limit(q ? 200 : 30);
        const sets = (data ?? []).filter((b: any) => b.generation_params?.source !== 'cluster').map((b: any) => {
          const p = b.generation_params ?? {};
          const comp = { test: p.test_count ?? 0, matching: p.matching_count ?? 0, open: p.open_count ?? 0 };
          return { id: b.id, title: b.title, createdAt: b.created_at, subject: b.subject?.name ?? '', tickets: p.ticket_count ?? null, comp, supported: !!blankFor(comp) };
        });
        const dmy = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
        const found = q ? sets.filter((s: any) => `${s.title} ${s.subject} ${dmy(s.createdAt)} ${s.createdAt.slice(0, 10)}`.toLowerCase().includes(q)) : sets;
        return json({ sets: found.slice(0, q ? 30 : 12) });
      }
      case 'check_key': {
        if (!isUuid(body.batchId)) return json({ error: 'Не выбран набор' }, 400);
        const r = await batchKeys(user.id, body.batchId);
        if (!r) return json({ error: 'Набор не найден' }, 404);
        const comp = r.tickets[0].comp;
        const blank = blankFor(comp);
        if (!blank) return json({ error: `Для состава билета ${comp.test}/${comp.matching}/${comp.open} нет бланка. Подходят: 18/2/7, 20/4/2 и 8/2/2 (тесты / соответствия / открытые).` }, 422);
        return json({ title: r.title, comp, layouts: blank.layouts, tickets: r.tickets.map((t) => ({ number: t.number, key: t.key })) });
      }
      case 'check_save': {
        const comp = { test: int(body.comp?.test), matching: int(body.comp?.matching), open: int(body.comp?.open) };
        if (!blankFor(comp)) return json({ error: 'Некорректный состав бланка' }, 400);
        const layout = typeof body.layout === 'string' && LAYOUT_IDS.includes(body.layout) ? body.layout : null;
        if (!layout) return json({ error: 'Неизвестный бланк' }, 400);
        const answers = cleanAnswers(body.answers, comp);
        if (!answers) return json({ error: 'Некорректные ответы' }, 400);
        let key: TicketKey | null = null;
        let batchId: string | null = null;
        let ticketNumber: number | null = null;
        let dailyTestId: string | null = null;
        let dailySession: string | null = null;
        let qids: (string | null)[] | null = null;
        if (isUuid(body.dailyTestId)) {
          if (!isUuid(body.sessionId)) return json({ error: 'Съёмка не начата. Откройте тест заново.' }, 400);
          const d = await loadDaily(user, body.dailyTestId);
          if (!d) return json({ error: 'Тест не найден' }, 404);
          const variant = int(body.ticketNumber);
          const k = d.keys[variant];
          if (!k) return json({ error: 'Вариант не найден в тесте' }, 404);
          if (d.comp.test !== comp.test || d.comp.matching !== comp.matching || d.comp.open !== comp.open) return json({ error: 'Некорректный состав бланка' }, 400);
          key = k; ticketNumber = variant; dailyTestId = body.dailyTestId; dailySession = body.sessionId;
          qids = d.items.filter((i: any) => i.variant === variant).sort((a: any, b: any) => a.position - b.position).map((i: any) => i.question_id ?? null);
        } else if (body.batchId) {
          if (!isUuid(body.batchId)) return json({ error: 'Не выбран набор' }, 400);
          // Ключ берём из базы, а не от приложения
          const r = await batchKeys(user.id, body.batchId);
          const t = r?.tickets.find((x) => x.number === int(body.ticketNumber));
          if (!t) return json({ error: 'Билет не найден в наборе' }, 404);
          key = t.key; batchId = body.batchId; ticketNumber = t.number;
        } else {
          key = cleanKey(body.key, comp);
          ticketNumber = Number.isInteger(body.ticketNumber) && body.ticketNumber >= 0 && body.ticketNumber <= 10000 ? body.ticketNumber : null;
        }
        if (!key) return json({ error: 'Некорректный ключ' }, 400);
        const score = scoreAnswers(key, answers);
        const student = (typeof body.student === 'string' ? body.student : '').trim().slice(0, 120);
        // Предел на сутки: одна учётная запись не должна раздувать таблицу
        const { count: savedToday } = await sb.from('omr_checks').select('id', { count: 'exact', head: true })
          .eq('user_id', user.id).gte('created_at', new Date(Date.now() - 86400000).toISOString());
        if ((savedToday ?? 0) >= 2000) return json({ error: 'За сутки сохранено слишком много проверок. Продолжите завтра.' }, 429);
        const { data, error } = await sb.from('omr_checks').insert({
          user_id: user.id, batch_id: batchId, ticket_number: ticketNumber, student, layout,
          ...(dailyTestId ? { daily_test_id: dailyTestId, daily_session: dailySession } : {}),
          score: score.score, max_score: score.max, details: { answers, key, ok: { tests: score.tests, matching: score.matching, open: score.open }, ...(qids ? { qids } : {}) },
        }).select('id, created_at').single();
        if (error) {
          console.error('tg-app check_save', error);
          return json({ error: 'Не удалось сохранить результат' }, 500);
        }
        return json({ ok: true, id: data.id, score: score.score, max: score.max || maxPoints(comp) });
      }
      // ---------------- Ежедневные тесты ----------------
      case 'daily_tree': {
        const [subjects, { data: tests }, { data: mineRows }] = await Promise.all([
          subjectList(user),
          sb.from('daily_tests').select('id, subject_id, group_kind, slot, section, title, order_index, comp').eq('is_active', true),
          sb.from('user_subjects').select('subject_id').eq('user_id', user.id),
        ]);
        const bySubject = new Map<string, any[]>();
        for (const t of tests ?? []) (bySubject.get(t.subject_id) ?? bySubject.set(t.subject_id, []).get(t.subject_id)!).push(t);
        const out = subjects.map((s: any) => {
          const list = bySubject.get(s.id) ?? [];
          // sections — для мини-приложения до шага «время группы» (разделы всех групп подряд); новое читает slots
          const groups = dailyGroups(list).map((g) => ({ ...g, sections: g.slots.flatMap((x) => x.sections) }));
          return { id: s.id, name: s.name, groups };
        });
        return json({ subjects: out, mine: (mineRows ?? []).map((r: any) => r.subject_id) });
      }
      case 'daily_key': {
        if (!isUuid(body.testId)) return json({ error: 'Тест не найден' }, 404);
        const d = await loadDaily(user, body.testId);
        if (!d) return json({ error: 'Тест не найден' }, 404);
        if (!d.layouts) return json({ error: NO_BLANK(d.comp) }, 422);
        const assigned = user.role === 'subject_admin' ? d.allowed : null;
        return json({
          title: d.test.title, subject: d.test.subject?.name ?? '', subjectId: d.test.subject_id, comp: d.comp, layouts: d.layouts, keys: d.keys,
          canEdit: canEditDailyKey(user, d.test.subject_id, assigned),
        });
      }
      case 'daily_stats': {
        if (!isUuid(body.sessionId)) return json({ count: 0, rows: [] });
        const { data: checks, error } = await sb.from('omr_checks').select('daily_test_id, ticket_number, details').eq('user_id', user.id).eq('daily_session', body.sessionId).order('created_at', { ascending: true });
        if (error) return json({ error: 'Не удалось загрузить разбор' }, 500);
        if (!checks?.length) return json({ count: 0, rows: [] });
        const testId = checks[0].daily_test_id as string;
        const d = await loadDaily(user, testId);
        if (!d) return json({ error: 'Тест недоступен' }, 404);
        const used = checks.filter((c: any) => c.daily_test_id === testId);
        const rows = dailyStats(
          used.map((c: any) => ({ ticket: c.ticket_number, answers: c.details?.answers, ok: c.details?.ok })),
          d.items,
        );
        return json({ testId, title: d.test.title, count: used.length, rows });
      }
      // Разбор набора билетов по месту в билете: у учеников разные варианты, поэтому места (и темы) складываются
      case 'batch_stats': {
        if (!isUuid(body.batchId)) return json({ count: 0, rows: [] });
        const { data: batch } = await sb.from('ticket_batches').select('id, title, created_by, generation_params').eq('id', body.batchId).maybeSingle();
        if (!batch || batch.created_by !== user.id || batch.generation_params?.source === 'cluster') return json({ error: 'Набор не найден' }, 404);
        const [{ data: checks, error: e1 }, { data: tickets, error: e2 }] = await Promise.all([
          sb.from('omr_checks').select('ticket_number, details, created_at').eq('user_id', user.id).eq('batch_id', body.batchId).order('created_at', { ascending: false }).limit(2000),
          sb.from('tickets').select('ticket_number, questions:ticket_questions(order_index, question_id, question_snapshot)').eq('batch_id', body.batchId),
        ]);
        if (e1 || e2) return json({ error: 'Не удалось загрузить разбор' }, 500);
        if (!checks?.length) return json({ title: batch.title, count: 0, rows: [], days: [] });
        const tz = Number.isFinite(body.tzOffset) ? Math.max(-840, Math.min(840, Math.trunc(body.tzOffset))) : 0;
        const days = checkDays(checks.map((c: any) => c.created_at), tz);
        const day = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;
        const picked = day ? checks.filter((c: any) => inCheckDay(c.created_at, day, tz)) : checks;
        const items = (tickets ?? []).flatMap((t: any) => (t.questions ?? []).map((q: any) => ({
          variant: t.ticket_number as number, position: q.order_index as number, question_id: (q.question_id ?? null) as string | null, snapshot: q.question_snapshot,
        })));
        const rows = batchStats(
          picked.filter((c: any) => c.details?.answers && c.details?.ok).map((c: any) => ({ ticket: c.ticket_number, answers: c.details.answers, ok: c.details.ok })),
          items,
        );
        return json({ title: batch.title, count: picked.length, rows, days });
      }
      case 'daily_send': {
        if (!isUuid(body.testId)) return json({ error: 'Тест не найден' }, 404);
        if (body.lang !== 'ru' && body.lang !== 'tg' && body.lang !== 'both') return json({ error: 'Выберите язык' }, 400);
        if (body.what !== 'test' && body.what !== 'key') return json({ error: 'Выберите, что отправить' }, 400);
        const d = await loadDaily(user, body.testId);
        if (!d) return json({ error: 'Тест не найден' }, 404);
        const byVariant = new Map<number, any[]>();
        for (const it of d.items) (byVariant.get(it.variant) ?? byVariant.set(it.variant, []).get(it.variant)!).push(it);
        const tickets = [...byVariant.entries()].sort((a, b) => a[0] - b[0]).map(([variant, list]) => ({
          ticketNumber: variant,
          questions: list.sort((a: any, b: any) => a.position - b.position).map((i: any) => ({ question_snapshot: i.snapshot })),
        }));
        // Название группы — только если у предмета есть и интенсив, и стандарт
        const { data: kinds } = await sb.from('daily_tests').select('group_kind').eq('subject_id', d.test.subject_id).eq('is_active', true).neq('group_kind', d.test.group_kind).limit(1);
        const group = kinds?.length ? (d.test.group_kind === 'intensive' ? 'Интенсив' : 'Стандарт') : null;
        const { data: gotLock } = await sb.rpc('acquire_generation_lock', { p_user: user.id, p_ttl_seconds: 180 });
        if (gotLock === false) return json({ error: 'Предыдущая генерация ещё выполняется. Подождите минуту.' }, 429);
        try {
          await deliverBatch({
            sb, botToken: BOT_TOKEN, chat: tgUser.id, lang: body.lang, subjectId: d.test.subject_id,
            title: `${d.test.title} (${[group, d.test.slot, d.test.section].filter(Boolean).join(', ')})`, chapterIds: [], topicIds: [], tickets,
            parts: body.what === 'key' ? 'key' : 'tickets',
          });
          return json({ ok: true });
        } catch (e) {
          console.error('tg-app daily_send failed', e);
          await logServerError(sb, 'tg-app', 'daily_send', e, user.id);
          return json({ error: userMessage(e, 'Не удалось отправить файл') }, 422);
        } finally {
          await sb.from('generation_locks').delete().eq('user_id', user.id);
        }
      }
      case 'daily_key_save': {
        if (!isUuid(body.testId)) return json({ error: 'Тест не найден' }, 404);
        const d = await loadDaily(user, body.testId);
        if (!d) return json({ error: 'Тест не найден' }, 404);
        const assigned = user.role === 'subject_admin' ? d.allowed : null;
        if (!canEditDailyKey(user, d.test.subject_id, assigned)) return json({ error: 'Править ключ могут только админы по этому предмету' }, 403);
        const variant = Number(body.variant);
        const list = d.items.filter((i: any) => i.variant === variant).sort((a: any, b: any) => a.position - b.position);
        if (!Number.isInteger(variant) || !list.length) return json({ error: 'Вариант не найден' }, 400);
        const key = cleanKey(body.key, d.comp);
        if (!key) return json({ error: 'Некорректный ключ' }, 400);
        const before = d.keys[variant];
        const snaps = withKey(list.map((i: any) => i.snapshot), key);
        const { error: upErr } = await sb.from('daily_test_items').upsert(
          list.map((it: any, i: number) => ({ test_id: body.testId, variant, position: it.position, question_id: it.question_id, snapshot: snaps[i] })),
          { onConflict: 'test_id,variant,position' },
        );
        if (upErr) { console.error('tg-app daily_key_save', upErr); return json({ error: 'Не удалось сохранить ключ' }, 500); }
        const newKey = keyOfSnapshots(snaps).key;
        const { error: auditErr } = await sb.from('audit_logs').insert({ user_id: user.id, action: 'daily_key_edit', entity_type: 'daily_test', entity_id: body.testId, details: { variant, before, after: newKey } });
        if (auditErr) console.error('tg-app daily_key_save audit', auditErr);
        const rescored: Array<{ id: string; score: number; max: number }> = [];
        if (isUuid(body.sessionId)) {
          const { data: checks } = await sb.from('omr_checks').select('id, details')
            .eq('user_id', user.id).eq('daily_session', body.sessionId).eq('daily_test_id', body.testId).eq('ticket_number', variant);
          for (const c of checks ?? []) {
            const answers = c.details?.answers;
            if (!answers) continue;
            const r = scoreAnswers(newKey, answers);
            const { error } = await sb.from('omr_checks').update({ score: r.score, max_score: r.max, details: { ...c.details, key: newKey, ok: { tests: r.tests, matching: r.matching, open: r.open } } }).eq('id', c.id);
            if (error) console.error('tg-app daily_key_save rescore', error);
            else rescored.push({ id: c.id, score: r.score, max: r.max });
          }
        }
        const { keys } = dailyKeys(d.items.map((i: any) => i.variant === variant ? { ...i, snapshot: snaps[list.indexOf(i)] } : i));
        return json({ ok: true, keys, rescored });
      }
      case 'daily_sessions': {
        if (!isUuid(body.testId)) return json({ sessions: [] });
        const { data, error } = await sb.from('omr_checks').select('daily_session, created_at, score, max_score')
          .eq('user_id', user.id).eq('daily_test_id', body.testId).not('daily_session', 'is', null).order('created_at', { ascending: false }).limit(2000);
        if (error) return json({ error: 'Не удалось загрузить съёмки' }, 500);
        const m = new Map<string, { id: string; at: string; count: number; sum: number; max: number }>();
        for (const r of data ?? []) {
          const e = m.get(r.daily_session) ?? { id: r.daily_session, at: r.created_at, count: 0, sum: 0, max: 0 };
          e.count++; e.sum += r.score ?? 0; e.max = Math.max(e.max, r.max_score ?? 0);
          if (r.created_at < e.at) e.at = r.created_at;
          m.set(r.daily_session, e);
        }
        const sessions = [...m.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20)
          .map((e) => ({ id: e.id, at: e.at, count: e.count, avg: Math.round((e.sum / e.count) * 10) / 10, max: e.max }));
        return json({ sessions });
      }
      case 'check_list': {
        let q = sb.from('omr_checks').select('id, created_at, student, ticket_number, score, max_score, batch_id').eq('user_id', user.id).order('created_at', { ascending: false }).limit(300);
        if (body.batchId) {
          if (!isUuid(body.batchId)) return json({ error: 'Не выбран набор' }, 400);
          q = q.eq('batch_id', body.batchId);
        }
        const { data, error } = await q;
        if (error) return json({ error: 'Не удалось загрузить результаты' }, 500);
        return json({ checks: data ?? [] });
      }
      // Одна сохранённая проверка с ответами и ключом — только своя
      case 'check_get': {
        if (!isUuid(body.id)) return json({ error: 'Не выбрана работа' }, 400);
        const { data, error } = await sb.from('omr_checks').select('id, created_at, student, ticket_number, score, max_score, details').eq('id', body.id).eq('user_id', user.id).maybeSingle();
        if (error) return json({ error: 'Не удалось загрузить работу' }, 500);
        if (!data) return json({ error: 'Работа не найдена' }, 404);
        return json({ check: data });
      }
      case 'check_delete': {
        if (!isUuid(body.id)) return json({ error: 'Не выбрана работа' }, 400);
        const { error } = await sb.from('omr_checks').delete().eq('id', body.id).eq('user_id', user.id);
        if (error) return json({ error: 'Не удалось удалить результат' }, 500);
        return json({ ok: true });
      }
      // Картинки цифр: общий набор для подсказок; без имён, только 14×14 пикселей и цифра
      case 'digits_get': {
        const per = 60;
        const parts = await Promise.all(Array.from({ length: 10 }, (_, d) =>
          sb.from('omr_digit_samples').select('px').eq('digit', d).order('id', { ascending: false }).limit(per)
            .then((r: any) => (r.data ?? []).map((x: any) => ({ d, px: x.px })))));
        return json({ samples: parts.flat() });
      }
      case 'digits_save': {
        const list = Array.isArray(body.samples) ? body.samples.slice(0, 40) : [];
        const rows: Array<{ user_id: string; digit: number; px: string; layout: string | null; cell: string | null; fixed: boolean }> = [];
        const layout = typeof body.layout === 'string' && LAYOUT_IDS.includes(body.layout) ? body.layout : null;
        for (const s of list) {
          const d = s?.d, px = s?.px;
          if (!Number.isInteger(d) || d < 0 || d > 9 || typeof px !== 'string' || !/^[A-Za-z0-9+/]{262}==$/.test(px)) continue;
          const cell = typeof s?.g === 'string' && /^[A-Za-z0-9+/]{1195}=$/.test(s.g) ? s.g : null; // вырезка 28×32 для обучения
          rows.push({ user_id: user.id, digit: d, px, layout, cell, fixed: s?.w === true });
        }
        if (!rows.length) return json({ ok: true, saved: 0 });
        const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        const { count } = await sb.from('omr_digit_samples').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
        if ((count ?? 0) + rows.length > 500) return json({ ok: true, saved: 0, capped: true });
        const { error } = await sb.from('omr_digit_samples').insert(rows);
        if (error) {
          console.error('tg-app digits_save', error);
          return json({ error: 'Не удалось сохранить' }, 500);
        }
        // Автоочистка: на каждую цифру оставляем MAX_DIGIT_SAMPLES свежих примеров, старые удаляем
        for (const d of new Set(rows.map((r) => r.digit))) {
          const { data: old } = await sb.from('omr_digit_samples').select('id').eq('digit', d).order('id', { ascending: false }).range(MAX_DIGIT_SAMPLES, MAX_DIGIT_SAMPLES).limit(1);
          if (old?.[0]) await sb.from('omr_digit_samples').delete().eq('digit', d).lte('id', old[0].id);
        }
        return json({ ok: true, saved: rows.length });
      }
      // Шаблон бланка в чат с ботом
      case 'blank_send': {
        const name = typeof body.file === 'string' && Object.hasOwn(BLANK_FILES, body.file) ? BLANK_FILES[body.file] : undefined;
        if (!name) return json({ error: 'Неизвестный шаблон' }, 400);
        const res = await fetch(`${BLANKS_URL}/${body.file}.pdf`).catch(() => null);
        if (!res?.ok) return json({ error: 'Не удалось получить файл шаблона. Попробуйте ещё раз.' }, 502);
        try {
          await sendDocument(BOT_TOKEN, tgUser.id, new Uint8Array(await res.arrayBuffer()), `${name}.pdf`, `🖨️ ${name}. Печать на A4, масштаб 100 %.`);
        } catch (e) {
          console.error('tg-app blank_send', e);
          await logServerError(sb, 'tg-app', 'blank_send', e, user.id);
          return json({ error: userMessage(e, 'Не удалось отправить файл') }, 422);
        }
        return json({ ok: true });
      }
      // Чистка собранных цифр — только главный админ
      case 'digits_admin':
      case 'digits_admin_delete':
      case 'digits_admin_relabel': {
        const { data: prof } = await sb.from('profiles').select('role, is_owner').eq('id', user.id).maybeSingle();
        if (!(prof?.is_owner && prof?.role === 'admin')) {
          if (body.action === 'digits_admin') return json({ owner: false });
          return json({ error: 'Только для главного админа' }, 403);
        }
        const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x: unknown) => Number.isInteger(x)).slice(0, 200);
        if (body.action === 'digits_admin_delete') {
          if (ids.length) await sb.from('omr_digit_samples').delete().in('id', ids);
          return json({ ok: true, deleted: ids.length });
        }
        if (body.action === 'digits_admin_relabel') {
          if (!Number.isInteger(body.digit) || body.digit < 0 || body.digit > 9) return json({ error: 'Некорректная цифра' }, 400);
          if (ids.length) await sb.from('omr_digit_samples').update({ digit: body.digit }).in('id', ids);
          return json({ ok: true, changed: ids.length });
        }
        const counts = await Promise.all(Array.from({ length: 10 }, (_, d) =>
          sb.from('omr_digit_samples').select('id', { count: 'exact', head: true }).eq('digit', d).then((r: any) => r.count ?? 0)));
        let items: unknown[] | undefined;
        if (Number.isInteger(body.digit) && body.digit >= 0 && body.digit <= 9) {
          const { data } = await sb.from('omr_digit_samples').select('id, px, created_at').eq('digit', body.digit).order('id', { ascending: false }).limit(150);
          items = data ?? [];
        }
        return json({ owner: true, counts, items });
      }
      default:
        return json({ error: 'Неизвестное действие' }, 400);
    }
  } catch (err) {
    console.error('tg-app', err);
    await logServerError(sb, 'tg-app', '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});
