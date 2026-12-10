import { describe, it, expect } from 'vitest';
import {
  canLaunchByUser, sessionEndOf, canStartSession, homeworkStage, sessionStartFor, pendingInvites, homeworkSummary, homeworkCloseText, homeworkWindowCheck, homeworkExtendError, toLocalInput, fromLocalInput, filterStudents, pickAllCapped, finishedInSession, startedMinutesNotice, buildExamUrl, linkState, attemptState, remainingMinutes, countAttempts, sortLinks, mapAttemptRow, timesRu, formatAwayMs, awayView, newAwayNames, awayToastText, newCopyNames, copyToastText, awayStrictLabel, canLaunchBatch, formatScore, summaryText, reviewSendState, reviewConfirmText, reviewResultText,
} from '../src/lib/examView';

const NOW = Date.parse('2026-11-22T10:00:00.000Z');
const iso = (min: number) => new Date(NOW + min * 60_000).toISOString();

describe('buildExamUrl', () => {
  it('собирает ссылку на бота', () => expect(buildExamUrl('mybot', 'AB23CD')).toBe('https://t.me/mybot?start=exam_AB23CD'));
  it('без имени бота — пустая строка', () => expect(buildExamUrl(undefined, 'AB23CD')).toBe(''));
});

const L = (over: Partial<{ closed_at: string | null; closes_at: string; session_start_at: string | null; duration_min: number }> = {}) =>
  ({ closed_at: null, closes_at: iso(600), session_start_at: null, duration_min: 30, ...over });

describe('linkState', () => {
  it('без старта — ждёт учеников', () => expect(linkState(L(), NOW)).toBe('waiting'));
  it('со стартом — идёт', () => expect(linkState(L({ session_start_at: iso(-5) }), NOW)).toBe('open'));
  it('закрыт вручную', () => expect(linkState(L({ closed_at: iso(-1) }), NOW)).toBe('closed'));
  it('срок ссылки вышел', () => expect(linkState(L({ closes_at: iso(-1) }), NOW)).toBe('expired'));
});

describe('sessionEndOf', () => {
  it('нет старта — нет конца', () => expect(sessionEndOf(L())).toBeNull());
  it('старт + минуты', () => expect(sessionEndOf(L({ session_start_at: iso(-5), duration_min: 30 }))).toBe(iso(25)));
  it('закрыт раньше конца — конец по закрытию', () => expect(sessionEndOf(L({ session_start_at: iso(-5), closed_at: iso(-1) }))).toBe(iso(-1)));
  it('закрыт позже конца — конец по времени', () => expect(sessionEndOf(L({ session_start_at: iso(-5), closed_at: iso(40) }))).toBe(iso(25)));
  it('срок ссылки кончается раньше конца сессии — конец по сроку ссылки', () => {
    expect(sessionEndOf(L({ session_start_at: iso(-5), duration_min: 30, closes_at: iso(10) }))).toBe(iso(10));
  });
  it('минимум из трёх', () => {
    expect(sessionEndOf(L({ session_start_at: iso(-5), duration_min: 30, closes_at: iso(10), closed_at: iso(3) }))).toBe(iso(3));
  });
});

describe('finishedInSession: закрытые в ожидании не считаются начавшими', () => {
  it('сдал после старта', () => expect(finishedInSession(iso(-1), iso(-5))).toBe(true));
  it('закрыта до старта', () => expect(finishedInSession(iso(-10), iso(-5))).toBe(false));
  it('ровно в момент старта — не в сессии (как на сервере)', () => expect(finishedInSession(iso(-5), iso(-5))).toBe(false));
  it('сессия не начиналась', () => expect(finishedInSession(iso(-1), null)).toBe(false));
  it('не закончена', () => expect(finishedInSession(null, iso(-5))).toBe(false));
});

describe('startedMinutesNotice', () => {
  it('сервер вернул другую длительность — сообщение', () => expect(startedMinutesNotice(30, 20)).toBe('Сессия уже запущена на 20 мин'));
  it('та же — ничего', () => expect(startedMinutesNotice(30, 30)).toBeNull());
  it('нет числа — ничего', () => expect(startedMinutesNotice(30, undefined)).toBeNull());
});

