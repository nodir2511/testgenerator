// Отметка «набор билетов использовали»: от неё зависит автоочистка забытых наборов (supabase/sql/stale_batches.sql).
import { supabase } from './supabase';

/** Сообщает базе, что набор открыли, скачали или правят. Ошибки глушит: отметка не должна мешать работе. */
export function markBatchUsed(batchId: string | null | undefined): void {
  if (!batchId) return;
  void Promise.resolve(supabase.rpc('touch_ticket_batch', { p_batch: batchId })).catch(() => { /* нет связи — не страшно */ });
}
