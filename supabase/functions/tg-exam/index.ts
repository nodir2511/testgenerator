// Edge Function: tg-exam
//
// «Билеты классу»: ученик проходит билет набора на странице /tg/exam внутри Telegram,
// преподаватель рассылает разбор и получает ссылку и итог в бот.
//
// Ученик (поле initData в теле или заголовок X-Tg-Init-Data, подпись Telegram): open, start, save, focus, ping, copy, advance, submit, review.
//   Защита идущего билета (deviceGate): «только с телефона» (exam_links.phone_only — платформа Telegram из запроса),
//   одно устройство (метка device из запроса привязывается к попытке при первом открытии идущего билета, с другого
//   устройства — отказ other_device; привязку снимает преподаватель: RPC exam_attempt_device_reset с сайта).
//   ping — сигнал связи раз в 15 с (RPC exam_attempt_ping): долгий разрыв без записанного ухода — «не на связи».
//     Вместе с ним едет журнал сигналов телефона (events → RPC exam_attempt_signals, только для разбора).
//   win в любом запросе — замер окна Telegram (noteWin → exam_attempts.client_info, когда изменился): уменьшенное окно
//     (плавающее, экран пополам) страница сама засчитывает уходом через focus, а преподаватель видит причину по замеру.
//   exam_links.no_late — после начала сессии start новых учеников не принимает (late_closed).
//   При no_back ученик получает только текущий вопрос (noBackQuestions); следующий приходит в ответе advance.
//   focus — ученик ушёл со страницы билета или вернулся (RPC exam_attempt_focus); преподаватель видит это в таблице запуска.
//   При правиле о выходах новый выход сжигает вопрос, который был на экране (q; RPC exam_attempt_burn): ответ на него
//   больше не меняется (save — 409 question_burned).
//   Запуск с away_strict (галочка преподавателя при «Начать»): после focus и при open правило о выходах
//   (RPC exam_attempt_away_check, пороги AWAY_LIMIT_COUNT / AWAY_LIMIT_MS) может закрыть попытку — ученик видит
//   это правило заранее; преподаватель может вернуть его в билет (RPC exam_attempt_reopen с сайта).
//   copy — попытка скопировать текст билета (RPC exam_attempt_copy), преподаватель видит счётчик.
//   advance — ученик перешёл к следующему вопросу (RPC exam_attempt_advance); при exam_links.no_back («без возврата
//   к вопросам») save не принимает ответы на вопросы раньше exam_attempts.pos.
//   start — вход в зал ожидания (вариант, имя, язык); вопросы ученик получает только когда часы сервера дошли
//   до exam_links.session_start_at (преподаватель нажал «Начать»); конец у всех общий — effEnd(запуска).
//   Привязка к аккаунту сайта не нужна; личность — id из подписи. Данных tg-app здесь нет.
//   «Домашка» (exam_links.mode = 'homework'): срок начала opens_at..starts_until, зала ожидания и общего старта нет.
//   До срока ученик записывается (register → exam_invites, source 'registered'); в срок start создаёт попытку со
//   своим концом deadline_at = сейчас + duration_min (полные минуты, даже за концом срока; attemptWindow); после
//   срока — homework_over. Балл и разбор не отдаются (open: finished.pending, submit: pending, review: results_pending),
//   пока у запуска нет results_sent_at: итоги выдаёт releaseHomework, когда закончили все или запуск закрыт.
//   Ключи ответов (is_correct, correct_match_id, correct_numeric_answer) ученик получает только
//   в review — после сдачи и после того, как преподаватель отправил разбор. Баллы считает сервер.
// Преподаватель (Authorization: Bearer <JWT сайта>): review_send, link_send, invite_send, notify_closed, homework_release.
//   invite_send {code, tgIds} — ссылка запуска выбранным ученикам из общего списка прошлых (RPC exam_past_students);
//   каждый должен быть в попытках запусков автора; пишет exam_invites (source 'invited'). Прежний вид {code, from, ids}
//   (ученики одного прошлого запуска) пока принимается — для страницы сайта, выложенной до «Домашки».
//   homework_release {code} — после «Закрыть досрочно» выдать итоги домашки сразу → {ok, released}.
// Расписание (pg_cron, заголовок x-cron-secret = RELEASE_NOTIFY_SECRET): homework_tick — по каждой домашке без итогов
//   напоминания («открылась» / «скоро конец», reminderDue; отметка remind_*_at занимается атомарно) и выдача итогов.
//   Итоги уходят ровно один раз: update exam_links … where results_sent_at is null and (closed_at is not null or
//   starts_until <= now) returning — строку получает только один вызов (тик и homework_release одновременно — тоже).
//   Доступ: автор запуска (exam_links.created_by) или главный админ (profiles.is_owner).
//
// Таблицы exam_links и exam_attempts (supabase/sql/exam_links.sql) пишет только эта функция
// сервисным ключом; ответы и сдача — только через RPC exam_attempt_save / exam_attempt_close (атомарно в базе);
// запуск создаёт и закрывает сайт через RPC exam_link_create / exam_link_close.
//
// Защита: CORS только для сайта (_shared/cors.ts; страница /tg/exam открывается с адреса сайта); лимиты
// (RPC rate_limit_hit): ученик — 300 запросов в минуту на Telegram-аккаунт (опрос зала ожидания раз в 3 с,
// сохранение каждого ответа, уход со страницы), преподаватель — 30 в минуту; неверная подпись, неверный JWT
// и превышение лимита — в security_events.
// Деплой:  supabase functions deploy tg-exam --no-verify-jwt
// Секреты: TELEGRAM_BOT_TOKEN (тот же, что у telegram-bot); RELEASE_NOTIFY_SECRET (тот же, что у release-notify) — для homework_tick;
//          необязательно EXAM_URL (по умолчанию https://testgenerator-3s51.vercel.app/tg/exam).
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY задаёт сам Supabase.
// initData и токены не логируются.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { logServerError } from '../_shared/serverErrors.ts';
import {
  awayMs, awayUsed, AWAY_LIMIT_COUNT, AWAY_LIMIT_MS, chunkLines, cleanDevice, cleanPlatform, cleanSignals, cleanWin, sameWin, winEpochOf, burnTarget, burnedOf, deviceCheck, isPhonePlatform, noBackQuestions, noBackVisibleIndex, OFFLINE_GAP_MS, inviteTargets, inviteText, closedSummary, examLang, LINK_SEND_BUTTON, linkSendText, pickVariant, publicSnapshot, reviewButtonText, reviewHead, reviewJustSent, reviewLines, reviewSnapshot, scoreAttempt,
  sessionEnd, sessionPhase, shuffleOptions, tgPlain, ctxSelect, splitCtx, INVITE_MAX,
  attemptWindow, homeworkPhase, releaseDue, reminderDue, reminderTargets, homeworkInviteText, homeworkReminderText, homeworkResultText,
  type ExamAnswer, type ExamAnswers, type ExamQuestion,
} from '../_shared/exam.ts';
import { verifyInitData, type TgInitUser } from '../_shared/tgInitData.ts';
import { corsFor } from '../_shared/cors.ts';
import { clientIp, cronAuthorized, logSecurityEvent, rateLimitOk, RATE_LIMITED_TEXT } from '../_shared/security.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
// Без токена подпись initData проверялась бы пустым ключом, который может вычислить кто угодно
if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');
const EXAM_URL = Deno.env.get('EXAM_URL') || 'https://testgenerator-3s51.vercel.app/tg/exam';
// Секрет расписания (тот же, что у release-notify): homework_tick принимается только с заголовком x-cron-secret
const CRON_SECRET = Deno.env.get('RELEASE_NOTIFY_SECRET');

const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const MAX_AGE_SEC = 24 * 3600;
const MAX_BODY = 16 * 1024;
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const ID_MAX = 64;
const OPEN_MAX = 20;

const STUDENT_LIMIT = { windowSec: 60, max: 300 };
const TEACHER_LIMIT = { windowSec: 60, max: 30 };

// CORS добавляет обёртка Deno.serve (внизу файла). Браузер помнит разрешение предпроверки 10 минут
// (Access-Control-Max-Age): сообщение об уходе со страницы уходит одним запросом, без предварительного
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// ---------------- Данные ----------------
type Link = {
  code: string; batch_id: string; created_by: string; created_at: string; closes_at: string; closed_at: string | null;
  duration_min: number; review_sent_at: string | null; session_start_at: string | null; away_strict: boolean | null; no_back: boolean | null;
  phone_only: boolean | null; no_late: boolean | null;
  /** «В классе» (class) или «Домашка» (homework); у домашки срок начала opens_at..starts_until и итоги results_sent_at */
  mode: string | null; opens_at: string | null; starts_until: string | null; results_sent_at: string | null;
  remind_open_at: string | null; remind_close_at: string | null;
  batch: { title: string | null; generation_params: any; subject: { name: string | null } | null } | null;
};
type Attempt = {
  id: string; code: string; tg_user_id: number; student_name: string; ticket_id: string; started_at: string;
  deadline_at: string | null; finished_at: string | null; answers: ExamAnswers | null; score: number | null; max_score: number | null;
  lang: string | null;
  away_count: number | null; away_ms: number | null; away_base_count: number | null; away_base_ms: number | null; away_closed_at: string | null; pos: number | null;
  device_id: string | null; platform: string | null;
  /** последний замер окна Telegram с телефона (cleanWin) */
  client_info?: unknown;
  /** номер замера окна: растёт, когда преподаватель возвращает ученика в билет или сбрасывает замер */
  win_epoch?: number | null;
  /** попытки скопировать текст билета */
  copy_count?: number | null;
  /** вопросы, сгоревшие при выходе из билета (id мест в билете; burnedOf) */
  burned?: unknown;
  /** номер варианта — только у попытки из readAttempt (один join, без отдельного запроса к tickets) */
  ticket?: { ticket_number: number | null } | null;
};
type QCache = Map<string, ExamQuestion[]>;