describe('canStartSession', () => {
  it('ждёт и есть ученики', () => expect(canStartSession(L(), 1, NOW)).toBe(true));
  it('без учеников нельзя', () => expect(canStartSession(L(), 0, NOW)).toBe(false));
  it('уже начат', () => expect(canStartSession(L({ session_start_at: iso(-1) }), 5, NOW)).toBe(false));
  it('закрыт', () => expect(canStartSession(L({ closed_at: iso(-1) }), 5, NOW)).toBe(false));
});

describe('attemptState и остаток', () => {
  const S = iso(-20);
  it('сдана', () => expect(attemptState({ finished_at: iso(-5) }, NOW, iso(10), S)).toBe('finished'));
  it('идёт', () => expect(attemptState({ finished_at: null }, NOW, iso(10), S)).toBe('running'));
  it('время вышло, не сдана', () => expect(attemptState({ finished_at: null }, NOW, iso(-1), S)).toBe('timeout'));
  it('сессия не начата — не «вышло»', () => expect(attemptState({ finished_at: null }, NOW, null, null)).toBe('running'));
  it('закрыта в ожидании (до старта) — «не начал», не «сдал»', () => {
    expect(attemptState({ finished_at: iso(-30) }, NOW, iso(10), S)).toBe('not_started');
    expect(attemptState({ finished_at: iso(-30) }, NOW, null, null)).toBe('not_started');
  });
  it('остаток округляется вверх и не уходит в минус', () => {
    expect(remainingMinutes(iso(10.2), NOW)).toBe(11);
    expect(remainingMinutes(iso(-3), NOW)).toBe(0);
  });
});

describe('сводка', () => {
  const attempts = [{ finished_at: iso(-1) }, { finished_at: null }, { finished_at: null }];
  it('идущая сессия: сдали и идут', () => {
    expect(countAttempts(attempts, NOW, L({ session_start_at: iso(-5) }))).toEqual({ finished: 1, running: 2, timeout: 0, notStarted: 0 });
  });
  it('сессия закончилась: несданные — «вышло», не «идут»', () => {
    expect(countAttempts(attempts, NOW, L({ session_start_at: iso(-40) }))).toEqual({ finished: 1, running: 0, timeout: 2, notStarted: 0 });
  });
  it('закрытые до старта не считаются «сдали»', () => {
    expect(countAttempts([{ finished_at: iso(-10) }, { finished_at: iso(-1) }], NOW, L({ session_start_at: iso(-5) })))
      .toEqual({ finished: 1, running: 0, timeout: 0, notStarted: 1 });
  });
  it('текст', () => {
    expect(summaryText({ finished: 3, running: 2, timeout: 0, notStarted: 0 })).toBe('сдали 3, идут 2');
    expect(summaryText({ finished: 0, running: 0, timeout: 0, notStarted: 0 })).toBe('пока никто не начал');
    expect(summaryText({ finished: 0, running: 4, timeout: 0, notStarted: 0 }, 'waiting')).toBe('ждут: 4');
    expect(summaryText({ finished: 0, running: 0, timeout: 0, notStarted: 0 }, 'waiting')).toBe('ждут: 0');
  });
});

describe('sortLinks', () => {
  it('открытые сверху, затем новые', () => {
    const rows = [
      { code: 'A', closed_at: iso(-1), closes_at: iso(60), created_at: iso(-10) },
      { code: 'B', closed_at: null, closes_at: iso(60), created_at: iso(-20) },
      { code: 'C', closed_at: null, closes_at: iso(60), created_at: iso(-5) },
      { code: 'D', closed_at: null, closes_at: iso(-60), created_at: iso(-1) },
    ].map((r) => ({ session_start_at: iso(-1), duration_min: 30, ...r }));
    expect(sortLinks(rows, NOW).map((r) => r.code)).toEqual(['C', 'B', 'D', 'A']);
  });
});

