import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExamLobby } from '../src/exam/ExamLobby';
import { LobbyScreen, type LobbyScreenProps } from '../src/exam/LobbyScreen';
import { lobbyDigitWidth } from '../src/exam/examLogic';
import type { LobbyResponse } from '../src/exam/api';

const lobby = (initial: LobbyResponse) =>
  renderToStaticMarkup(createElement(ExamLobby, { code: 'DEMO01', initial, onLeave: () => {}, onBlocked: () => {} }));
const view = { title: 'Химия, 10 класс', subject: 'Химия', minutes: null, lang: 'ru' } as const;

describe('зал ожидания ученика: пока нарушений нет, на экране только номер варианта', () => {
  it('ожидание: номер варианта и что делать — без правил и предупреждений', () => {
    const h = lobby({ ...view, state: 'waiting', attempt: { ticketNumber: 7 } });
    expect(h).toContain('Ваш вариант');
    expect(h).toContain('>7</div>');
    expect(h).toContain('Ждите, преподаватель начнёт сессию');
    expect(h).not.toContain('не выходите');
    expect(h).not.toContain('lobby-rules');
    expect(h).not.toContain('lobby-warn');
    expect(h).not.toContain('warned');
  });

  it('перед стартом правило о выходах тоже не пишется: оно стоит в самом билете', () => {
    const startsAt = new Date(Date.now() + 60_000).toISOString(); // до цифр 3-2-1 ещё далеко — «Скоро начнём…»
    const h = lobby({ ...view, minutes: 30, state: 'countdown', attempt: { ticketNumber: 7, startsAt, awayStrict: true } });
    expect(h).toContain('Скоро начнём…');
    expect(h).toContain('Время: 30 мин');
    expect(h).not.toContain('Не выходите из билета');
    expect(h).not.toContain('lobby-rules');
  });

  it('номера варианта нет — прочерк', () => {
    expect(lobby({ ...view, state: 'waiting', attempt: { ticketNumber: null } })).toContain('>—</div>');
  });
});

describe('зал ожидания ученика: вид экрана', () => {
  const base: LobbyScreenProps = {
    title: 'Химия, 10 класс', label: 'Ваш вариант', variant: '7', wait: 'Ждите, преподаватель начнёт сессию',
    minutes: '', warn: '', offline: '', countdown: null,
  };
  const screen = (p: Partial<LobbyScreenProps> = {}) => renderToStaticMarkup(createElement(LobbyScreen, { ...base, ...p }));

  it('нарушение: предупреждение — отдельной строкой для красного цвета, а экран помечен, чтобы номер стал меньше', () => {
    const h = screen({ warn: 'Окно Telegram уменьшено.' });
    expect(h).toContain('<div class="lobby-warn" role="alert">Окно Telegram уменьшено.</div>');
    expect(h).toContain('class="exam-app exam-lobby warned"');
    expect(h).toContain('>7</div>'); // номер варианта остаётся на экране
  });

  it('без нарушения пометки и строки предупреждения нет', () => {
    const h = screen();
    expect(h).toContain('class="exam-app exam-lobby"');
    expect(h).not.toContain('lobby-warn');
  });

  it('предупреждение стоит сразу под номером варианта, выше подписи «Ждите…»', () => {
    const h = screen({ warn: 'Окно Telegram уменьшено.' });
    expect(h.indexOf('lobby-digit')).toBeLessThan(h.indexOf('lobby-warn'));
    expect(h.indexOf('lobby-warn')).toBeLessThan(h.indexOf('Ждите, преподаватель'));
  });

  it('отсчёт: вместо номера варианта — цифра отсчёта, предупреждение остаётся', () => {
    const h = screen({ countdown: 3, warn: 'Окно Telegram уменьшено.' });
    expect(h).toContain('<div class="lobby-count">3</div>');
    expect(h).not.toContain('lobby-digit');
    expect(h).not.toContain('Ваш вариант');
    expect(h).toContain('lobby-warn');
  });

  it('нет связи и время сессии — строками под номером', () => {
    const h = screen({ minutes: 'Время: 30 мин', offline: 'Нет связи, пробуем снова…' });
    expect(h).toContain('Время: 30 мин');
    expect(h).toContain('<div class="lobby-offline">Нет связи, пробуем снова…</div>');
  });

  it('ширина цифр передана в стиль: двузначный номер мельче однозначного', () => {
    expect(screen({ variant: '7' })).toContain('style="--w:132"');
    expect(screen({ variant: '12' })).toContain('style="--w:66"');
  });
});

describe('размер номера варианта (высота цифр в процентах ширины окна)', () => {
  it('одна цифра — самая крупная: по ширине занимает столько же, сколько двузначный номер', () => {
    expect(lobbyDigitWidth('7')).toBe(132);
  });
  it('чем длиннее номер, тем мельче цифры: номер целиком помещается по ширине', () => {
    expect(lobbyDigitWidth('12')).toBe(66);
    expect(lobbyDigitWidth('104')).toBe(44);
    expect(lobbyDigitWidth('1234')).toBe(33);
    // самая широкая цифра (шрифт iPhone) занимает 0,66 своей высоты: номер не шире 88 % окна
    for (const n of ['7', '12', '104', '1234', '12345']) expect(n.length * 0.66 * lobbyDigitWidth(n)).toBeLessThanOrEqual(88);
  });
  it('прочерк вместо номера — некрупно: он шире цифры', () => {
    expect(lobbyDigitWidth('—')).toBe(44);
    expect(lobbyDigitWidth('')).toBe(44);
  });
});
