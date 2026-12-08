import { describe, it, expect } from 'vitest';
import { cleanDevice, cleanPlatform, deviceCheck, isPhonePlatform, noBackQuestions, noBackVisibleIndex, OFFLINE_GAP_MS, EXAM_PING_MS } from '../supabase/functions/_shared/exam';

describe('защита билета: устройство и платформа', () => {
  it('метка устройства: 16–64 знака из букв, цифр, «-» и «_»; остальное не принимается', () => {
    expect(cleanDevice('a'.repeat(32))).toBe('a'.repeat(32));
    expect(cleanDevice('Ab_9-'.repeat(4))).toBe('Ab_9-'.repeat(4));
    expect(cleanDevice('short')).toBeNull();
    expect(cleanDevice('a'.repeat(65))).toBeNull();
    expect(cleanDevice('a'.repeat(20) + ' <x>')).toBeNull();
    expect(cleanDevice(123)).toBeNull();
    expect(cleanDevice(undefined)).toBeNull();
  });

  it('билет привязывается к первому устройству, с другого — отказ', () => {
    expect(deviceCheck(null, 'A'.repeat(16))).toBe('claim');
    expect(deviceCheck('A'.repeat(16), 'A'.repeat(16))).toBe('ok');
    expect(deviceCheck('A'.repeat(16), 'B'.repeat(16))).toBe('other');
  });

  it('страница без метки (старая версия): пока билет не привязан — пускаем, привязанный — нет', () => {
    expect(deviceCheck(null, null)).toBe('ok');
    expect(deviceCheck(undefined, null)).toBe('ok');
    expect(deviceCheck('A'.repeat(16), null)).toBe('other');
  });

  it('платформа Telegram: телефон — только android и ios', () => {
    expect(cleanPlatform('Android')).toBe('android');
    expect(cleanPlatform('tdesktop')).toBe('tdesktop');
    expect(cleanPlatform('web a')).toBeNull();
    expect(cleanPlatform('')).toBeNull();
    expect(cleanPlatform(7)).toBeNull();
    expect(isPhonePlatform('android')).toBe(true);
    expect(isPhonePlatform('ios')).toBe(true);
    expect(isPhonePlatform('android_x')).toBe(true); // Telegram X — тоже телефон
    for (const p of ['tdesktop', 'macos', 'web', 'weba', 'webk', 'unigram', 'unknown', null]) expect(isPhonePlatform(p)).toBe(false);
  });

  it('сигнал связи: порог «не на связи» — три пропущенных сигнала', () => {
    expect(OFFLINE_GAP_MS).toBe(EXAM_PING_MS * 3);
  });
});

describe('без возврата к вопросам: ученик получает только текущий вопрос', () => {
  const q = (id: string, extra: Record<string, unknown> = {}) => ({ tqId: id, snapshot: { type: 'test', content: `вопрос ${id}`, options: [{ id: 'o1', text: 'да' }], ...extra } });
  const empty = (id: string) => ({ tqId: id, snapshot: { empty: true, type: 'open' } });

  it('виден один вопрос — тот, до которого дошёл ученик; у остальных остаётся только тип', () => {
    const out = noBackQuestions([q('a'), q('b'), q('c')], 1);
    expect(out[1]).toEqual(q('b'));
    expect(out[0]).toEqual({ tqId: 'a', snapshot: { hidden: true, type: 'test' } });
    expect(out[2]).toEqual({ tqId: 'c', snapshot: { hidden: true, type: 'test' } });
    expect(JSON.stringify([out[0], out[2]])).not.toMatch(/вопрос|да/);
  });

  it('пустое место вопросом не считается: показывается первый настоящий вопрос не раньше номера', () => {
    const list = [empty('e'), q('a'), q('b')];
    expect(noBackVisibleIndex(list, 0)).toBe(1);
    const out = noBackQuestions(list, 0);
    expect(out[0]).toEqual(empty('e'));
    expect(out[1]).toEqual(q('a'));
    expect(out[2].snapshot.hidden).toBe(true);
  });

  it('номер дальше конца билета — последний настоящий вопрос; билет без вопросов — ничего', () => {
    expect(noBackVisibleIndex([q('a'), q('b'), empty('e')], 9)).toBe(1);
    expect(noBackVisibleIndex([empty('e')], 0)).toBe(-1);
    expect(noBackQuestions([empty('e')], 0)).toEqual([empty('e')]);
  });
});

describe('tg-exam: каждое действие ученика внесено в список разрешённых', () => {
  it('у каждого case в studentAction есть запись в STUDENT_ACTIONS (иначе сервер отвечает «Неизвестное действие»)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../supabase/functions/tg-exam/index.ts', import.meta.url), 'utf8');
    const from = src.indexOf('async function studentAction(');
    const body = src.slice(from, src.indexOf("return json({ error: 'Неизвестное действие' }, 400);", from));
    const cases = [...body.matchAll(/^\s{4}case '([a-z_]+)':/gm)].map((m) => m[1]);
    const allowed = new Set([...src.match(/const STUDENT_ACTIONS = new Set\(\[([^\]]+)\]\)/)![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
    expect(cases).toContain('ping');
    expect(cases.filter((c) => !allowed.has(c))).toEqual([]);
  });
});