const LINK_COLS = 'code, batch_id, created_by, created_at, closes_at, closed_at, duration_min, review_sent_at, session_start_at, away_strict, no_back, phone_only, no_late, mode, opens_at, starts_until, results_sent_at, remind_open_at, remind_close_at, batch:ticket_batches(title, generation_params, subject:subjects(name))';
const ATTEMPT_COLS = 'id, code, tg_user_id, student_name, ticket_id, started_at, deadline_at, finished_at, answers, score, max_score, lang, away_count, away_ms, away_base_count, away_base_ms, away_closed_at, pos, device_id, platform, client_info, win_epoch, copy_count, burned';
const ATTEMPT_VIEW_COLS = `${ATTEMPT_COLS}, ticket:tickets(ticket_number)`;

const ms = (iso: string | null | undefined) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? Infinity : t;
};
/** Время из базы → ISO (UTC) для страницы и текстов; пусто — пустая строка */
const isoOf = (v: string | null | undefined) => { const t = ms(v); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };
/** Ссылка принимает новых учеников и ответы: не закрыта преподавателем и не истекла */
const linkOpen = (l: Link, now: Date) => !l.closed_at && ms(l.closes_at) > now.getTime();
/**
 * Конец приёма ответов для всех попыток запуска (мс): раньшее из конца общей сессии
 * (session_start_at + duration_min), закрытия преподавателем и истечения ссылки.
 * Сессия не начата — только закрытие. Срок самой попытки (exam_attempts.deadline_at) не используется.
 */
const effEnd = (l: Link) => Math.min(sessionEnd(l)?.getTime() ?? Infinity, ms(l.closed_at), ms(l.closes_at));
type Phase = 'waiting' | 'countdown' | 'running' | 'ended';
/** Фаза запуска по часам сервера (никогда — по данным клиента) */
const phaseOf = (l: Link, now: Date): Phase => (now.getTime() >= effEnd(l) ? 'ended' : sessionPhase(l, now));
/** «Домашка»: каждый ученик начинает сам в срок opens_at..starts_until, у попытки свой конец (attemptWindow) */
const isHw = (l: Link) => l.mode === 'homework';
/** Состояние срока домашки (scheduled / open / over) по часам сервера */
const hwPhase = (l: Link, now: Date) => homeworkPhase({ opens_at: l.opens_at ?? '', starts_until: l.starts_until ?? '', closed_at: l.closed_at }, now);
/** Итоги домашки ещё не выданы: балл и разбор ученику не отдаются */
const hwPending = (l: Link) => isHw(l) && !l.results_sent_at;
/** Конец приёма ответов этой попытки (мс): в классе — effEnd(запуска), в домашке — свой deadline_at (раньше — закрытие) */
const attemptEnd = (l: Link, a: Attempt) => (isHw(l) ? attemptWindow(l, a).end : effEnd(l));
/** Запуск больше не принимает новых учеников: в классе — фаза ended, в домашке — срок кончился или закрыта */
const linkOver = (l: Link, now: Date) => (isHw(l) ? hwPhase(l, now) === 'over' : phaseOf(l, now) === 'ended');
/** Состояние незавершённой попытки = фаза запуска (домашка — идёт до своего конца); сданная — finished; приём закончен — expired */
const stateOf = (a: Attempt, l: Link, now: Date): 'finished' | 'expired' | Exclude<Phase, 'ended'> => {
  if (a.finished_at) return 'finished';
  if (isHw(l)) return now.getTime() >= attemptEnd(l, a) ? 'expired' : 'running';
  const p = phaseOf(l, now);
  return p === 'ended' ? 'expired' : p;
};
/**
 * Попытка сдана в начатой сессии (вопросы ученик видел). Закрытие запуска в ожидании или во время отсчёта
 * сдаёт попытки с нулём (finished_at = closed_at раньше старта) — такому ученику показываем «закрыто», а не балл и разбор.
 */
const inSession = (a: Attempt, l: Link) =>
  isHw(l) ? !!a.finished_at // в домашке попытка появляется по «Начать билет»: вопросы ученик видел
    : !!l.session_start_at && !!a.finished_at && ms(a.finished_at) > ms(l.session_start_at);
/** Язык билета выбирает ученик перед началом (exam_attempts.lang); без попытки — русский */
const langOf = (a: Attempt | null): 'ru' | 'tg' => examLang(a?.lang);

async function loadLink(code: string): Promise<Link | null> {
  const { data, error } = await sb.from('exam_links').select(LINK_COLS).eq('code', code).maybeSingle();
  if (error) throw error;
  return (data as unknown as Link) ?? null;
}

async function ticketQuestions(ticketId: string, cache: QCache): Promise<ExamQuestion[]> {
  const hit = cache.get(ticketId);
  if (hit) return hit;
  const { data, error } = await sb.from('ticket_questions').select('id, order_index, question_snapshot')
    .eq('ticket_id', ticketId).order('order_index');
  if (error) throw error;
  const qs = (data ?? []).map((r: any) => ({ tqId: String(r.id), snapshot: r.question_snapshot }));
  cache.set(ticketId, qs);
  return qs;
}

/** Попытка ученика вместе с номером варианта (join tickets) — один запрос на опрос в зале ожидания */
async function readAttempt(code: string, tgUserId: number): Promise<Attempt | null> {
  const { data, error } = await sb.from('exam_attempts').select(ATTEMPT_VIEW_COLS).eq('code', code).eq('tg_user_id', tgUserId).maybeSingle();
  if (error) throw error;
  return (data as unknown as Attempt) ?? null;
}

/**
 * Запуск и своя попытка (с номером варианта) одним запросом к базе; withQuestions — ещё и вопросы варианта
 * (кладутся в cache, ticketQuestions их не перечитывает). null — запуска нет.
 */
async function loadCtx(code: string, tgUserId: number, withQuestions: boolean, cache: QCache): Promise<{ l: Link; a: Attempt | null } | null> {
  const { data, error } = await sb.from('exam_links').select(ctxSelect(LINK_COLS, ATTEMPT_COLS, withQuestions))
    .eq('code', code).eq('attempts.tg_user_id', tgUserId).maybeSingle();
  if (error) throw error;
  const ctx = splitCtx(data);
  if (!ctx) return null;
  const a = ctx.attempt as Attempt | null;
  if (a && ctx.questions) cache.set(a.ticket_id, ctx.questions);
  return { l: ctx.link as Link, a };
}

/** Действия, которым нужны вопросы билета (save — проверка ответа, focus — сгоревший вопрос, advance — следующий вопрос) */
const QUESTION_ACTIONS = new Set(['save', 'focus', 'advance']);

async function readAttemptById(id: string): Promise<Attempt | null> {
  const { data, error } = await sb.from('exam_attempts').select(ATTEMPT_COLS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Attempt) ?? null;
}

/**
 * Сдать попытку с сохранёнными ответами. exam_attempt_close атомарно ставит finished_at и возвращает
 * итоговые ответы — после этого exam_attempt_save их уже не меняет, поэтому балл всегда соответствует
 * сохранённым ответам. Повторная или одновременная сдача безопасна: ответы те же, балл тот же.
 * Сданная попытка без балла (сбой между двумя шагами) досчитывается при следующем обращении.
 */
async function finalize(a: Attempt, cache: QCache): Promise<Attempt> {
  if (a.finished_at && a.score != null) return a;
  const { data: answers, error } = await sb.rpc('exam_attempt_close', { p_attempt_id: a.id });
  if (error) throw error;
  if (answers == null) return a; // попытку удалили вместе с набором
  const r = scoreAttempt(await ticketQuestions(a.ticket_id, cache), answers as ExamAnswers);
  const { data, error: uErr } = await sb.from('exam_attempts').update({ score: r.score, max_score: r.max })
    .eq('id', a.id).not('finished_at', 'is', null).select(ATTEMPT_COLS).maybeSingle();
  if (uErr) throw uErr;
  return (data as Attempt) ?? { ...a, answers: answers as ExamAnswers, score: r.score, max_score: r.max };
}

/**
 * Домашка: у каждого ученика свой конец (deadline_at), поэтому сдаются попытки, чей срок прошёл; после закрытия
 * или истечения ссылки — все.
 * «В классе» — при любом обращении к запуску: когда приём ответов закончился (now >= effEnd: конец общей сессии, закрытие
 * преподавателем или истечение ссылки — в том числе до старта сессии, тогда с нулём), все незавершённые попытки
 * сдаются сами; сданные без балла досчитываются. Сбой на одной попытке не ломает запуск: пишем в журнал и идём дальше.
 */
async function finishExpired(l: Link, now: Date, cache: QCache) {
  try {
    const ended = now.getTime() >= effEnd(l);
    const none = Promise.resolve({ data: [] as Attempt[], error: null });
    // Домашка: пока запуск не закрыт и не истёк, сдаются только попытки, у которых прошёл свой deadline_at
    const ownDeadline = isHw(l) && !ended;
    const [open, unscored] = await Promise.all([
      ownDeadline ? sb.from('exam_attempts').select(ATTEMPT_COLS).eq('code', l.code).is('finished_at', null).lte('deadline_at', now.toISOString()).limit(500)
        : ended ? sb.from('exam_attempts').select(ATTEMPT_COLS).eq('code', l.code).is('finished_at', null).limit(500) : none,
      sb.from('exam_attempts').select(ATTEMPT_COLS).eq('code', l.code).not('finished_at', 'is', null).is('score', null).limit(500),
    ]);
    if (open.error) throw open.error;
    if (unscored.error) throw unscored.error;
    for (const a of [...(open.data ?? []), ...(unscored.data ?? [])] as Attempt[]) {
      try {
        await finalize(a, cache);
      } catch (e) {
        console.error('tg-exam finalize', a.id, e instanceof Error ? e.message : (e as any)?.message ?? e);
        await logServerError(sb, 'tg-exam', 'finalize', e);
      }
    }
  } catch (e) {
    console.error('tg-exam finishExpired', e instanceof Error ? e.message : (e as any)?.message ?? e);
    await logServerError(sb, 'tg-exam', 'finishExpired', e);
  }
}

