// Журнал сигналов страницы билета: что телефон сообщил странице (скрыта, без фокуса, размер окна, заморозка).
// Уходит на сервер пачками вместе с сигналом связи (exam_attempts.signals) — по нему видно, что на самом деле
// сообщает каждый телефон, когда экран делят или поверх открывают окно. На уходы и баллы журнал не влияет.

/** Запись: время по часам телефона (мс), короткое имя сигнала и числа к нему */
export type SignalEvent = [number, string, ...number[]];

/** Столько записей уходит с одним сигналом связи */
export const SIGNAL_BATCH = 80;
/** Столько записей страница держит в памяти, пока нет связи; дальше вытесняются самые старые */
export const SIGNAL_BUFFER = 240;

export interface SignalLog {
  add(code: string, ...n: number[]): void;
  /** Забрать пачку для отправки */
  take(): SignalEvent[];
  /** Пачка не дошла: вернуть её в начало очереди */
  restore(batch: SignalEvent[]): void;
  readonly size: number;
}

export function createSignalLog(now: () => number = Date.now): SignalLog {
  let buf: SignalEvent[] = [];
  const trim = () => { if (buf.length > SIGNAL_BUFFER) buf = buf.slice(buf.length - SIGNAL_BUFFER); };
  return {
    add(code, ...n) { buf.push([now(), code, ...n.map((x) => Math.round(x))]); trim(); },
    take() { return buf.splice(0, SIGNAL_BATCH); },
    restore(batch) { buf = [...batch, ...buf]; trim(); },
    get size() { return buf.length; },
  };
}
