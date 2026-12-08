import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send, X, Loader2, Copy, Check, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { inBaseRegion } from '../lib/fnRegion';
import { useAuth } from '../hooks/useAuth';
import { useDialog } from '../hooks/useDialog';
import { confirmAction } from '../lib/confirm';
import { Button, IconButton } from './ui';
import { FIRST_STEPS_KEY, OPEN_TELEGRAM_EVENT } from './FirstSteps';

const BOT_USERNAME = import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined;

export const TelegramLink: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // «Первые шаги» просят открыть окно; кнопок две (шапка компьютера и телефона) — открывает только видимая
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onOpen = () => { if (trigger.current?.offsetParent) setOpen(true); };
    window.addEventListener(OPEN_TELEGRAM_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TELEGRAM_EVENT, onOpen);
  }, []);

  const { data: linked } = useQuery({
    queryKey: ['telegram_link', user?.id],
    enabled: Boolean(user?.id) && open,
    // пока ждём активацию в боте — проверяем привязку каждые 3 секунды
    refetchInterval: (q) => (code && q.state.data === false ? 3000 : false),
    queryFn: async () => {
      const { data } = await supabase.from('telegram_links').select('chat_id').eq('user_id', user!.id).maybeSingle();
      return Boolean(data);
    },
  });

  // Имя бота: из настроек сборки, а если не задано — спрашиваем у сервера (Telegram getMe)
  const { data: botName } = useQuery({
    queryKey: ['telegram_bot_name'],
    enabled: open && !BOT_USERNAME,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { data } = await supabase.functions.invoke(inBaseRegion('send-to-telegram'), { body: { action: 'bot' } });
      return (data?.username as string | undefined) ?? null;
    },
  });
  const botUsername = BOT_USERNAME || botName || undefined;

  const getCode = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc('create_telegram_link_code');
    setBusy(false);
    if (err) setError(err.message);
    else setCode(data as string);
  };

  // Сразу при открытии: если аккаунт не привязан — готовим код и ссылку на бота
  useEffect(() => {
    if (open && linked === false && !code && !busy && !error) getCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, linked]);

  useEffect(() => { if (!open) { setCode(null); setError(null); } }, [open]);
  // Код убираем, когда привязка только что состоялась; при «Привязать другой чат» (уже привязан) он нужен
  const panel = useRef<HTMLDivElement>(null);
  useDialog(panel, () => setOpen(false), open);
  const wasLinked = useRef(linked);
  useEffect(() => {
    if (linked && !wasLinked.current && code) setCode(null);
    if (linked !== wasLinked.current) queryClient.invalidateQueries({ queryKey: [FIRST_STEPS_KEY] });
    wasLinked.current = linked;
  }, [linked, code, queryClient]);

  const unlink = async () => {
    if (!(await confirmAction({
      title: 'Отвязать Telegram?',
      message: 'Бот перестанет присылать файлы в ваш Telegram. Привязать снова можно в любой момент.',
      confirmLabel: 'Отвязать', cancelLabel: 'Оставить', tone: 'danger',
    }))) return;
    await supabase.from('telegram_links').delete().eq('user_id', user!.id);
    queryClient.invalidateQueries({ queryKey: ['telegram_link'] });
  };

  const command = code ? `/start ${code}` : '';
  const deepLink = code && botUsername ? `https://t.me/${botUsername}?start=${code}` : null;

  return (
    <>
      <button
        ref={trigger}
        onClick={() => setOpen(true)}
        data-tip="telegram-link"
        className="p-2 text-slate-500 hover:text-indigo-600 rounded-xl transition min-h-[40px]"
        title="Telegram-бот"
        aria-label="Telegram-бот"
      >
        <Send className="w-4 h-4" />
      </button>

      {/* Окно рисуется в body: внутри шапки (backdrop-blur) fixed-слой прижимался бы к шапке и обрезался.
          На телефоне — шторка снизу, на компьютере — окно по центру */}
      {open && createPortal(
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 sm:p-4" onClick={() => setOpen(false)}>
          <div
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Telegram-бот"
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-1 bg-slate-200 rounded-full mx-auto -mt-1 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-900 flex items-center"><Send className="w-5 h-5 mr-2 text-indigo-600" />Telegram-бот</h3>
              <button onClick={() => setOpen(false)} className="w-10 h-10 -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100" aria-label="Закрыть"><X className="w-5 h-5" /></button>
            </div>

            <p className="text-sm text-slate-600">
              Бот создаёт билеты с теми же настройками, что и сайт, и присылает файл Word прямо в чат.
            </p>

            <div className={`text-sm font-semibold px-3 py-2.5 rounded-xl ${linked ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
              {linked ? '✅ Telegram привязан к вашему аккаунту' : 'Telegram пока не привязан'}
            </div>

            {!code && busy && !linked && (
              <div className="flex items-center text-sm text-slate-500"><Loader2 className="w-4 h-4 mr-2 animate-spin" />Готовлю ссылку для активации…</div>
            )}

            {code ? (
              <div className="space-y-3">
                {deepLink && (
                  <>
                    <a
                      href={deepLink}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full min-h-[48px] px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-base font-bold flex items-center justify-center"
                    >
                      <ExternalLink className="w-4 h-4 mr-2" />Открыть бота и активировать
                    </a>
                    <p className="text-xs text-slate-500">
                      В Telegram нажмите <strong>«Start / Запустить»</strong> — аккаунт привяжется автоматически (ссылка действует 10 минут).
                    </p>
                    <p className="text-xs text-slate-500">Если ссылка не открылась — отправьте боту вручную:</p>
                  </>
                )}
                {!deepLink && (
                  <p className="text-xs text-slate-500">
                    {botUsername ? <>Откройте <strong>@{botUsername}</strong> и отправьте</> : 'Откройте бота и отправьте'} сообщение (код действует 10 минут):
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-slate-100 rounded-lg px-3 py-2 text-sm font-mono">{command}</code>
                  <IconButton
                    icon={copied ? Check : Copy}
                    label={copied ? 'Скопировано' : 'Скопировать команду'}
                    variant="secondary"
                    onClick={() => { navigator.clipboard?.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                    className={copied ? 'text-emerald-600' : undefined}
                  />
                </div>
              </div>
            ) : (
              <Button variant="primary" size="lg" className="w-full" onClick={getCode} disabled={busy}>
                {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {linked ? 'Привязать другой чат' : 'Получить код привязки'}
              </Button>
            )}

            {error && <p className="text-xs text-red-600">{error}</p>}

            {linked && (
              <button onClick={unlink} className="min-h-[40px] text-sm text-rose-600 hover:text-rose-800 font-semibold">Отвязать Telegram</button>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