/** Было ли у ученика нарушение (выход, попытка копировать, сгоревший вопрос) — за всё время, и после «Вернуть в билет» */
const isFlagged = (a: Attempt): boolean =>
  (a.away_count ?? 0) > 0 || (a.copy_count ?? 0) > 0 || burnedOf(a.burned).length > 0;

/** Правило о выходах для страницы ученика: включено ли, пороги и сколько уже израсходовано */
const awayRules = (l: Link, a: Attempt) => ({
  strict: l.away_strict === true, maxCount: AWAY_LIMIT_COUNT, maxMs: AWAY_LIMIT_MS, ...awayUsed(a),
});

/**
 * Проверить правило о выходах (только запуск с away_strict и идущая попытка). База закрывает попытку атомарно;
 * здесь ей сразу ставится балл. Возвращает актуальную попытку и признак «закрыта сейчас».
 */
async function enforceAway(l: Link, a: Attempt, cache: QCache): Promise<{ a: Attempt; closed: boolean }> {
  if (l.away_strict !== true || a.finished_at) return { a, closed: false };
  const { data: closed, error } = await sb.rpc('exam_attempt_away_check', {
    p_attempt_id: a.id, p_max_count: AWAY_LIMIT_COUNT, p_max_ms: AWAY_LIMIT_MS,
  });
  if (error) throw error;
  if (closed !== true) return { a, closed: false };
  const fresh = (await readAttemptById(a.id)) ?? a;
  return { a: { ...(await finalize(fresh, cache)), ticket: a.ticket }, closed: true };
}

/** Вопросы билета для ученика: без ключей; порядок вариантов и пунктов соответствия — свой у каждой попытки */
const studentQuestions = (questions: ExamQuestion[], attemptId: string) => questions.map((q) => ({
  tqId: q.tqId,
  snapshot: !q.snapshot || q.snapshot.empty === true ? { empty: true, type: q.snapshot?.type ?? null } : shuffleOptions(publicSnapshot(q.snapshot), attemptId, q.tqId),
}));

/**
 * Защита идущего билета. Отказ — готовый ответ, иначе null.
 * 1) «Только с телефона»: приложение Telegram сообщило не android и не ios — билет не отдаём и к устройству не привязываем.
 * 2) Одно устройство: первая метка привязывается к попытке, с другого устройства — отказ (попытка открыть считается).
 * Платформа пишется в попытку, если изменилась, — преподаватель видит «с компьютера».
 */
async function deviceGate(l: Link, a: Attempt, action: string, body: any): Promise<Response | null> {
  const platform = cleanPlatform(body.platform);
  if (l.phone_only === true && !isPhonePlatform(platform)) {
    return json({ error: 'phone_only', message: 'Этот билет можно проходить только с телефона: откройте его в Telegram на телефоне.' }, 403);
  }
  const device = cleanDevice(body.device);
  let check = deviceCheck(a.device_id, device);
  if (check === 'claim') {
    const { data: ok, error } = await sb.rpc('exam_attempt_device', { p_attempt_id: a.id, p_device: device, p_count: false });
    if (error) throw error;
    if (ok === true) a.device_id = device; else check = 'other'; // другое устройство привязалось на мгновение раньше
  }
  if (check === 'other') {
    if (action === 'open' && device) {
      const { error } = await sb.rpc('exam_attempt_device', { p_attempt_id: a.id, p_device: device, p_count: true });
      if (error) console.warn('tg-exam device count', error.message);
    }
    return json({ error: 'other_device', message: 'Билет уже открыт на другом устройстве. Если вы сменили телефон, попросите преподавателя разрешить вход.' }, 409);
  }
  if (platform && platform !== a.platform) {
    const { error } = await sb.from('exam_attempts').update({ platform }).eq('id', a.id);
    if (error) console.warn('tg-exam platform', error.message); else a.platform = platform;
  }
  return null;
}

/**
 * Замер окна Telegram, который страница присылает с каждым запросом (зал ожидания и билет): пишется в попытку,
 * только когда изменился и относится к текущему номеру замера (win_epoch). По нему преподаватель видит «окно уменьшено»
 * и «окно меньше экрана». Сбой записи запросу не мешает.
 */
async function noteWin(a: Attempt, body: any): Promise<void> {
  if (a.finished_at) return;
  // Снимок сделан до того, как преподаватель сбросил замер: страница о сбросе ещё не знает, её «уменьшено» устарело
  if (winEpochOf(body.win) < (a.win_epoch ?? 0)) return;
  const win = cleanWin(body.win);
  if (!win || sameWin(a.client_info, win)) return;
  const { error } = await sb.from('exam_attempts').update({ client_info: win }).eq('id', a.id).is('finished_at', null);
  if (error) console.warn('tg-exam win', error.message); else a.client_info = win;
}

/** Номер варианта: из join readAttempt; отдельный запрос — только если попытка прочитана без него */
async function ticketNumber(a: Attempt): Promise<number | null> {
  if (a.ticket !== undefined) return a.ticket?.ticket_number ?? null;
  const { data, error } = await sb.from('tickets').select('ticket_number').eq('id', a.ticket_id).maybeSingle();
  if (error) throw error;
  return (data as any)?.ticket_number ?? null;
}

type Invite = { student_name: string; lang: string | null; source: string };
/** Приглашение или запись ученика на домашку (exam_invites): имя и язык для подстановки, признак «записан» */
async function readInvite(code: string, tgUserId: number): Promise<Invite | null> {
  const { data, error } = await sb.from('exam_invites').select('student_name, lang, source').eq('code', code).eq('tg_user_id', tgUserId).maybeSingle();
  if (error) throw error;
  return (data as Invite) ?? null;
}

/**
 * Ответ ученику. Фаза — только по часам сервера (now) против session_start_at запуска.
 * waiting / countdown: только номер варианта (и время старта) — ни вопросов, ни снимков: вопросы читаются из базы
 * лишь в ветке running. running: снимки без ответов (publicSnapshot), свои ответы и общий конец сессии.
 */