describe('строка таблицы', () => {
  const link = L({ session_start_at: iso(-18), duration_min: 30 }); // конец через 12 минут
  const base = { id: '1', student_name: 'Алиев Тимур', tg_username: 'timur', tg_name: 'Timur A', ticket: { ticket_number: 7 }, ticket_id: 't7', finished_at: iso(-2), deadline_at: null, score: 31 as number | null, max_score: 40 as number | null };
  const run = { ...base, finished_at: null, score: null, max_score: null };
  it('сданная', () => {
    const r = mapAttemptRow(base, NOW, link);
    expect(r).toMatchObject({ name: 'Алиев Тимур', account: '@timur', variant: '7', score: '31 / 40', status: 'finished' });
  });
  it('без username — имя в Telegram', () => expect(mapAttemptRow({ ...base, tg_username: null }, NOW, link).account).toBe('Timur A'));
  it('идущая: остаток от конца сессии, deadline_at пуст', () => {
    const r = mapAttemptRow(run, NOW, link);
    expect(r.status).toBe('running');
    expect(r.score).toBe('');
    expect(r.note).toBe('идёт, осталось 12 мин');
  });
  it('остаток не берётся из deadline_at попытки', () => {
    expect(mapAttemptRow({ ...run, deadline_at: iso(1) }, NOW, link).note).toBe('идёт, осталось 12 мин');
  });
  it('время вышло', () => expect(mapAttemptRow(run, NOW, L({ session_start_at: iso(-40) })).note).toBe('время вышло, баллы появятся после подсчёта'));
  it('запуск закрыт раньше конца: не «идёт»', () => {
    expect(mapAttemptRow(run, NOW, L({ session_start_at: iso(-18), closed_at: iso(-1) })).status).toBe('timeout');
  });
  it('закрыта в ожидании — «не начал», без баллов', () => {
    const r = mapAttemptRow({ ...base, finished_at: iso(-25), score: 0, max_score: 40 }, NOW, link);
    expect(r.status).toBe('not_started');
    expect(r.note).toBe('не начал');
    expect(r.score).toBe('');
  });
  it('до старта: ждёт, не «вышло»', () => {
    const r = mapAttemptRow(run, NOW, L());
    expect(r.status).toBe('running');
    expect(r.note).toBe('ждёт начала');
  });
  it('столбец «Уходил»: не уходил — пусто; уходил — сколько раз и на сколько; сейчас не на странице — отдельно', () => {
    expect(mapAttemptRow(run, NOW, link)).toMatchObject({ away: '', awayNow: false });
    expect(mapAttemptRow({ ...run, away_count: 2, away_ms: 48_000, away_since: null }, NOW, link)).toMatchObject({ away: '2 раза · всего 48 с', awayNow: false });
    expect(mapAttemptRow({ ...run, away_count: 1, away_ms: 0, away_since: new Date(NOW - 14_000).toISOString() }, NOW, link)).toMatchObject({ away: 'сейчас не на странице · 0:14', awayNow: true });
  });
});

