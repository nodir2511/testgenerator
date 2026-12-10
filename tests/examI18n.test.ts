import { describe, it, expect } from 'vitest';
import { examErrorText, examTexts, examWhen, minutesRu, type ExamTexts } from '../src/exam/i18n';
import { lobbyMinutesText, lobbyWaitText, waitText } from '../src/exam/examLogic';

const ru = examTexts('ru');
const tg = examTexts('tg');

/** Значение текста для сравнения: функции вызываем с одними и теми же числами */
const sample = (v: unknown): string => {
  if (typeof v === 'string') return v;
  if (typeof v === 'function') return String((v as (...a: unknown[]) => unknown)(3, 7, 2));
  return '';
};
const keys = (t: ExamTexts) => Object.keys(t).filter((k) => k !== 'errors').sort();

describe('страница ученика: язык интерфейса', () => {
  it('русский — по умолчанию и для неизвестного языка', () => {
    expect(examTexts(undefined)).toBe(ru);
    expect(examTexts(null)).toBe(ru);
    expect(examTexts('en' as never)).toBe(ru);
    expect(tg).not.toBe(ru);
  });

  it('в обоих языках одни и те же тексты, пустых нет', () => {
    expect(keys(tg)).toEqual(keys(ru));
    for (const k of keys(ru)) {
      expect(sample((ru as never)[k]).trim(), `ru.${k}`).not.toBe('');
      expect(sample((tg as never)[k]).trim(), `tg.${k}`).not.toBe('');
    }
  });

  it('таджикский текст не остался русским (кроме слов, одинаковых в обоих языках)', () => {
    const same = new Set(['ticket', 'namePlaceholder']); // «Билет»; пример имени отличается только первым словом
    for (const k of keys(ru)) {
      if (same.has(k)) continue;
      expect(sample((tg as never)[k]), k).not.toBe(sample((ru as never)[k]));
    }
    expect(tg.namePlaceholder).toBe('Масалан, Расулов Алишер');
  });

  it('числа подставляются в оба языка', () => {
    expect(ru.progress(3, 20, 2)).toBe('Вопрос 3 из 20 · отвечено 2');
    expect(tg.progress(3, 20, 2)).toBe('Саволи 3 аз 20 · ҷавоб дода шуд: 2');
    expect(ru.confirmTitle(0)).toBe('Сдать билет?');
    expect(ru.confirmTitle(4)).toBe('Не отвечено: 4. Сдать?');
    expect(tg.confirmTitle(0)).toBe('Билетро месупоред?');
    expect(tg.confirmTitle(4)).toBe('Бе ҷавоб: 4. Месупоред?');
    expect(ru.confirmHint(16, 20, 4)).toBe('Отвечено 16 из 20. Вопросы без ответа получат 0 баллов. После сдачи изменить ответы нельзя.');
    expect(ru.confirmHint(20, 20, 0)).toBe('Отвечено 20 из 20. После сдачи изменить ответы нельзя.');
    expect(tg.confirmHint(20, 20, 0)).toBe('Ҷавоб дода шуд: 20 аз 20. Пас аз супоридан ҷавобҳоро иваз кардан мумкин нест.');
    expect(ru.score(31, 40)).toBe('Вы набрали 31 из 40');
    expect(tg.score(31, 40)).toBe('Шумо 31 аз 40 гирифтед');
    expect(ru.reviewTitle('')).toBe('Разбор');
    expect(tg.reviewTitle('Химия')).toBe('Шарҳ: Химия');
  });

  it('предупреждение об уходе со страницы — на языке билета', () => {
    expect(ru.away(1)).toBe('Вы уходили со страницы билета: 1 раз. Преподаватель это видит.');
    expect(ru.away(3)).toBe('Вы уходили со страницы билета: 3 раза. Преподаватель это видит.');
    expect(tg.away(3)).toBe('Шумо аз саҳифаи билет баромадед: 3 маротиба. Омӯзгор инро мебинад.');
    expect(ru.awayRule(3, 10)).toBe('Не выходите из билета: каждый выход закрывает вопрос, на котором вы были, а после 3 выходов или 10 секунд вне страницы билет закроется сам.');
    expect(ru.awayUsed(1, 3, 4, 10)).toBe('Выходов: 1 из 3 · вне страницы: 4 из 10 с. Преподаватель это видит.');
    expect(ru.copyBlocked(2)).toBe('Копировать текст билета нельзя. Попытка записана (2 раза) — преподаватель это видит.');
    expect(tg.awayRule(3, 10)).toContain('3 баромад');
    expect(ru.burnedHere).toBe('Этот вопрос закрыт: вы выходили из билета. Ответ остался таким, каким был, изменить его нельзя.');
    expect(ru.burnedMoved(4)).toBe('Вопрос 4 закрыт: вы выходили из билета. Ответ на него остался таким, каким был.');
    expect(tg.burnedMoved(4)).toContain('4');
  });

  it('уменьшенное окно Telegram: заставка в билете и предупреждение в зале ожидания — на языке билета', () => {
    expect(ru.winSmallTitle).toBe('Окно Telegram уменьшено');
    expect(ru.winSmallText).toBe('Разверните Telegram на весь экран — билет откроется снова. Пока окно уменьшено, идёт время вне билета.');
    expect(ru.winSmallButton).toBe('Развернуть на весь экран');
    expect(ru.winSmallLobby).toBe('Окно Telegram уменьшено. Разверните его на весь экран до начала: с уменьшенным окном билет не откроется.');
    expect(tg.winSmallTitle).toContain('Telegram');
    expect(tg.winSmallText).toContain('тамоми экран');
  });

  it('зал ожидания: подписи на языке билета, без языка — по-русски', () => {
    expect(lobbyWaitText({ kind: 'waiting' })).toBe('Ждите, преподаватель начнёт сессию');
    expect(lobbyWaitText({ kind: 'waiting' }, 'tg')).toBe(tg.waitTeacher);
    expect(lobbyWaitText({ kind: 'soon' }, 'tg')).toBe(tg.soon);
    expect(lobbyWaitText({ kind: 'countdown', digit: 2 }, 'tg')).toBe(tg.starting);
    expect(waitText({ state: 'countdown' }, 'tg')).toBe(tg.starting);
    expect(lobbyMinutesText({ minutes: 30 }, 'tg')).toBe('Вақт: 30 дақиқа');
    expect(lobbyMinutesText({ minutes: null }, 'tg')).toBe('');
  });
});