async function studentView(l: Link, a: Attempt | null, now: Date, cache: QCache, tgUserId?: number) {
  const hw = isHw(l);
  const base = {
    now: Date.now(), // часы сервера (мс): клиент считает по ним остаток времени
    title: l.batch?.title ?? '',
    subject: l.batch?.subject?.name ?? '',
    // До «Начать» время не выбрано; у домашки минуты заданы при запуске
    minutes: hw || l.session_start_at ? l.duration_min : null,
    lang: langOf(a),
    mode: hw ? 'homework' as const : 'class' as const,
    ...(hw ? { homework: { opensAt: isoOf(l.opens_at), startsUntil: isoOf(l.starts_until), minutes: l.duration_min } } : {}),
  };
  if (a && !a.finished_at && stateOf(a, l, now) === 'expired') a = await finalize(a, cache); // приём закончен — сдаём
  // Ученик вернулся после долгого выхода, а сообщение о возвращении ещё не дошло: правило проверяем и здесь
  if (a && !a.finished_at && stateOf(a, l, now) === 'running') a = (await enforceAway(l, a, cache)).a;
  if (a?.finished_at) {
    // Запуск закрыли до старта сессии (вопросов ученик не видел) — «закрыто», без балла
    if (!inSession(a, l)) return { ...base, state: 'closed' as const };
    if (a.score == null) a = await finalize(a, cache); // сдана, но балл не записан (сбой) — досчитываем
    // awayClosed — билет закрыло правило о выходах; canReturn — сессия ещё идёт, преподаватель может вернуть в билет
    const awayClosed = !!a.away_closed_at;
    if (hw) {
      // Домашка: балл и разбор — только после выдачи итогов (когда закончили все), иначе «Работа принята»
      const pending = !l.results_sent_at;
      const canReturn = awayClosed && pending && now.getTime() < attemptWindow(l, a).end;
      return {
        ...base, state: 'finished' as const,
        attempt: pending
          ? { score: null, max: null, pending: true, review: false, awayClosed, canReturn }
          : { score: a.score ?? 0, max: a.max_score ?? 0, review: true, awayClosed, canReturn: false },
      };
    }
    return {
      ...base, state: 'finished' as const,
      attempt: { score: a.score ?? 0, max: a.max_score ?? 0, review: !!l.review_sent_at, awayClosed, canReturn: awayClosed && phaseOf(l, now) === 'running' },
    };
  }
  const st = a ? stateOf(a, l, now) : null;
  if (a && st === 'waiting') {
    return { ...base, state: 'waiting' as const, attempt: { ticketNumber: await ticketNumber(a) } };
  }
  if (a && st === 'countdown') {
    return {
      ...base,
      state: 'countdown' as const,
      attempt: { ticketNumber: await ticketNumber(a), startsAt: new Date(ms(l.session_start_at)).toISOString(), awayStrict: l.away_strict === true },
    };
  }
  if (a && st === 'running') {
    const [questions, num] = await Promise.all([ticketQuestions(a.ticket_id, cache), ticketNumber(a)]);
    return {
      ...base,
      state: 'running' as const,
      attempt: {
        ticketNumber: num,
        // Общий конец сессии (раньше — если запуск закрыт); в домашке — свой deadline_at попытки
        deadline: new Date(attemptEnd(l, a)).toISOString(),
        // Пустое место (вопроса не нашлось) — только тип, без остальных полей снимка.
        // Порядок вариантов и пунктов соответствия — свой у каждого ученика (от id попытки), один и тот же при перезаходе
        // Без возврата к вопросам — на телефон уходит только текущий вопрос, у остальных лишь тип
        questions: l.no_back === true ? noBackQuestions(studentQuestions(questions, a.id), a.pos ?? 0) : studentQuestions(questions, a.id),
        answers: a.answers ?? {},
        away: awayRules(l, a),
        // Без возврата к вопросам: pos — номер самого дальнего вопроса, до которого дошёл ученик
        noBack: l.no_back === true, pos: a.pos ?? 0,
        studentName: a.student_name, // для водяного знака поверх билета
        // Номер замера окна: страница начинает замер заново, когда он изменился (преподаватель вернул ученика в билет
        // или сбросил замер) — ошибочное «окно уменьшено» не повторится
        winEpoch: a.win_epoch ?? 0,
        // Вопросы, сгоревшие при выходе (ответ на них не меняется), и было ли нарушение — шапка билета красная
        burned: burnedOf(a.burned),
        flagged: isFlagged(a),
      },
    };
  }
  if (hw) {
    // Домашка без попытки: до начала — запись, в сроке — «Начать билет», после — «срок закончился»
    const ph = hwPhase(l, now);
    // over — домашка для ученика закончилась (срок прошёл или закрыта досрочно), а попытки не было
    if (ph === 'over' || !l.batch) return { ...base, state: 'closed' as const, ...(ph === 'over' ? { over: true } : {}) };
    const inv = tgUserId != null ? await readInvite(l.code, tgUserId) : null;
    const known = inv ? { studentName: inv.student_name, lang: examLang(inv.lang) } : {};
    if (ph === 'scheduled') return { ...base, state: 'scheduled' as const, registered: !!inv, ...known };
    return { ...base, state: 'new' as const, session: 'homework' as const, ...known };
  }
  // Попытки нет: войти можно, пока ссылка открыта и сессия не кончилась (опоздавший получает остаток общего времени)
  const p = phaseOf(l, now);
  // После начала вход закрыт (галочка преподавателя): опоздавший видит объяснение, а не форму имени
  if (!a && l.no_late === true && l.session_start_at && linkOpen(l, now) && p !== 'ended') return { ...base, state: 'closed' as const, late: true };
  if (!a && linkOpen(l, now) && l.batch && p !== 'ended') {
    // Отсчёт уже идёт — время выбрано, для текста страницы это «сессия идёт»
    if (p === 'waiting') return { ...base, state: 'new' as const, session: 'waiting' as const };
    return { ...base, state: 'new' as const, session: 'running' as const, remainingMs: Math.max(0, effEnd(l) - now.getTime()) };
  }
  return { ...base, state: 'closed' as const };
}

// ---------------- Проверка ответа ученика ----------------
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= ID_MAX;

/** Ответ нужной формы для этого вопроса; undefined — ответ некорректен; null — стереть ответ */
function cleanAnswer(snap: any, ans: unknown): ExamAnswer | undefined {
  if (!snap || snap.empty === true) return undefined;
  if (ans === null) return null;
  if (snap.type === 'matching') {
    if (!ans || typeof ans !== 'object' || Array.isArray(ans)) return undefined;
    const items: any[] = snap.matching_items ?? [];
    const leftIds = new Set(items.filter((m) => m.side === 'left').map((m) => m.id));
    const rightIds = new Set(items.filter((m) => m.side === 'right').map((m) => m.id));
    const entries = Object.entries(ans as Record<string, unknown>);
    if (entries.length > leftIds.size) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of entries) {
      if (!leftIds.has(k)) return undefined;
      if (v === null || v === '') continue; // пункт без пары
      if (!isId(v) || !rightIds.has(v)) return undefined;
      out[k] = v;
    }
    return Object.keys(out).length ? out : null;
  }
  if (snap.type === 'open') {
    if (typeof ans !== 'string') return undefined;
    const s = ans.trim();
    if (s.length > OPEN_MAX || !/^[+-]?\d*[.,]?\d*$/.test(s)) return undefined;
    return s === '' ? null : s;
  }
  // тест: id одного из вариантов этого вопроса
  if (!isId(ans)) return undefined;
  return (snap.options ?? []).some((o: any) => o.id === ans) ? ans : undefined;
}

/** Имя ученика: 2–80 знаков после обрезки, без управляющих символов, пробелы схлопнуты */
function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...s].length >= 2 && [...s].length <= 80 ? s : null;
}

// ---------------- Telegram ----------------
const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

/** Вызов Bot API. Ошибки сети не логируем: в тексте ошибки fetch есть адрес с токеном. */
async function tgCall(method: string, payload: Record<string, unknown>): Promise<any> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json().catch(() => ({ ok: false }));
  } catch {
    return { ok: false, description: 'network error' };
  }
}

async function sendText(chat: number, text: string, markup?: Record<string, unknown>): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const r = await tgCall('sendMessage', {
      chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true,
      ...(markup ? { reply_markup: markup } : {}),
    });
    if (r?.ok) return true;
    const wait = Number(r?.parameters?.retry_after);
    if (r?.error_code === 429 && wait > 0 && wait <= 10 && i === 0) { await sleep(wait * 1000); continue; }
    console.warn('tg-exam sendMessage failed:', r?.error_code, r?.description);
    return false;
  }
  return false;
}

let botUsername: string | null = null;
async function botName(): Promise<string | null> {
  if (botUsername) return botUsername;
  const r = await tgCall('getMe', {});
  botUsername = r?.ok && typeof r.result?.username === 'string' ? r.result.username : null;
  return botUsername;
}

async function teacherChat(userId: string): Promise<number | null> {
  const { data } = await sb.from('telegram_links').select('chat_id').eq('user_id', userId).maybeSingle();
  return data?.chat_id ? Number(data.chat_id) : null;
}

const NOT_LINKED = 'Привяжите Telegram: на сайте нажмите значок Telegram вверху страницы.';

