import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useDialog } from '../hooks/useDialog';
import { notifyError, notifySuccess } from '../lib/errors';
import { REPORT_MAX, reportQuestion, reportTextOk } from '../lib/questionReports';

// Кнопка-флажок «Сообщить об ошибке» у вопроса: окно с полем текста, сообщение получает админ предмета.

export function ReportQuestionButton({ questionId, source, n, className }: {
  questionId: string;
  source: 'bank' | 'ticket';
  /** Номер вопроса в билете — для подписи кнопки */
  n?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = n ? `Сообщить об ошибке в вопросе № ${n}` : 'Сообщить об ошибке в вопросе';
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        title="Сообщить об ошибке"
        className={className ?? 'w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:text-amber-700 hover:bg-amber-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'}
      >
        <Flag className="w-4 h-4" />
      </button>
      {open && createPortal(<ReportDialog questionId={questionId} source={source} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function ReportDialog({ questionId, source, onClose }: { questionId: string; source: 'bank' | 'ticket'; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  useDialog(ref, () => { if (!busy) onClose(); });

  const send = async () => {
    if (!reportTextOk(text) || busy) return;
    setBusy(true);
    try {
      await reportQuestion(questionId, text, source);
      qc.invalidateQueries({ queryKey: ['question_reports'] });
      notifySuccess('Спасибо! Сообщение отправлено администратору предмета.');
      onClose();
    } catch (e) {
      notifyError(e, 'Не удалось отправить сообщение');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-slate-950/50 sm:p-4" onClick={() => { if (!busy) onClose(); }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-amber-50 text-amber-700">
            <Flag className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="report-title" className="text-base font-bold text-slate-900 leading-snug">Сообщить об ошибке</h2>
            <p className="mt-1 text-sm text-slate-700 leading-relaxed">Что не так с вопросом? Сообщение получит администратор предмета.</p>
          </div>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, REPORT_MAX))}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(); }}
          rows={4}
          placeholder="Например: верный ответ — B, а не C; опечатка в варианте D"
          aria-label="Описание ошибки"
          className="mt-4 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!reportTextOk(text) || busy}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-sm font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            {busy ? 'Отправляю…' : 'Отправить'}
          </button>
        </div>
      </div>
    </div>
  );
}
