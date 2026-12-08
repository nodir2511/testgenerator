import type { CSSProperties } from 'react';
import { lobbyDigitWidth } from './examLogic';

export interface LobbyScreenProps {
  /** Название работы */
  title: string;
  /** Подпись над номером: «Ваш вариант» */
  label: string;
  /** Номер варианта или прочерк */
  variant: string;
  /** Что сейчас происходит: «Ждите…», «Скоро начнём…», «Начинаем!» */
  wait: string;
  /** «Время: 30 мин», когда преподаватель выбрал длительность; иначе пусто */
  minutes: string;
  /** Предупреждение, когда ученик что-то сделал (уменьшил окно Telegram); пусто — нарушений нет */
  warn: string;
  /** «Нет связи…» или пусто */
  offline: string;
  /** Цифра отсчёта 3-2-1; null — отсчёт ещё не идёт */
  countdown: number | null;
}

/**
 * Вид зала ожидания. Пока нарушений нет, на экране почти один номер варианта — огромный, чтобы преподаватель видел его
 * издалека. Предупреждение появляется, только когда ученик что-то сделал: красная строка под номером, а сам номер
 * становится меньше (класс warned, см. exam.css). Общих правил здесь нет: правило о выходах стоит в самом билете.
 */
export function LobbyScreen({ title, label, variant, wait, minutes, warn, offline, countdown }: LobbyScreenProps) {
  return (
    <div className={`exam-app exam-lobby${warn ? ' warned' : ''}`} aria-live="polite">
      {countdown !== null ? (
        <div key={countdown} className="lobby-count">{countdown}</div>
      ) : (
        <>
          <div className="lobby-title">{title}</div>
          <div className="lobby-label">{label}</div>
          <div className="lobby-digit" style={{ '--w': lobbyDigitWidth(variant) } as CSSProperties}>{variant}</div>
        </>
      )}
      {warn && <div className="lobby-warn" role="alert">{warn}</div>}
      {countdown === null && <div className="lobby-wait">{wait}</div>}
      {minutes && <div className="lobby-wait">{minutes}</div>}
      <div className="lobby-offline">{offline}</div>
    </div>
  );
}