// ---------------- Действия ученика ----------------
async function studentAction(
  action: string, body: any, tgUser: TgInitUser, allowed: Promise<boolean>, limited: () => Promise<Response>,
): Promise<Response> {
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  if (!CODE_RE.test(code)) return json({ error: 'bad_code', message: 'Неверная ссылка на билет.' }, 400);
  const cache: QCache = new Map();
  // Запуск, своя попытка и (для save, focus, advance) вопросы — одним запросом к базе, одновременно с проверкой частоты
  const [ok, ctx] = await Promise.all([allowed, loadCtx(code, tgUser.id, QUESTION_ACTIONS.has(action), cache)]);
  if (!ok) return await limited();
  if (!ctx) return json({ error: 'not_found', message: 'Ссылка на билет не найдена: запуск или набор удалён.' }, 404);
  const l = ctx.l;
  const now = new Date();
  // save не сдаёт чужие просроченные попытки: exam_attempt_save сам отказывает после срока и закрытия,
  // а состояние этой попытки считается ниже (stateOf + finalize); остальные действия подчищают запуск.
  // open в ожидании и отсчёте (опрос раз в 3 с от каждого ученика) — без подчистки: по уже загруженной строке
  // запуска он не закрыт и не истёк, сдавать нечего; лишние запросы к базе не нужны
  // Домашка до начала срока (open и запись register) — то же: попыток ещё нет
  const lobby = isHw(l) ? (action === 'open' || action === 'register') && hwPhase(l, now) === 'scheduled'
    : action === 'open' && ['waiting', 'countdown'].includes(phaseOf(l, now));
  // focus (уход со страницы и возвращение) тоже лёгкий: одно обновление своей попытки
  let a = ctx.a;
  // Подчистка могла сдать и эту попытку — тогда попытку перечитываем (редкие действия: open идущего билета, start, submit, разбор)
  if (action !== 'save' && action !== 'focus' && action !== 'ping' && action !== 'copy' && action !== 'advance' && !lobby) {
    await finishExpired(l, now, cache);
    a = await readAttempt(code, tgUser.id);
  }
  // Идущий билет — только с разрешённой платформы и только с одного устройства
  if (a && stateOf(a, l, now) === 'running') {
    const refused = await deviceGate(l, a, action, body);
    if (refused) return refused;
  }
  if (a) await noteWin(a, body);

  switch (action) {
    case 'open':
      return json(await studentView(l, a, now, cache, tgUser.id));

    case 'register': {
      // Домашка до начала срока: ученик записывается (имя, язык) и ждёт; бот напомнит, когда откроется
      if (!isHw(l) || hwPhase(l, now) !== 'scheduled') {
        return json({ error: 'not_scheduled', message: 'Запись закрыта: срок домашки уже идёт или закончился.' }, 409);
      }
      const name = cleanName(body.name);
      if (!name) return json({ error: 'bad_name', message: 'Введите фамилию и имя (от 2 до 80 знаков).' }, 400);
      const lang = examLang(body.lang);
      // Новая строка — «записался»; у приглашённого source остаётся invited, обновляются имя и язык
      const { error: iErr } = await sb.from('exam_invites').upsert({
        code, tg_user_id: tgUser.id, student_name: name, lang, source: 'registered',
      }, { onConflict: 'code,tg_user_id', ignoreDuplicates: true });
      if (iErr) throw iErr;
      const { error: uErr } = await sb.from('exam_invites').update({ student_name: name, lang }).eq('code', code).eq('tg_user_id', tgUser.id);
      if (uErr) throw uErr;
      return json(await studentView(l, null, now, cache, tgUser.id));
    }

    case 'start': {
      if (a) return json(await studentView(l, a, now, cache, tgUser.id)); // повторный start — та же попытка
      if (isHw(l)) return await startHomework(l, body, tgUser, now, cache);
      // Вход в зал: пока ссылка открыта и сессия не кончилась; опоздавший сразу попадает в идущую сессию
      if (!linkOpen(l, now) || !l.batch || phaseOf(l, now) === 'ended') return json(await studentView(l, null, now, cache, tgUser.id));
      if (l.no_late === true && l.session_start_at) {
        return json({ error: 'late_closed', message: 'Вход закрыт: билет уже начался. Обратитесь к преподавателю.' }, 403);
      }
      const name = cleanName(body.name);
      if (!name) return json({ error: 'bad_name', message: 'Введите фамилию и имя (от 2 до 80 знаков).' }, 400);
      const { data: tickets, error: tErr } = await sb.from('tickets').select('id').eq('batch_id', l.batch_id);
      if (tErr) throw tErr;
      if (!tickets?.length) return json({ error: 'no_tickets', message: 'В наборе нет билетов.' }, 422);
      const ticket = pickVariant(tickets as Array<{ id: string }>);
      const tgName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').slice(0, 128) || null;
      // Одна попытка на аккаунт: при гонке двух start вставка второй ничего не делает, обе читают одну строку.
      // Срок у попытки не пишется: конец общий для всех — effEnd(запуска), от времени входа он не зависит
      const { error } = await sb.from('exam_attempts').upsert({
        code, tg_user_id: tgUser.id, tg_username: tgUser.username ?? null, tg_name: tgName, student_name: name,
        ticket_id: ticket.id, started_at: now.toISOString(), lang: examLang(body.lang), platform: cleanPlatform(body.platform),
      }, { onConflict: 'code,tg_user_id', ignoreDuplicates: true });
      if (error) throw error;
      a = await readAttempt(code, tgUser.id);
      if (!a) return json({ error: 'start_failed', message: 'Не удалось начать билет. Попробуйте ещё раз.' }, 500);
      // Опоздавший входит сразу в идущий билет: те же проверки платформы и устройства
      if (stateOf(a, l, now) === 'running') {
        const refused = await deviceGate(l, a, action, body);
        if (refused) return refused;
      }
      return json(await studentView(l, a, now, cache, tgUser.id));
    }

    case 'save': {
      if (!a) return json({ ok: false, state: linkOpen(l, now) && !linkOver(l, now) ? 'new' : 'closed', now: Date.now() });
      const st = stateOf(a, l, now);
      // До session_start_at (ожидание и отсчёт) — ничего не пишем; база тоже отказала бы
      if (st === 'waiting' || st === 'countdown') return json({ ok: false, state: 'waiting', now: Date.now() });
      if (st !== 'running') {
        const done = await finalize(a, cache);
        return json({ ok: false, state: done.finished_at && inSession(done, l) ? 'finished' : 'closed', now: Date.now() });
      }
      if (!isId(body.tqId)) return json({ error: 'bad_question', message: 'Некорректный вопрос.' }, 400);
      const questions = await ticketQuestions(a.ticket_id, cache);
      const q = questions.find((x) => x.tqId === body.tqId);
      if (!q) return json({ error: 'bad_question', message: 'Этого вопроса нет в вашем билете.' }, 400);
      // Без возврата к вопросам: ответ на вопрос, который ученик уже прошёл, не принимается (ответ остаётся прежним)
      if (l.no_back === true && questions.indexOf(q) < (a.pos ?? 0)) {
        return json({ error: 'question_locked', message: 'К этому вопросу вернуться нельзя.' }, 409);
      }
      // Вопрос сгорел при выходе из билета: ответ остаётся прежним (база тоже не запишет)
      if (burnedOf(a.burned).includes(q.tqId)) {
        return json({ error: 'question_burned', message: 'Этот вопрос закрыт: вы выходили из билета.' }, 409);
      }
      const ans = cleanAnswer(q.snapshot, body.answer);
      if (ans === undefined) return json({ error: 'bad_answer', message: 'Некорректный ответ.' }, 400);
      // Одно атомарное обновление в базе: ответ дописывается к сохранённым и только пока попытка идёт
      // (не сдана, часы базы внутри окна сессии, ссылка не закрыта и не истекла) — иначе ничего не пишется
      const { data: saved, error } = await sb.rpc('exam_attempt_save', { p_attempt_id: a.id, p_tq_id: q.tqId, p_answer: ans });
      if (error) throw error;
      if (saved === true) return json({ ok: true, now: Date.now() });
      // Отказ: попытку сдали, срок прошёл или ссылку только что закрыли — сдаём с тем, что сохранено
      const fresh = (await loadLink(code)) ?? l;
      await finishExpired(fresh, new Date(), cache);
      const cur = await readAttemptById(a.id);
      // Попытка не сдана и приём, по часам функции, не кончился — расхождение часов функции и базы на границе
      // старта (миллисекунды): ответ не записан, клиент перечитает состояние
      if (cur && !cur.finished_at && (isHw(fresh) ? stateOf(cur, fresh, new Date()) === 'running' : phaseOf(fresh, new Date()) !== 'ended')) {
        return json({ ok: false, state: 'waiting', now: Date.now() });
      }
      return json({ ok: false, state: cur?.finished_at && inSession(cur, fresh) ? 'finished' : 'closed', now: Date.now() });
    }

    case 'focus': {
      // Только пока билет идёт: до старта и после конца уходы не считаются (незавершённый уход закроет сдача).
      // Без now в ответе: ответ, дошедший после «заморозки» страницы в фоне, сбил бы у клиента часы сервера
      if (!a || stateOf(a, l, now) !== 'running') return json({ ok: false });
      const away = body.away === true;
      const { data: changed, error } = await sb.rpc('exam_attempt_focus', {
        p_attempt_id: a.id, p_away: away, p_ms: away ? null : awayMs(body.ms),
      });
      if (error) throw error;
      if (l.away_strict !== true) return json({ ok: changed === true });
      // Правило о выходах включено. Каждый новый выход сжигает вопрос, который был на экране (q — id места в билете):
      // ответ на него остаётся прежним. Выход засчитан этим запросом, если счётчик выходов вырос
      let fresh = (await readAttemptById(a.id)) ?? a;
      const target = burnTarget({
        strict: true, before: a.away_count ?? 0, after: fresh.away_count ?? 0, tq: body.q,
        ids: (await ticketQuestions(a.ticket_id, cache)).map((x) => x.tqId), burned: burnedOf(fresh.burned),
      });
      if (target) {
        const { data: burned, error: bErr } = await sb.rpc('exam_attempt_burn', { p_attempt_id: a.id, p_tq_id: target });
        if (bErr) throw bErr;
        if (burned) fresh = { ...fresh, burned };
      }
      // Третий выход или больше 10 секунд вне страницы закрывают весь билет
      const res = await enforceAway(l, fresh, cache);
      const cur = res.closed ? res.a : fresh;
      return json({ ok: changed === true, closed: res.closed, away: awayRules(l, cur), burned: burnedOf(cur.burned) });
    }

    case 'ping': {
      // Сигнал связи: только пока билет идёт. Без now в ответе — как у focus
      if (!a || stateOf(a, l, now) !== 'running') return json({ ok: false });
      // Журнал сигналов телефона едет вместе с сигналом связи (оба запроса к базе — одновременно). Запись «srv» — часы
      // сервера в момент приёма пачки: по ней время телефона сверяется с временем сервера. Сбой журнала сигналу связи не мешает
      const events = cleanSignals(body.events);
      const [{ error }, signals] = await Promise.all([
        sb.rpc('exam_attempt_ping', { p_attempt_id: a.id, p_gap_ms: OFFLINE_GAP_MS }),
        events.length ? sb.rpc('exam_attempt_signals', { p_attempt_id: a.id, p_events: [[Date.now(), 'srv'], ...events] }) : null,
      ]);
      if (error) throw error;
      if (signals?.error) console.warn('tg-exam signals', signals.error.message);
      // winEpoch — номер замера окна: по нему идущий билет узнаёт, что преподаватель сбросил замер
      return json({ ok: true, winEpoch: a.win_epoch ?? 0 });
    }

    case 'advance': {
      if (!a || stateOf(a, l, now) !== 'running') return json({ ok: false });
      const p = Number(body.pos);
      if (!Number.isInteger(p) || p < 0 || p > 1000) return json({ error: 'bad_question', message: 'Некорректный вопрос.' }, 400);
      const { data: pos, error } = await sb.rpc('exam_attempt_advance', { p_attempt_id: a.id, p_pos: p });
      if (error) throw error;
      const reached = pos ?? a.pos ?? 0;
      if (l.no_back !== true) return json({ ok: pos != null, pos: reached });
      // Без возврата: вместе с новым номером отдаём сам вопрос — раньше его на телефоне не было
      const list = studentQuestions(await ticketQuestions(a.ticket_id, cache), a.id);
      const idx = noBackVisibleIndex(list, reached);
      return json({ ok: pos != null, pos: reached, index: idx, question: idx >= 0 ? list[idx] : null });
    }

    case 'copy': {
      // Попытка скопировать текст билета: только счётчик для преподавателя, билет не закрывается
      if (!a || stateOf(a, l, now) !== 'running') return json({ ok: false });
      const { data: counted, error } = await sb.rpc('exam_attempt_copy', { p_attempt_id: a.id });
      if (error) throw error;
      return json({ ok: counted === true });
    }

    case 'submit': {
      if (!a) return json({ error: 'not_started', message: 'Билет ещё не начат.' }, 409);
      // До старта сессии сдать нельзя: иначе ученик случайно закроет попытку с нулём, не увидев вопросов
      const st = stateOf(a, l, now);
      if (st === 'waiting' || st === 'countdown') {
        return json({ error: 'session_not_started', message: 'Преподаватель ещё не начал билет.' }, 409);
      }
      // После срока тоже сдаёт — с теми ответами, что успели сохраниться
      const done = await finalize(a, cache);
      // Домашка: балл — только когда закончили все (итоги придут в бот)
      if (hwPending(l)) return json({ score: null, max: null, pending: true, now: Date.now() });
      return json({ score: done.score ?? 0, max: done.max_score ?? 0, now: Date.now() });
    }

    case 'report':
      return await studentReport(l, a, body, tgUser);

    case 'review': {
      if (a?.finished_at && hwPending(l)) {
        return json({ error: 'results_pending', message: 'Балл и разбор придут в бот, когда закончится срок и последний ученик сдаст билет.' }, 403);
      }
      if (!a?.finished_at || !l.review_sent_at || !inSession(a, l)) {
        return json({ error: 'review_not_ready', message: 'Разбор появится, когда преподаватель его отправит.' }, 403);
      }
      const questions = await ticketQuestions(a.ticket_id, cache);
      const answers = (a.answers ?? {}) as ExamAnswers;
      const seed = a.id;
      const items = scoreAttempt(questions, answers).items;
      return json({
        questions: questions.map((q, i) => ({
          // Без лишних полей снимка: тексты, картинки и только три поля ключа; порядок — как видел ученик
          tqId: q.tqId, snapshot: shuffleOptions(reviewSnapshot(q.snapshot), seed, q.tqId), answer: answers[q.tqId] ?? null, points: items[i].points, max: items[i].max,
        })),
      });
    }
  }
  return json({ error: 'Неизвестное действие' }, 400);
}

