import { describe, expect, it } from 'vitest';
import { bankDupDoc, type BankQ } from '../src/lib/bankScan';
import { buildIndex, findPairs, findSimilar, normalizeText, type DupDoc } from '../src/lib/duplicates';

const doc = (id: string, content: string, options?: string[], answer?: string, correct?: string[]): DupDoc => ({ id, variants: [{ content, options, answer: correct ?? null }], answer });

describe('normalizeText', () => {
  it('убирает теги, регистр, знаки и ё', () => {
    expect(normalizeText('Формула <b>H<sub>2</sub>O</b>, Ёлка?')).toBe('формула h2o елка');
  });
});

describe('findSimilar', () => {
  const bank = [
    doc('a', 'Какой элемент имеет атомный номер 6?', ['Углерод', 'Азот', 'Кислород', 'Бор']),
    doc('b', 'Сколько электронов у атома натрия?', ['9', '10', '11', '12']),
    doc('c', 'Найдите скорость тела, если путь 10 м, время 2 с', undefined, '5'),
  ];
  const index = buildIndex(bank);

  it('находит точный дубль даже с другим порядком вариантов и регистром', () => {
    const m = findSimilar(index, doc('new', 'КАКОЙ ЭЛЕМЕНТ ИМЕЕТ АТОМНЫЙ НОМЕР 6', ['Бор', 'Кислород', 'Азот', 'Углерод']));
    expect(m[0]?.id).toBe('a');
    expect(m[0].exact).toBe(true);
  });

  it('находит почти одинаковую формулировку', () => {
    const m = findSimilar(index, doc('new', 'Какой химический элемент имеет атомный номер 6?', ['Углерод', 'Азот', 'Кислород', 'Бор']));
    expect(m[0]?.id).toBe('a');
    expect(m[0].exact).toBe(false);
  });

  it('одинаковая формулировка с другими вариантами — не дубль', () => {
    const m = findSimilar(index, doc('new', 'Какой элемент имеет атомный номер 6?', ['Гелий', 'Неон', 'Аргон', 'Криптон']));
    expect(m.find((x) => x.id === 'a')).toBeUndefined();
  });

  it('открытый вопрос с другим ответом — расхождение ответов, а не дубль', () => {
    const diff = findSimilar(index, doc('new', 'Найдите скорость тела, если путь 10 м, время 2 с', undefined, '7'));
    expect(diff[0]).toMatchObject({ id: 'c', answerDiffers: true, exact: false });
    expect(findSimilar(index, doc('new', 'Найдите скорость тела, если путь 10 м, время 2 с', undefined, '5'))[0]).toMatchObject({ id: 'c', answerDiffers: false, exact: true });
  });

  it('тест с теми же вариантами, но другим верным ответом — расхождение ответов', () => {
    const base = buildIndex([doc('a', 'Какой газ входит в состав воздуха больше всего?', ['Азот', 'Кислород', 'Аргон', 'Углекислый газ'], undefined, ['Азот'])]);
    const other = findSimilar(base, doc('n', 'Какой газ входит в состав воздуха больше всего?', ['Кислород', 'Азот', 'Углекислый газ', 'Аргон'], undefined, ['Кислород']));
    expect(other[0]).toMatchObject({ id: 'a', answerDiffers: true, exact: false });
    const same = findSimilar(base, doc('n', 'Какой газ входит в состав воздуха больше всего?', ['Кислород', 'Азот', 'Углекислый газ', 'Аргон'], undefined, ['Азот']));
    expect(same[0]).toMatchObject({ id: 'a', answerDiffers: false, exact: true });
  });

  it('«какой из вариантов щёлочь»: другие варианты и другой верный ответ — разные вопросы', () => {
    const q = 'Какой из вариантов является щёлочью?';
    const base = buildIndex([
      doc('a', q, ['NaOH', 'HCl', 'H2SO4', 'NaCl'], undefined, ['NaOH']),
      doc('b', q, ['KOH', 'HCl', 'H2SO4', 'NaCl'], undefined, ['KOH']),
    ]);
    expect(findSimilar(base, doc('n', q, ['Ca(OH)<sub>2</sub>', 'HCl', 'H2SO4', 'NaCl'], undefined, ['Ca(OH)2']), { threshold: 0.5 })).toHaveLength(0);
  });

  it('если верный ответ у одного из вопросов неизвестен — расхождением не считается', () => {
    const base = buildIndex([doc('a', 'Вопрос про воздух и газы', ['Азот', 'Кислород'], undefined, ['Азот'])]);
    expect(findSimilar(base, doc('n', 'Вопрос про воздух и газы', ['Азот', 'Кислород']))[0].answerDiffers).toBe(false);
  });

  it('разные вопросы не находятся', () => {
    expect(findSimilar(index, doc('new', 'Столица Таджикистана', ['Душанбе', 'Худжанд']))).toHaveLength(0);
  });

  it('сравнивает по языкам: таджикский текст находит двуязычный вопрос', () => {
    const bi: DupDoc = { id: 'bi', variants: [{ content: 'Какой элемент имеет номер 6?' }, { content: 'Кадом унсур рақами 6 дорад?' }] };
    const m = findSimilar(buildIndex([bi]), doc('new', 'Кадом унсур рақами 6 дорад?'));
    expect(m[0]?.id).toBe('bi');
  });
});

describe('findPairs', () => {
  it('каждая пара находится один раз', () => {
    const pairs = findPairs([
      doc('1', 'Вопрос про воду и её свойства', ['а', 'б']),
      doc('2', 'Вопрос про воду и её свойства', ['а', 'б']),
      doc('3', 'Совсем другое: вычислите массу'),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ a: '1', b: '2', exact: true });
  });
});

describe('вопросы к разным текстам', () => {
  const q = (id: string, passage_id: string | null) => bankDupDoc({
    id, type: 'test', content: 'What is next to the chair?', passage_id,
    options: ['a passport', 'a ticket', 'a watch', 'an umbrella'].map((text, i) => ({ id: `${id}-${i}`, text, is_correct: i === 0 })),
  } as BankQ);

  it('одинаковый вопрос из двух разных текстов — не дубль', () => {
    expect(findPairs([q('a', 'text-1'), q('b', 'text-2')])).toEqual([]);
  });

  it('вопрос из текста и такой же одиночный — не дубль', () => {
    expect(findPairs([q('a', 'text-1'), q('b', null)])).toEqual([]);
  });

  it('повтор внутри одного текста находится', () => {
    expect(findPairs([q('a', 'text-1'), q('b', 'text-1')])).toHaveLength(1);
  });
});
