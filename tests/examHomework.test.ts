import { describe, it, expect } from 'vitest';
import {
  homeworkPhase, attemptWindow, releaseDue, reminderDue, reminderTargets, homeworkWhen,
  homeworkInviteText, homeworkReminderText, homeworkResultText, sessionEnd,
} from '../supabase/functions/_shared/exam';

// Срок домашки: 12.12 с 15:00 до 18:00 по Душанбе (UTC+5) = 10:00–13:00 UTC, 30 минут на билет
const T = (hm: string) => `2026-12-12T${hm}:00.000Z`;
const at = (hm: string) => new Date(T(hm));
const hw = {
  mode: 'homework', created_at: T('09:00'), opens_at: T('10:00'), starts_until: T('13:00'), closes_at: T('13:30'),
  closed_at: null as string | null, session_start_at: null, duration_min: 30, results_sent_at: null as string | null,
  remind_open_at: null as string | null, remind_close_at: null as string | null,
};

describe('homeworkPhase', () => {
  it('до начала — scheduled, в сроке — open, после конца или закрытия — over', () => {
    expect(homeworkPhase(hw, at('09:59'))).toBe('scheduled');
    expect(homeworkPhase(hw, at('10:00'))).toBe('open');
    expect(homeworkPhase(hw, at('12:59'))).toBe('open');
    expect(homeworkPhase(hw, at('13:00'))).toBe('over');
    expect(homeworkPhase({ ...hw, closed_at: T('11:00') }, at('11:30'))).toBe('over');
    expect(homeworkPhase({ ...hw, closed_at: T('09:30') }, at('09:40'))).toBe('over');
  });
});

describe('attemptWindow', () => {
  it('домашка: вошёл за минуту до конца срока — полные 30 минут, а не до конца срока', () => {
    const w = attemptWindow(hw, { started_at: T('12:59'), deadline_at: T('13:29') });
    expect(w).toEqual({ start: Date.parse(T('12:59')), end: Date.parse(T('13:29')) });
  });
  it('домашка: досрочное закрытие обрывает попытку; без deadline_at — started_at + минуты', () => {
    expect(attemptWindow({ ...hw, closed_at: T('11:10') }, { started_at: T('11:00'), deadline_at: T('11:30') }).end).toBe(Date.parse(T('11:10')));
    expect(attemptWindow(hw, { started_at: T('11:00'), deadline_at: null }).end).toBe(Date.parse(T('11:30')));
  });
  it('в классе — как прежде: общий старт и sessionEnd, срок попытки не учитывается', () => {
    const cls = { mode: 'class', session_start_at: T('10:00'), duration_min: 20, closed_at: null, closes_at: '2026-12-13T09:00:00.000Z' };
    const w = attemptWindow(cls, { started_at: T('09:50'), deadline_at: T('09:51') });
    expect(w).toEqual({ start: Date.parse(T('10:00')), end: sessionEnd(cls)!.getTime() });
    expect(attemptWindow({ ...cls, closed_at: T('10:05') }, { started_at: T('09:50'), deadline_at: null }).end).toBe(Date.parse(T('10:05')));
    // Сессия не начата: начала нет, конец — закрытие ссылки
    const waiting = attemptWindow({ ...cls, session_start_at: null }, { started_at: T('09:50'), deadline_at: null });
    expect(waiting).toEqual({ start: Infinity, end: Date.parse(cls.closes_at) });
  });
});

describe('releaseDue', () => {
  const done = { finished_at: T('11:00'), deadline_at: T('11:20') };
  const running = { finished_at: null, deadline_at: T('13:20') };
  it('срок идёт — нет, даже если все сдали', () => expect(releaseDue(hw, [done], at('12:00'))).toBe(false));
  it('срок кончился, но кто-то ещё решает — нет; его время вышло — да', () => {
    expect(releaseDue(hw, [done, running], at('13:05'))).toBe(false);
    expect(releaseDue(hw, [done, running], at('13:20'))).toBe(true);
  });
  it('срок кончился и все сдали (или никого) — да', () => {
    expect(releaseDue(hw, [done], at('13:00'))).toBe(true);
    expect(releaseDue(hw, [], at('13:00'))).toBe(true);
  });
  it('закрыт досрочно — да; итоги уже выданы — нет', () => {
    expect(releaseDue({ ...hw, closed_at: T('11:30') }, [running], at('11:31'))).toBe(true);
    expect(releaseDue({ ...hw, results_sent_at: T('13:01') }, [done], at('13:30'))).toBe(false);
  });
  it('продлили срок, когда кто-то уже сдал — итогов нет до нового конца', () => {
    expect(releaseDue({ ...hw, starts_until: T('14:00') }, [done], at('13:10'))).toBe(false);
  });
});