describe('страница ученика: текст ошибки на языке билета', () => {
  const err = (code: string, message = 'Текст сервера') => ({ code, message, status: 400 });
  it('русский: текст сервера как есть', () => {
    expect(examErrorText(err('bad_name', 'Введите фамилию и имя (от 2 до 80 знаков).'), 'ru')).toBe('Введите фамилию и имя (от 2 до 80 знаков).');
    expect(examErrorText(err('network', 'Нет связи с сервером. Проверьте интернет.'), undefined)).toBe('Нет связи с сервером. Проверьте интернет.');
  });
  it('таджикский: текст по коду ошибки, а не русский текст сервера', () => {
    expect(examErrorText(err('bad_name'), 'tg')).toBe(tg.errors.bad_name);
    expect(examErrorText(err('network'), 'tg')).toBe(tg.errors.network);
    expect(examErrorText(err('session_not_started'), 'tg')).toBe(tg.errors.session_not_started);
  });
  it('таджикский: неизвестный код — общий таджикский текст, не русский', () => {
    expect(examErrorText(err('error', 'Внутренняя ошибка. Попробуйте ещё раз.'), 'tg')).toBe(tg.errorFallback);
  });
  it('не ошибка сервера (без кода) — общий текст', () => {
    expect(examErrorText(new Error('boom'), 'ru')).toBe(ru.errorFallback);
    expect(examErrorText(null, 'tg')).toBe(tg.errorFallback);
  });
  it('все коды ошибок действия ученика tg-exam переведены', () => {
    for (const code of ['network', 'bad_init_data', 'bad_code', 'not_found', 'bad_name', 'no_tickets', 'start_failed', 'bad_question', 'bad_answer', 'question_locked', 'question_burned', 'not_started', 'session_not_started', 'review_not_ready', 'bad_report', 'report_no_question', 'report_limit', 'not_scheduled', 'not_open_yet', 'homework_over', 'results_pending']) {
      expect(tg.errors[code], code).toBeTruthy();
    }
  });
});

describe('страница ученика: домашка', () => {
  // Время по часам телефона: дата собрана в местном поясе, поэтому ответ не зависит от пояса машины
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();

  it('время срока: дата и часы, в тот же день — только часы', () => {
    expect(examWhen(at(12, 15), 'ru')).toBe('12 декабря в 15:00');
    expect(examWhen(at(12, 15), 'tg')).toBe('12 декабр, соати 15:00');
    expect(examWhen(at(12, 18), 'ru', at(12, 15))).toBe('18:00');
    expect(examWhen(at(13, 9, 5), 'ru', at(12, 15))).toBe('13 декабря в 09:05');
    expect(examWhen('не дата', 'ru')).toBe('');
  });

  it('минуты по-русски склоняются', () => {
    expect([1, 2, 5, 11, 21, 22, 30, 45].map(minutesRu)).toEqual(['1 минута', '2 минуты', '5 минут', '11 минут', '21 минута', '22 минуты', '30 минут', '45 минут']);
  });

  it('экраны домашки на обоих языках', () => {
    expect(ru.hwOpens('12 декабря в 15:00', '18:00', 30)).toBe('Домашка откроется 12 декабря в 15:00. Сдать можно до 18:00, на билет 30 минут.');
    expect(tg.hwOpens('12 декабр, соати 15:00', '18:00', 30)).toContain('18:00');
    expect(ru.hwStartHint(30, '18:00')).toBe('На билет 30 минут. Начать можно до 18:00.');
    expect(tg.hwStartHint(30, '18:00')).toBe('Барои билет 30 дақиқа. То 18:00 оғоз кардан мумкин аст.');
    expect(ru.hwAcceptedTitle).toBe('Работа принята');
    expect(ru.hwAcceptedText).toBe('Ваш балл и разбор придут в бот, когда закончится срок и последний ученик сдаст билет.');
    expect(ru.hwOverTitle).toBe('Срок домашки закончился');
    expect(ru.hwStart).toBe('Начать билет');
    expect(ru.hwRegister).toBe('Записаться');
  });
});