describe('уходы со страницы билета', () => {
  const since = (sec: number) => new Date(NOW - sec * 1000).toISOString();
  it('число раз по-русски', () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 111, 112].map(timesRu)).toEqual(
      ['1 раз', '2 раза', '4 раза', '5 раз', '11 раз', '12 раз', '14 раз', '21 раз', '22 раза', '25 раз', '111 раз', '112 раз'],
    );
  });
  it('длительность словами', () => {
    expect([0, 400, 48_000, 60_000, 80_000, 125_400].map(formatAwayMs)).toEqual(['1 с', '1 с', '48 с', '1 мин', '1 мин 20 с', '2 мин 5 с']);
  });
  it('сейчас не на странице: счёт времени, со второго раза — сколько уже раз', () => {
    expect(awayView({ away_count: 1, away_ms: 0, away_since: since(75) }, 'running', NOW)).toEqual({ text: 'сейчас не на странице · 1:15', now: true, count: 1 });
    expect(awayView({ away_count: 3, away_ms: 20_000, away_since: since(5) }, 'running', NOW).text).toBe('сейчас не на странице · 0:05 · уже 3 раза');
  });
  it('часы преподавателя отстают от сервера — счёт не уходит в минус', () => {
    expect(awayView({ away_count: 1, away_since: since(-30) }, 'running', NOW).text).toBe('сейчас не на странице · 0:00');
  });
  it('билет уже не идёт — «сейчас не на странице» не показываем, даже если уход не закрыт', () => {
    expect(awayView({ away_count: 2, away_ms: 30_000, away_since: since(600) }, 'timeout', NOW)).toEqual({ text: '2 раза · всего 30 с', now: false, count: 2 });
    expect(awayView({ away_count: 1, away_ms: 90_000, away_since: null }, 'finished', NOW).text).toBe('1 раз · всего 1 мин 30 с');
  });
  it('старая база без этих полей — как «не уходил»', () => {
    expect(awayView({}, 'running', NOW)).toEqual({ text: '', now: false, count: 0 });
  });
  it('предупреждение — только о новых уходах: первый опрос запоминает, дальше — у кого вырос счётчик', () => {
    const rows = [
      { id: 'a', student_name: 'Алиев Али', away_count: 2 },
      { id: 'b', student_name: 'Каримова Зарина', away_count: 0 },
      { id: 'c', student_name: 'Назаров Фаррух' },
    ];
    expect(newAwayNames(null, rows)).toEqual([]);
    const prev = new Map([['a', 2], ['b', 0]]);
    expect(newAwayNames(prev, rows)).toEqual([]);
    expect(newAwayNames(prev, [{ ...rows[0], away_count: 3 }, { ...rows[1], away_count: 1 }, rows[2]])).toEqual(['Алиев Али', 'Каримова Зарина']);
    // опоздавший, которого в прошлом опросе не было
    expect(newAwayNames(prev, [...rows, { id: 'd', student_name: 'Новый', away_count: 1 }])).toEqual(['Новый']);
    expect(awayToastText(['Алиев Али', 'Каримова Зарина'])).toBe('Уход со страницы билета: Алиев Али, Каримова Зарина');
  });
  it('закрытие за выходы и попытки копирования: столбцы таблицы, «Вернуть в билет» только пока идёт сессия', () => {
    const link = { session_start_at: new Date(NOW - 60_000).toISOString(), duration_min: 30, closed_at: null, closes_at: new Date(NOW + 3_600_000).toISOString() };
    const base = { id: 'a', student_name: 'Алиев Али', tg_username: null, tg_name: null, ticket: { ticket_number: 2 }, score: 5, max_score: 10 };
    const closedAt = new Date(NOW - 5000).toISOString();
    const closed = mapAttemptRow({ ...base, finished_at: closedAt, away_count: 3, away_ms: 4000, away_closed_at: closedAt, copy_count: 2 }, NOW, link);
    expect(closed).toMatchObject({ away: '3 раза · всего 4 с · билет закрыт за выходы', canReopen: true, copy: '2 раза', status: 'finished' });
    // сессия закончилась — возвращать некуда
    expect(mapAttemptRow({ ...base, finished_at: closedAt, away_count: 3, away_closed_at: closedAt }, NOW + 31 * 60_000, link).canReopen).toBe(false);
    // обычная сдача и идущая попытка — без кнопки и без пометки
    expect(mapAttemptRow({ ...base, finished_at: closedAt, away_count: 1, away_ms: 2000 }, NOW, link)).toMatchObject({ away: '1 раз · всего 2 с', canReopen: false, copy: '' });
    expect(mapAttemptRow({ ...base, finished_at: null }, NOW, link)).toMatchObject({ canReopen: false, copy: '' });
    const rows = [{ id: 'a', student_name: 'Алиев Али', copy_count: 1 }, { id: 'b', student_name: 'Каримова Зарина', copy_count: 0 }];
    expect(newCopyNames(null, rows)).toEqual([]);
    expect(newCopyNames(new Map([['a', 1], ['b', 0]]), [rows[0], { ...rows[1], copy_count: 2 }])).toEqual(['Каримова Зарина']);
    expect(copyToastText(['Каримова Зарина'])).toBe('Попытка скопировать текст билета: Каримова Зарина');
    expect(awayStrictLabel(3, 10_000)).toBe('Закрывать за выходы: каждый выход закрывает вопрос, 3 выхода или 10 секунд вне страницы — весь билет');
  });
});