/**
 * «Начать билет» в домашке: только в срок (opens_at..starts_until, не закрыта). Попытка со случайным вариантом,
 * started_at = сейчас, deadline_at = сейчас + duration_min — полные минуты, даже если конец за пределами срока.
 */
async function startHomework(l: Link, body: any, tgUser: TgInitUser, now: Date, cache: QCache): Promise<Response> {
  const ph = hwPhase(l, now);
  if (ph === 'scheduled') return json({ error: 'not_open_yet', message: 'Домашка ещё не открылась.' }, 409);
  if (ph === 'over' || !linkOpen(l, now)) return json({ error: 'homework_over', message: 'Срок домашки закончился.' }, 409);
  if (!l.batch) return json(await studentView(l, null, now, cache, tgUser.id));
  // Имя — из формы; не ввёл — из записи или приглашения
  const name = cleanName(body.name) ?? cleanName((await readInvite(l.code, tgUser.id))?.student_name);
  if (!name) return json({ error: 'bad_name', message: 'Введите фамилию и имя (от 2 до 80 знаков).' }, 400);
  const { data: tickets, error: tErr } = await sb.from('tickets').select('id').eq('batch_id', l.batch_id);
  if (tErr) throw tErr;
  if (!tickets?.length) return json({ error: 'no_tickets', message: 'В наборе нет билетов.' }, 422);
  const ticket = pickVariant(tickets as Array<{ id: string }>);
  const tgName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').slice(0, 128) || null;
  // Одна попытка на аккаунт: при гонке двух start вставка второй ничего не делает, обе читают одну строку
  const { error } = await sb.from('exam_attempts').upsert({
    code: l.code, tg_user_id: tgUser.id, tg_username: tgUser.username ?? null, tg_name: tgName, student_name: name,
    ticket_id: ticket.id, started_at: now.toISOString(), deadline_at: new Date(now.getTime() + l.duration_min * 60_000).toISOString(),
    lang: examLang(body.lang), platform: cleanPlatform(body.platform),
  }, { onConflict: 'code,tg_user_id', ignoreDuplicates: true });
  if (error) throw error;
  const a = await readAttempt(l.code, tgUser.id);
  if (!a) return json({ error: 'start_failed', message: 'Не удалось начать билет. Попробуйте ещё раз.' }, 500);
  if (stateOf(a, l, now) === 'running') {
    const refused = await deviceGate(l, a, 'start', body);
    if (refused) return refused;
  }
  return json(await studentView(l, a, now, cache, tgUser.id));
}

/** Сколько сообщений об ошибках ученик может оставить по одному запуску */
const REPORTS_PER_ATTEMPT = 10;

/**
 * «Сообщить об ошибке» из разбора: только после отправки разбора и только о вопросе своего билета.
 * Сообщение видит тот, кто правит предмет вопроса (сайт, «Сообщения об ошибках»).
 */
async function studentReport(l: Link, a: Attempt | null, body: any, tgUser: TgInitUser): Promise<Response> {
  if (!a?.finished_at || !l.review_sent_at || !inSession(a, l)) {
    return json({ error: 'review_not_ready', message: 'Разбор появится, когда преподаватель его отправит.' }, 403);
  }
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 3 || message.length > 1000) {
    return json({ error: 'bad_report', message: 'Опишите ошибку (от 3 до 1000 знаков).' }, 400);
  }
  if (!isId(body.tqId)) return json({ error: 'report_no_question', message: 'Этот вопрос отметить нельзя.' }, 404);
  const tqId: string = body.tqId;
  const { data: tq, error: tqErr } = await sb.from('ticket_questions')
    .select('question_id, question:questions(subject_id)')
    .eq('id', tqId).eq('ticket_id', a.ticket_id).maybeSingle();
  if (tqErr && tqErr.code !== '22P02') throw tqErr; // 22P02 — не uuid: такого вопроса нет
  const subjectId = (tq as any)?.question?.subject_id ?? null;
  if (!tq?.question_id || !subjectId) return json({ error: 'report_no_question', message: 'Этот вопрос отметить нельзя.' }, 404);
  const { count, error: cErr } = await sb.from('question_reports')
    .select('id', { count: 'exact', head: true }).eq('exam_code', l.code).eq('tg_user_id', tgUser.id);
  if (cErr) throw cErr;
  if ((count ?? 0) >= REPORTS_PER_ATTEMPT) {
    return json({ error: 'report_limit', message: 'По этому билету отправлено слишком много сообщений.' }, 429);
  }
  const { error } = await sb.from('question_reports').insert({
    question_id: tq.question_id, subject_id: subjectId, source: 'exam', message,
    reporter_name: a.student_name, exam_code: l.code, tg_user_id: tgUser.id,
  });
  if (error) throw error;
  return json({ ok: true });
}