describe('reminderDue', () => {
  it('«открылась»: в момент начала, если начало позже запуска больше чем на минуту, и один раз', () => {
    expect(reminderDue(hw, at('09:59'))).toBeNull();
    expect(reminderDue(hw, at('10:00'))).toBe('open');
    expect(reminderDue({ ...hw, remind_open_at: T('10:00') }, at('10:01'))).toBeNull();
    // Запущена «сейчас» (начало на 30 с позже запуска) — приглашение уже пришло, «открылась» не нужно
    expect(reminderDue({ ...hw, created_at: '2026-12-12T09:59:30.000Z' }, at('10:00'))).toBeNull();
  });
  it('«скоро конец»: за час до конца срока длиной от 2 часов, один раз; срок 90 минут — никогда', () => {
    const opened = { ...hw, remind_open_at: T('10:00') };
    expect(reminderDue(opened, at('11:59'))).toBeNull();
    expect(reminderDue(opened, at('12:00'))).toBe('close');
    expect(reminderDue({ ...opened, remind_close_at: T('12:00') }, at('12:30'))).toBeNull();
    expect(reminderDue(opened, at('13:00'))).toBeNull(); // срок кончился
    const short = { ...opened, starts_until: T('11:30') };
    for (const hm of ['10:30', '11:00', '11:29']) expect(reminderDue(short, at(hm))).toBeNull();
  });
  it('пропущенное «открылась» не шлётся после «скоро конец»', () => {
    expect(reminderDue(hw, at('12:10'))).toBe('close');
    expect(reminderDue({ ...hw, remind_close_at: T('12:10') }, at('12:11'))).toBeNull();
  });
});

describe('reminderTargets', () => {
  it('приглашённые и записавшиеся без попытки, по одному разу', () => {
    const inv = [{ tg_user_id: '1' }, { tg_user_id: '2' }, { tg_user_id: '3' }, { tg_user_id: '2' }];
    expect(reminderTargets(inv, [{ tg_user_id: '3' }])).toEqual(['1', '2']);
    expect(reminderTargets([{ tg_user_id: 5 as unknown as string }], [{ tg_user_id: 5 as unknown as string }])).toEqual([]);
  });
});

describe('тексты бота', () => {
  it('время по Душанбе', () => {
    expect(homeworkWhen('2026-12-12T10:00:00Z')).toBe('12.12 15:00');
    expect(homeworkWhen('2026-12-31T19:05:00Z')).toBe('01.01 00:05');
  });
  const p = { subject: 'Химия', opensAt: T('10:00'), startsUntil: T('13:00'), minutes: 30 };
  it('приглашение: срок и минуты, по-русски и по-таджикски', () => {
    const ru = homeworkInviteText('ru', p);
    expect(ru).toContain('Химия');
    expect(ru).toContain('12.12 15:00');
    expect(ru).toContain('12.12 18:00');
    expect(ru).toContain('30');
    const tg = homeworkInviteText('tg', p);
    expect(tg).toContain('12.12 18:00');
    expect(tg).not.toBe(ru);
  });
  it('напоминания и итоги', () => {
    expect(homeworkReminderText('ru', 'open', p)).toContain('12.12 18:00');
    expect(homeworkReminderText('ru', 'close', p)).not.toBe(homeworkReminderText('ru', 'open', p));
    expect(homeworkReminderText('tg', 'close', p)).toContain('12.12 18:00');
    expect(homeworkResultText('ru', { subject: 'Химия', score: 7, max: 10 })).toContain('7 из 10');
    expect(homeworkResultText('tg', { subject: 'Химия', score: 7, max: 10 })).toContain('7 аз 10');
  });
});