describe('formatScore', () => {
  it('нет баллов — пусто', () => expect(formatScore(null, null)).toBe(''));
  it('есть', () => expect(formatScore(0, 40)).toBe('0 / 40'));
});

describe('canLaunchBatch', () => {
  it('кластерный нельзя', () => expect(canLaunchBatch({ generation_params: { source: 'cluster' } })).toBe(false));
  it('обычный можно', () => {
    expect(canLaunchBatch({ generation_params: { ticket_count: 5 } })).toBe(true);
    expect(canLaunchBatch({ generation_params: null })).toBe(true);
  });
});

describe('canLaunchByUser', () => {
  it('автор или главный админ', () => {
    expect(canLaunchByUser({ created_by: 'u1' }, 'u1', false)).toBe(true);
    expect(canLaunchByUser({ created_by: 'u2' }, 'u1', false)).toBe(false);
    expect(canLaunchByUser({ created_by: 'u2' }, 'u1', true)).toBe(true);
    expect(canLaunchByUser({ created_by: 'u1', generation_params: { source: 'cluster' } }, 'u1', true)).toBe(false);
    expect(canLaunchByUser({ created_by: 'u1' }, undefined, false)).toBe(false);
  });
});

describe('reviewSendState', () => {
  const closed = { closed_at: iso(-5), closes_at: iso(60), review_sent_at: null };
  it('открытый запуск — нельзя, с подсказкой', () => {
    const r = reviewSendState({ closed_at: null, closes_at: iso(60), review_sent_at: null }, 3, NOW);
    expect(r.enabled).toBe(false);
    expect(r.hint).toBe('Сначала закройте запуск — разбор отправляется после закрытия');
  });
  it('закрытый без сданных — нельзя', () => {
    expect(reviewSendState(closed, 0, NOW).enabled).toBe(false);
  });
  it('закрытый со сданными — можно, первый раз', () => {
    expect(reviewSendState(closed, 2, NOW)).toMatchObject({ enabled: true, again: false });
  });
  it('истёкший срок считается закрытым', () => {
    expect(reviewSendState({ closed_at: null, closes_at: iso(-1), review_sent_at: null }, 1, NOW).enabled).toBe(true);
  });
  it('повторная отправка помечается', () => {
    expect(reviewSendState({ ...closed, review_sent_at: iso(-1) }, 1, NOW)).toMatchObject({ enabled: true, again: true });
  });
});

describe('тексты разбора', () => {
  it('подтверждение', () => expect(reviewConfirmText(5, false)).toBe('Ученики увидят свои ошибки и верные ответы. Отправить 5 ученикам?'));
  it('повторное подтверждение', () => expect(reviewConfirmText(5, true)).toBe('Разбор уже отправляли. Отправить ещё раз?'));
  it('итог', () => expect(reviewResultText(4, 1)).toBe('Отправлено: 4, не доставлено: 1'));
});