// ---------------- Действия преподавателя ----------------
async function teacherAction(action: string, body: any, userId: string): Promise<Response> {
  const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  const l = CODE_RE.test(code) ? await loadLink(code) : null;
  let allowed = !!l && l.created_by === userId;
  if (l && !allowed) {
    const { data: prof } = await sb.from('profiles').select('is_owner').eq('id', userId).maybeSingle();
    allowed = prof?.is_owner === true;
  }
  // Чужой запуск и несуществующий — один ответ: по коду нельзя узнать, есть ли такой запуск
  if (!l || !allowed) return json({ error: 'Запуск не найден' }, 404);

  const now = new Date();
  const cache: QCache = new Map();
  await finishExpired(l, now, cache);
  const title = tgPlain(l.batch?.title || 'Билет');

  switch (action) {
    case 'review_send': {
      // Пока ссылка открыта, разбор (с верными ответами) переслали бы тем, кто ещё пишет
      if (linkOpen(l, now)) return json({ error: 'Сначала закройте запуск: иначе ответы увидят те, кто ещё проходит билет.' }, 409);
      // Домашка: разбор уходит сам вместе с итогами (releaseHomework); повторная рассылка — только после неё
      if (hwPending(l)) return json({ error: 'Итоги домашки ещё не выданы: разбор уйдёт ученикам сам.' }, 409);
      // Двойной щелчок или повтор запроса: вторая рассылка сразу после первой не нужна (409, клиент покажет это спокойно)
      if (reviewJustSent(l.review_sent_at, now)) return json({ error: 'Разбор только что отправлен.' }, 409);
      const { data, error } = await sb.from('exam_attempts').select(ATTEMPT_COLS).eq('code', code)
        .not('finished_at', 'is', null).order('finished_at').limit(500);
      if (error) throw error;
      // Отметка ставится до рассылки: кнопка «Открыть с формулами и рисунками» должна работать сразу
      const { error: uErr } = await sb.from('exam_links').update({ review_sent_at: now.toISOString() }).eq('code', code);
      if (uErr) throw uErr;
      let sent = 0, failed = 0, first = true;
      // Разбор — только тем, кто писал в начатой сессии (закрытые в ожидании вопросов не видели)
      for (const a of ((data ?? []) as Attempt[]).filter((x) => inSession(x, l))) {
        const lang = langOf(a); // каждому ученику — на языке его попытки
        const button = { inline_keyboard: [[{ text: reviewButtonText(lang), web_app: { url: `${EXAM_URL}?c=${code}&review=1` } }]] };
        const questions = await ticketQuestions(a.ticket_id, cache);
        const head = reviewHead(title, a.score ?? 0, a.max_score ?? 0, lang);
        const parts = chunkLines([head, ...reviewLines(questions, (a.answers ?? {}) as ExamAnswers, lang, a.id)]); // буквы — как на экране ученика
        let ok = true;
        for (let i = 0; i < parts.length && ok; i++) {
          if (!first) await sleep(50);
          first = false;
          ok = await sendText(Number(a.tg_user_id), parts[i], i === parts.length - 1 ? button : undefined);
        }
        if (ok) sent++; else failed++;
      }
      return json({ sent, failed });
    }

    case 'link_send': {
      const chat = await teacherChat(userId);
      if (!chat) return json({ error: NOT_LINKED }, 400);
      if (!linkOpen(l, now)) return json({ error: 'Запуск уже закрыт.' }, 409);
      if (linkOver(l, now)) return json({ error: isHw(l) ? 'Срок домашки уже закончился.' : 'Время билета уже закончилось.' }, 409);
      const bot = await botName();
      if (!bot) return json({ error: 'Не удалось получить имя бота. Попробуйте ещё раз.' }, 502);
      const url = `https://t.me/${bot}?start=exam_${code}`;
      const text = linkSendText(title, l.batch?.subject?.name ? tgPlain(l.batch.subject.name) : '', url);
      const ok = await sendText(chat, text, { inline_keyboard: [[{ text: LINK_SEND_BUTTON, url }]] });
      return ok ? json({ ok: true }) : json({ error: 'Бот не смог написать вам: откройте бота в Telegram и нажмите «Start».' }, 502);
    }

    case 'invite_send': {
      if (!linkOpen(l, now)) return json({ error: 'Запуск уже закрыт.' }, 409);
      if (linkOver(l, now)) return json({ error: isHw(l) ? 'Срок домашки уже закончился.' : 'Время билета уже закончилось.' }, 409);
      if (Array.isArray(body.tgIds)) return await inviteByIds(l, body.tgIds, title);
      // Прежний вид запроса (страница сайта до «Домашки»): ученики одного своего прошлого запуска.
      // Ссылка этого запуска — ученикам своего прошлого запуска (всем или выбранным). Чужой прошлый запуск — как несуществующий
      const fromCode = typeof body.from === 'string' ? body.from.trim().toUpperCase() : '';
      const from = CODE_RE.test(fromCode) && fromCode !== code ? await loadLink(fromCode) : null;
      // allowed выше уже проверил права на этот запуск; прошлый должен принадлежать тому же автору
      if (!from || from.created_by !== l.created_by) return json({ error: 'Прошлый запуск не найден' }, 404);
      const { data, error } = await sb.from('exam_attempts').select('id, tg_user_id, lang').eq('code', fromCode).order('started_at').limit(1000);
      if (error) throw error;
      const targets = inviteTargets((data ?? []) as Array<{ id: string; tg_user_id: number; lang: string | null }>, body.ids);
      if (!targets.length) return json({ error: 'Некого приглашать: выберите учеников.' }, 400);
      const bot = await botName();
      if (!bot) return json({ error: 'Не удалось получить имя бота. Попробуйте ещё раз.' }, 502);
      const url = `https://t.me/${bot}?start=exam_${code}`;
      let sent = 0, failed = 0;
      for (const t of targets) {
        // Личный чат с ботом: его id совпадает с id пользователя Telegram (ученик уже нажимал «Start» в прошлый раз)
        const ok = await sendText(Number(t.tg_user_id), inviteText(title, t.lang), { inline_keyboard: [[{ text: LINK_SEND_BUTTON, url }]] });
        if (ok) sent++; else failed++;
        await sleep(40); // не чаще ~25 сообщений в секунду
      }
      return json({ sent, failed });
    }

    case 'notify_closed': {
      const chat = await teacherChat(userId);
      if (!chat) return json({ error: NOT_LINKED }, 400);
      const { data, error } = await sb.from('exam_attempts').select('finished_at, score, max_score').eq('code', code).limit(1000);
      if (error) throw error;
      // Домашка: итог преподавателю уходит вместе с итогами ученикам (releaseHomework) — второй раз не шлём
      if (isHw(l)) {
        const sum = closedSummary((data ?? []) as any[], l.opens_at);
        return json({ ok: true, finished: sum.finished, started: sum.started, skipped: true });
      }
      // Закрытые в ожидании (вопросов не видели, ноль) — не «сдали» и не в среднем: то же правило, что inSession
      const sum = closedSummary((data ?? []) as any[], l.session_start_at);
      const ok = await sendText(chat, [`🏁 <b>Итог: ${title}</b>`, ...sum.lines].join('\n'));
      return ok ? json({ ok: true, finished: sum.finished, started: sum.started }) : json({ error: 'Бот не смог написать вам: откройте бота в Telegram и нажмите «Start».' }, 502);
    }

    case 'homework_release': {
      // После «Закрыть досрочно» (exam_link_close) — итоги сразу, не дожидаясь расписания. Повтор безопасен
      if (!isHw(l)) return json({ error: 'Это не домашка.' }, 400);
      return json({ ok: true, released: await releaseHomework(l, new Date(), cache) });
    }
  }
  return json({ error: 'Неизвестное действие' }, 400);
}

/** Сделать задержку между сообщениями: не чаще ~25 в секунду */
const SEND_GAP_MS = 40;
const TG_ID_RE = /^\d{1,20}$/;

/**
 * Приглашение по списку прошлых учеников (RPC exam_past_students на сайте): каждый tgId должен быть в попытках
 * запусков автора этого запуска (иначе пропускается), не больше INVITE_MAX. Имя и язык — из последней попытки.
 * Пишет exam_invites (source = 'invited'; записавшийся сам становится приглашённым, его имя и язык остаются).
 */
async function inviteByIds(l: Link, raw: unknown[], title: string): Promise<Response> {
  const ids = [...new Set(raw.filter((x): x is string | number => (typeof x === 'string' || typeof x === 'number') && TG_ID_RE.test(String(x))).map(String))];
  if (!ids.length) return json({ error: 'Некого приглашать: выберите учеников.' }, 400);
  if (ids.length > INVITE_MAX) return json({ error: `Не больше ${INVITE_MAX} учеников за раз.` }, 400);
  const { data, error } = await sb.from('exam_attempts')
    .select('tg_user_id, student_name, lang, started_at, link:exam_links!inner(created_by)')
    .eq('link.created_by', l.created_by).in('tg_user_id', ids).order('started_at', { ascending: false }).limit(5000);
  if (error) throw error;
  const last = new Map<string, { student_name: string; lang: string | null }>();
  for (const r of (data ?? []) as Array<{ tg_user_id: number | string; student_name: string; lang: string | null }>) {
    const k = String(r.tg_user_id);
    if (!last.has(k)) last.set(k, r); // по started_at убыванию: первая — самая свежая
  }
  const targets = ids.filter((id) => last.has(id));
  if (!targets.length) return json({ error: 'Некого приглашать: выберите учеников.' }, 400);
  const bot = await botName();
  if (!bot) return json({ error: 'Не удалось получить имя бота. Попробуйте ещё раз.' }, 502);
  const rows = targets.map((id) => ({ code: l.code, tg_user_id: id, student_name: last.get(id)!.student_name, lang: examLang(last.get(id)!.lang), source: 'invited' }));
  const { error: iErr } = await sb.from('exam_invites').upsert(rows, { onConflict: 'code,tg_user_id', ignoreDuplicates: true });
  if (iErr) throw iErr;
  const { error: uErr } = await sb.from('exam_invites').update({ source: 'invited' }).eq('code', l.code).in('tg_user_id', targets);
  if (uErr) throw uErr;
  const url = `https://t.me/${bot}?start=exam_${l.code}`;
  const p = hwParams(l, title);
  let sent = 0, failed = 0;
  for (const id of targets) {
    const lang = examLang(last.get(id)!.lang);
    const text = isHw(l) ? homeworkInviteText(lang, p) : inviteText(title, lang);
    // Личный чат с ботом: его id совпадает с id пользователя Telegram (ученик уже нажимал «Start» раньше)
    if (await sendText(Number(id), text, { inline_keyboard: [[{ text: LINK_SEND_BUTTON, url }]] })) sent++; else failed++;
    await sleep(SEND_GAP_MS);
  }
  return json({ sent, failed });
}

/** Параметры текстов домашки: предмет набора (нет — название), срок и минуты */
const hwParams = (l: Link, title: string) => ({
  subject: l.batch?.subject?.name ? tgPlain(l.batch.subject.name) : title,
  opensAt: isoOf(l.opens_at), startsUntil: isoOf(l.starts_until), minutes: l.duration_min,
});

/** Итоги не выдаются раньше чем через столько после конца срока: start, прошедший проверку срока в последний миг, успевает записать попытку */
const RELEASE_GRACE_MS = 15_000;

/**
 * Выдать итоги домашки — ровно один раз, даже при одновременных тике и homework_release.
 * 1) Пора ли (releaseDue по свежим попыткам). 2) Досдать попытки с прошедшим сроком (finalize, повтор безопасен).
 * 3) Атомарно занять выдачу: results_sent_at и review_sent_at ставятся только там, где results_sent_at пуст и запуск
 *    закрыт или его starts_until (в базе — уже, может быть, продлённый) прошёл; строки нет — выдал другой вызов.
 * 4) Каждому сдавшему — итог и разбор (как review_send), преподавателю — итог (как notify_closed).
 */
