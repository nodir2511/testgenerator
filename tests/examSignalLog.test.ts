import { describe, it, expect } from 'vitest';
import { createSignalLog, SIGNAL_BATCH, SIGNAL_BUFFER } from '../src/exam/signalLog';

describe('журнал сигналов страницы билета', () => {
  it('запись: время телефона, короткое имя и целые числа', () => {
    let t = 5000;
    const log = createSignalLog(() => t);
    log.add('vh');
    t = 5300;
    log.add('rs', 384.4, 799.6);
    expect(log.take()).toEqual([[5000, 'vh'], [5300, 'rs', 384, 800]]);
    expect(log.size).toBe(0);
  });

  it(`уходит пачками не больше ${SIGNAL_BATCH}: остальное — со следующим сигналом связи`, () => {
    const log = createSignalLog(() => 1);
    for (let i = 0; i < SIGNAL_BATCH + 5; i++) log.add('fo', i);
    const first = log.take();
    expect(first).toHaveLength(SIGNAL_BATCH);
    expect(first[0]).toEqual([1, 'fo', 0]);
    expect(log.take().map((e) => e[2])).toEqual([SIGNAL_BATCH, SIGNAL_BATCH + 1, SIGNAL_BATCH + 2, SIGNAL_BATCH + 3, SIGNAL_BATCH + 4]);
    expect(log.take()).toEqual([]);
  });

  it('пачка не дошла (нет связи) — возвращается в начало, порядок записей прежний', () => {
    const log = createSignalLog(() => 1);
    log.add('vh'); log.add('vv');
    const batch = log.take();
    log.add('bl');
    log.restore(batch);
    expect(log.take().map((e) => e[1])).toEqual(['vh', 'vv', 'bl']);
  });

  it(`в памяти не больше ${SIGNAL_BUFFER} записей: при долгой потере связи вытесняются самые старые`, () => {
    const log = createSignalLog(() => 1);
    for (let i = 0; i < SIGNAL_BUFFER + 10; i++) log.add('fo', i);
    expect(log.size).toBe(SIGNAL_BUFFER);
    expect(log.take()[0]).toEqual([1, 'fo', 10]);
    const big = Array.from({ length: SIGNAL_BUFFER }, (_, i): [number, string, number] => [1, 'bl', i]);
    log.restore(big);
    expect(log.size).toBe(SIGNAL_BUFFER);
  });
});
