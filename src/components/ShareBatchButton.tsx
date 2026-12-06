import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Share2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useDialog } from '../hooks/useDialog';
import { notifyError, notifyInfo, notifySuccess } from '../lib/errors';
import { Button } from './ui';

// «Поделиться набором»: копия набора уходит выбранным коллегам и появляется у них в «Архиве билетов»
// (RPC share_targets и share_ticket_batch, supabase/sql/ticket_batch_share.sql).

interface Target { id: string; name: string }

async function fetchTargets(batchId: string): Promise<Target[]> {
  const { data, error } = await supabase.rpc('share_targets', { p_batch_id: batchId });
  if (error) throw error;
  return (data ?? []) as Target[];
}

export function ShareBatchButton({ batchId, title }: { batchId: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" className="bg-white" icon={Share2} onClick={() => setOpen(true)}>
        Поделиться
      </Button>
      {open && createPortal(<ShareDialog batchId={batchId} title={title} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function ShareDialog({ batchId, title, onClose }: { batchId: string; title: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  useDialog(ref, () => { if (!busy) onClose(); });

  const targets = useQuery({ queryKey: ['share_targets', batchId], queryFn: () => fetchTargets(batchId), staleTime: 60_000 });
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (targets.data ?? []).filter((t) => !f || t.name.toLowerCase().includes(f));
  }, [targets.data, filter]);

  const toggle = (id: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const send = async () => {
    if (!picked.size || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('share_ticket_batch', { p_batch_id: batchId, p_user_ids: Array.from(picked) });
      if (error) throw error;
      const sent = Number(data) || 0;
      if (sent === 0) notifyInfo('У выбранных коллег копия этого набора уже есть.');
      else notifySuccess(sent === 1 ? 'Копия набора отправлена: она появится в «Архиве билетов» коллеги.' : `Копия набора отправлена ${sent} коллегам: она появится в их «Архиве билетов».`);
      onClose();
    } catch (e) {
      notifyError(e, 'Не удалось отправить набор');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-slate-950/50 sm:p-4" onClick={() => { if (!busy) onClose(); }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        className="w-full sm:max-w-md max-h-[85vh] flex flex-col bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="share-title" className="text-base font-bold text-slate-900 leading-snug">Поделиться набором</h2>
        <p className="mt-1 text-sm text-slate-700 leading-relaxed break-words">
          Коллеги получат копию набора «{title}» в своём «Архиве билетов»: смогут скачать его, изменить и запустить классу. Ваш набор не изменится.
        </p>

        <label className="mt-4 relative block">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Найти преподавателя"
            aria-label="Найти преподавателя"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </label>

        <div className="mt-3 flex-1 min-h-[120px] overflow-y-auto rounded-xl border border-slate-200">
          {targets.isLoading ? (
            <p className="p-3 text-sm text-slate-500">Загружаю список…</p>
          ) : targets.isError ? (
            <p className="p-3 text-sm text-red-700">Не удалось загрузить список преподавателей.</p>
          ) : shown.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">{filter ? 'Никого не нашлось.' : 'Некому отправить: у этого предмета нет других преподавателей.'}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {shown.map((t) => (
                <li key={t.id}>
                  <label className="flex items-center gap-3 min-h-[44px] px-3 cursor-pointer hover:bg-slate-50">
                    <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={picked.has(t.id)} onChange={() => toggle(t.id)} />
                    <span className="text-sm text-slate-900 break-words">{t.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Отмена</Button>
          <Button variant="primary" icon={Share2} loading={busy} disabled={!picked.size} onClick={() => void send()}>
            {picked.size ? `Отправить (${picked.size})` : 'Отправить'}
          </Button>
        </div>
      </div>
    </div>
  );
}