// ---------------- Домашка ----------------
describe('домашка: попытка по своему deadline_at', () => {
  const at = (hm: string) => Date.parse(`2026-12-12T${hm}:00.000Z`);
  const hiso = (hm: string) => new Date(at(hm)).toISOString();
  // срок 15:00–18:00, 30 мин; closes_at = 18:30
  const hw = { mode: 'homework' as const, session_start_at: null, duration_min: 30, closed_at: null, closes_at: hiso('18:30'), opens_at: hiso('15:00'), starts_until: hiso('18:00'), results_sent_at: null as string | null, created_at: hiso('14:00') };
  const a = { id: 'h1', student_name: 'Алиев Тимур', tg_username: 'timur', tg_name: null, ticket: { ticket_number: 3 }, finished_at: null as string | null, score: null as number | null, max_score: null as number | null, started_at: hiso('17:59'), deadline_at: hiso('18:29') };

  it('начал в 17:59 — в 18:10 идёт, хотя срок начала кончается в 18:00', () => {
    const r = mapAttemptRow(a, at('18:10'), hw);
    expect(r.status).toBe('running');
    expect(r.note).toBe('идёт, осталось 19 мин');
  });
  it('в 18:05 (после конца срока начала) — всё ещё идёт', () => expect(mapAttemptRow(a, at('18:05'), hw).status).toBe('running'));
  it('в 18:30 — время вышло', () => expect(mapAttemptRow(a, at('18:30'), hw).status).toBe('timeout'));
  it('сданная попытка — «сдал» без общего старта сессии', () => {
    const r = mapAttemptRow({ ...a, finished_at: hiso('18:20'), score: 7, max_score: 10 }, at('18:25'), hw);
    expect(r).toMatchObject({ status: 'finished', score: '7 / 10', took: 'за 21 мин' });
  });
  it('закрыт досрочно раньше своего конца — не «идёт»', () => {
    expect(mapAttemptRow(a, at('18:10'), { ...hw, closed_at: hiso('18:05') }).status).toBe('timeout');
  });
  it('«Вернуть в билет» — пока идёт своё время и итоги не выданы', () => {
    const closed = { ...a, finished_at: hiso('18:05'), away_count: 3, away_closed_at: hiso('18:05'), score: 2, max_score: 10 };
    expect(mapAttemptRow(closed, at('18:10'), hw).canReopen).toBe(true);
    expect(mapAttemptRow(closed, at('18:30'), hw).canReopen).toBe(false);
    expect(mapAttemptRow(closed, at('18:10'), { ...hw, results_sent_at: hiso('18:09') }).canReopen).toBe(false);
  });
  it('сводка считает по своему концу каждой попытки', () => {
    const list = [a, { ...a, deadline_at: hiso('18:05') }, { ...a, finished_at: hiso('17:00') }];
    expect(countAttempts(list, at('18:10'), hw)).toEqual({ finished: 1, running: 1, timeout: 1, notStarted: 0 });
  });
  it('состояние запуска: до начала срока не «ожидание», а идёт; итоги выданы — закрыт', () => {
    expect(linkState(hw, at('14:30'))).toBe('open');
    expect(linkState(hw, at('18:10'))).toBe('open');
    expect(linkState({ ...hw, results_sent_at: hiso('18:20') }, at('18:21'))).toBe('closed');
    expect(linkState(hw, at('18:31'))).toBe('expired');
  });
  it('этап домашки', () => {
    expect(homeworkStage(hw, at('14:30'))).toBe('scheduled');
    expect(homeworkStage(hw, at('15:00'))).toBe('open');
    expect(homeworkStage(hw, at('18:10'))).toBe('finishing');
    expect(homeworkStage({ ...hw, closed_at: hiso('16:00') }, at('16:01'))).toBe('over');
  });
  it('разбор и Excel: у домашки считаются все сданные попытки', () => {
    expect(finishedInSession(hiso('17:00'), sessionStartFor(hw))).toBe(true);
    expect(sessionStartFor(L({ session_start_at: iso(-5) }))).toBe(iso(-5));
  });
});

describe('домашка: приглашённые без попытки', () => {
  const invites = [
    { tgUserId: '11', name: 'Юсупова Малика', source: 'invited' as const },
    { tgUserId: '12', name: 'Бобоев Али', source: 'registered' as const },
    { tgUserId: '13', name: 'Каримов Саид', source: 'invited' as const },
  ];
  it('строки «Приглашён, не начинал» / «Записался, не начинал», кто начал — не попадает', () => {
    const rows = pendingInvites(invites, [{ tg_user_id: 13 }]);
    expect(rows).toEqual([
      { id: '12', name: 'Бобоев Али', note: 'Записался, не начинал', source: 'registered' },
      { id: '11', name: 'Юсупова Малика', note: 'Приглашён, не начинал', source: 'invited' },
    ]);
  });
  it('шапка домашки', () => {
    const t = homeworkSummary({ opens_at: '2026-12-12T10:00:00Z', starts_until: '2026-12-12T13:00:00Z', duration_min: 30 }, { started: 5, finished: 3, notStarted: 2 });
    expect(t).toMatch(/^Домашка · с \d\d\.\d\d \d\d:\d\d до \d\d\.\d\d \d\d:\d\d · 30 мин · начали 5 · сдали 3 · не начинали 2$/);
  });
  it('подтверждение досрочного закрытия', () => {
    expect(homeworkCloseText(2)).toMatch(/^Ещё решают: 2\. Их билеты закроются сейчас с сохранёнными ответами\./);
  });
});