async function releaseHomework(l: Link, now: Date, cache: QCache): Promise<boolean> {
  if (!isHw(l) || l.results_sent_at) return false;
  if (!l.closed_at && now.getTime() < ms(l.starts_until) + RELEASE_GRACE_MS) return false;
  await finishExpired(l, now, cache);
  const { data: rows, error } = await sb.from('exam_attempts').select(ATTEMPT_COLS).eq('code', l.code).limit(1000);
  if (error) throw error;
  if (!releaseDue({ starts_until: l.starts_until ?? '', closed_at: l.closed_at, results_sent_at: l.results_sent_at }, (rows ?? []) as Attempt[], now)) return false;
  const nowIso = now.toISOString();
  const { data: claimed, error: cErr } = await sb.from('exam_links')
    .update({ results_sent_at: nowIso, review_sent_at: nowIso })
    .eq('code', l.code).eq('mode', 'homework').is('results_sent_at', null)
    .or(`closed_at.not.is.null,starts_until.lte."${nowIso}"`)
    .select('code').maybeSingle();
  if (cErr) throw cErr;
  if (!claimed) return false;
  const rel: Link = { ...l, results_sent_at: nowIso, review_sent_at: nowIso };
  const title = tgPlain(l.batch?.title || 'Билет');
  const subject = hwParams(l, title).subject;
  let first = true;
  const all: Attempt[] = [];
  for (let a of (rows ?? []) as Attempt[]) {
    try {
      if (!a.finished_at || a.score == null) a = await finalize(a, cache); // занятая выдача — сдать всё, что ещё не сдано
    } catch (e) {
      await logServerError(sb, 'tg-exam', 'releaseHomework finalize', e);
    }
    all.push(a);
    if (!a.finished_at) continue;
    const lang = langOf(a);
    const button = { inline_keyboard: [[{ text: reviewButtonText(lang), web_app: { url: `${EXAM_URL}?c=${l.code}&review=1` } }]] };
    try {
      const questions = await ticketQuestions(a.ticket_id, cache);
      const head = homeworkResultText(lang, { subject, score: a.score ?? 0, max: a.max_score ?? 0 });
      const parts = chunkLines([head, ...reviewLines(questions, (a.answers ?? {}) as ExamAnswers, lang, a.id)]);
      let ok = true;
      for (let i = 0; i < parts.length && ok; i++) {
        if (!first) await sleep(SEND_GAP_MS);
        first = false;
        ok = await sendText(Number(a.tg_user_id), parts[i], i === parts.length - 1 ? button : undefined);
      }
    } catch (e) {
      await logServerError(sb, 'tg-exam', 'releaseHomework send', e);
    }
  }
  const chat = await teacherChat(l.created_by);
  if (chat) {
    const sum = closedSummary(all, rel.opens_at);
    await sendText(chat, [`🏁 <b>Итог домашки: ${title}</b>`, ...sum.lines].join('\n'));
  }
  return true;
}

/** Напоминание (open / close) тем, кто записан или приглашён и ещё не начал; отметка remind_*_at занимается атомарно */
async function remindHomework(l: Link, kind: 'open' | 'close', now: Date): Promise<boolean> {
  const col = kind === 'open' ? 'remind_open_at' : 'remind_close_at';
  const { data: claimed, error } = await sb.from('exam_links').update({ [col]: now.toISOString() })
    .eq('code', l.code).eq('mode', 'homework').is(col, null).is('results_sent_at', null).is('closed_at', null)
    .select('code').maybeSingle();
  if (error) throw error;
  if (!claimed) return false;
  const [inv, att] = await Promise.all([
    sb.from('exam_invites').select('tg_user_id, lang').eq('code', l.code).limit(1000),
    sb.from('exam_attempts').select('tg_user_id').eq('code', l.code).limit(1000),
  ]);
  if (inv.error) throw inv.error;
  if (att.error) throw att.error;
  const invites = (inv.data ?? []) as Array<{ tg_user_id: number | string; lang: string | null }>;
  const targets = reminderTargets(invites, (att.data ?? []) as Array<{ tg_user_id: number | string }>);
  if (!targets.length) return true;
  const bot = await botName();
  if (!bot) return true; // отметка уже стоит: без имени бота ссылку не собрать, напоминание пропускаем
  const url = `https://t.me/${bot}?start=exam_${l.code}`;
  const p = hwParams(l, tgPlain(l.batch?.title || 'Билет'));
  const langOf2 = new Map(invites.map((i) => [String(i.tg_user_id), examLang(i.lang)]));
  for (const id of targets) {
    await sendText(Number(id), homeworkReminderText(langOf2.get(id) ?? 'ru', kind, p), { inline_keyboard: [[{ text: LINK_SEND_BUTTON, url }]] });
    await sleep(SEND_GAP_MS);
  }
  return true;
}

/**
 * Расписание (pg_cron раз в минуту, пока есть домашка с невыданными итогами): по каждой — напоминание, если пора
 * (reminderDue), затем выдача итогов, если пора (releaseHomework). Сбой одной домашки не мешает остальным.
 */
async function homeworkTick(): Promise<Response> {
  const now = new Date();
  const { data, error } = await sb.from('exam_links').select(LINK_COLS).eq('mode', 'homework').is('results_sent_at', null)
    .lte('opens_at', new Date(now.getTime() + 60_000).toISOString()).order('opens_at').limit(200);
  if (error) throw error;
  let reminded = 0, released = 0;
  for (const l of (data ?? []) as unknown as Link[]) {
    try {
      if (!l.closed_at) {
        const kind = reminderDue({
          created_at: l.created_at, opens_at: l.opens_at ?? '', starts_until: l.starts_until ?? '',
          remind_open_at: l.remind_open_at, remind_close_at: l.remind_close_at,
        }, now);
        if (kind && await remindHomework(l, kind, now)) reminded++;
      }
      if (await releaseHomework(l, now, new Map())) released++;
    } catch (e) {
      console.error('tg-exam homework_tick', l.code, e instanceof Error ? e.message : (e as any)?.message ?? e);
      await logServerError(sb, 'tg-exam', 'homework_tick', e);
    }
  }
  return json({ ok: true, reminded, released });
}

const STUDENT_ACTIONS = new Set(['open', 'start', 'register', 'save', 'focus', 'ping', 'copy', 'advance', 'submit', 'review', 'report']);
const TEACHER_ACTIONS = new Set(['review_send', 'link_send', 'invite_send', 'notify_closed', 'homework_release']);

async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);

  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'Слишком большой запрос' }, 413);
    let body: any = {};
    try { body = JSON.parse(raw || '{}'); } catch { /* пустое тело */ }
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
    const action = typeof body.action === 'string' ? body.action : '';

    if (action === 'homework_tick') {
      // Только расписание (pg_cron): заголовок x-cron-secret = RELEASE_NOTIFY_SECRET
      if (!cronAuthorized(req.headers.get('x-cron-secret'), CRON_SECRET)) {
        if (!CRON_SECRET) console.error('RELEASE_NOTIFY_SECRET is not set');
        await logSecurityEvent(sb, { kind: 'bad_cron_secret', fn: 'tg-exam', ip: clientIp(req), details: { action } });
        return json({ error: 'forbidden' }, 403);
      }
      return await homeworkTick();
    }

    if (STUDENT_ACTIONS.has(action)) {
      // подпись Telegram: в теле (`initData`, запрос без CORS-предпроверки) или в заголовке X-Tg-Init-Data
      const initData = typeof body.initData === 'string' ? body.initData : (req.headers.get('X-Tg-Init-Data') ?? '');
      const tgUser = await verifyInitData(initData, BOT_TOKEN, MAX_AGE_SEC);
      if (!tgUser) {
        await logSecurityEvent(sb, { kind: 'bad_init_data', fn: 'tg-exam', ip: clientIp(req), details: { action, empty: !initData } });
        return json({ error: 'bad_init_data', message: 'Откройте билет из Telegram.' }, 401);
      }
      // Проверка частоты идёт одновременно с чтением запуска и попытки; ничего не пишется, пока она не пройдена
      const allowed = rateLimitOk(sb, `tg-exam:${tgUser.id}`, STUDENT_LIMIT);
      const limited = async () => {
        await logSecurityEvent(sb, { kind: 'rate_limited', fn: 'tg-exam', tgId: tgUser.id, ip: clientIp(req), details: { action } });
        return json({ error: 'rate_limited', message: RATE_LIMITED_TEXT }, 429);
      };
      return await studentAction(action, body, tgUser, allowed, limited);
    }

    if (TEACHER_ACTIONS.has(action)) {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      if (!token) {
        await logSecurityEvent(sb, { kind: 'bad_jwt', fn: 'tg-exam', ip: clientIp(req), details: { action, reason: 'no_token' } });
        return json({ error: 'Требуется авторизация' }, 401);
      }
      const { data: auth, error: authErr } = await sb.auth.getUser(token);
      if (authErr || !auth?.user) {
        await logSecurityEvent(sb, { kind: 'bad_jwt', fn: 'tg-exam', ip: clientIp(req), details: { action } });
        return json({ error: 'Недействительная сессия' }, 401);
      }
      if (!(await rateLimitOk(sb, `tg-exam-teacher:${auth.user.id}`, TEACHER_LIMIT))) {
        await logSecurityEvent(sb, { kind: 'rate_limited', fn: 'tg-exam', userId: auth.user.id, ip: clientIp(req), details: { action } });
        return json({ error: RATE_LIMITED_TEXT }, 429);
      }
      return await teacherAction(action, body, auth.user.id);
    }

    return json({ error: 'Неизвестное действие' }, 400);
  } catch (err) {
    // Ошибки базы безопасны для журнала; сетевые ошибки Telegram сюда не доходят (см. tgCall)
    console.error('tg-exam', err instanceof Error ? err.message : err);
    await logServerError(sb, 'tg-exam', '', err);
    return json({ error: 'Внутренняя ошибка. Попробуйте ещё раз.' }, 500);
  }
}

Deno.serve(async (req) => {
  const cors = corsFor(req, { maxAge: 600 });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});