describe('домашка: проверка срока', () => {
  const H = 3_600_000;
  it('по умолчанию (сейчас … +3 ч) — без ошибки', () => {
    expect(homeworkWindowCheck(new Date(NOW), new Date(NOW + 3 * H), NOW)).toEqual({ opensAt: new Date(NOW), error: null });
  });
  it('начало в прошлом — значит сейчас', () => {
    expect(homeworkWindowCheck(new Date(NOW - 10 * 60_000), new Date(NOW + H), NOW).opensAt.getTime()).toBe(NOW);
  });
  it('конец не позже начала', () => expect(homeworkWindowCheck(new Date(NOW + H), new Date(NOW + H), NOW).error).toMatch(/позже начала/));
  it('срок длиннее 24 часов', () => expect(homeworkWindowCheck(new Date(NOW), new Date(NOW + 24 * H + 60_000), NOW).error).toMatch(/24 час/));
  it('ровно 24 часа — можно', () => expect(homeworkWindowCheck(new Date(NOW), new Date(NOW + 24 * H), NOW).error).toBeNull());
  it('начало дальше 7 дней', () => expect(homeworkWindowCheck(new Date(NOW + 7 * 24 * H + 60_000), new Date(NOW + 8 * 24 * H), NOW).error).toMatch(/7 дней/));
  it('пустая дата', () => expect(homeworkWindowCheck(new Date(NaN), new Date(NOW + H), NOW).error).toMatch(/Укажите/));
  it('продление: позже нынешнего конца и не дальше 24 ч от начала', () => {
    const l = { opens_at: new Date(NOW - H).toISOString(), starts_until: new Date(NOW + H).toISOString() };
    expect(homeworkExtendError(l, new Date(NOW + 2 * H), NOW)).toBeNull();
    expect(homeworkExtendError(l, new Date(NOW + H), NOW)).toMatch(/позже нынешнего/);
    expect(homeworkExtendError(l, new Date(NOW + 23 * H + 60_000), NOW)).toMatch(/24 час/);
  });
  it('поле даты и времени браузера: туда и обратно', () => {
    const d = new Date(2026, 11, 12, 15, 5);
    expect(toLocalInput(d.getTime())).toBe('2026-12-12T15:05');
    expect(fromLocalInput('2026-12-12T15:05')?.getTime()).toBe(d.getTime());
    expect(fromLocalInput('')).toBeNull();
  });
});

describe('список прошлых учеников', () => {
  const list = [
    { tgUserId: '1', name: 'Алиев Тимур', lang: 'ru' as const, lastAt: iso(-10) },
    { tgUserId: '2', name: 'Каримова Зарина', lang: 'tg' as const, lastAt: iso(-20) },
    { tgUserId: '3', name: 'алимов Саид', lang: 'ru' as const, lastAt: iso(-30) },
  ];
  it('поиск по имени без учёта регистра', () => expect(filterStudents(list, ' али').map((s) => s.tgUserId)).toEqual(['1', '3']));
  it('пустой поиск — все', () => expect(filterStudents(list, '')).toHaveLength(3));
  it('«Отметить всех» добавляет видимых, но не больше предела', () => {
    expect([...pickAllCapped(new Set(['9']), list, 3)]).toEqual(['9', '1', '2']);
    expect(pickAllCapped(new Set(), list, 100).size).toBe(3);
  });
});
