import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Rocket, Users } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { EXAM_LINKS_KEY, fetchExamLinks, type ExamLinkRow } from '../lib/examLinks';
import { homeworkStage, isHomework, linkState, summaryText } from '../lib/examView';
import { Badge, Button, Card, EmptyState, PageHeader, SkeletonList } from './ui';
import { LaunchDialog } from './exams/LaunchDialog';
import { ExamBoard } from './exams/ExamBoard';

/** Набор, выбранный ссылкой #exams/<id> (кнопка «Запустить классу» в архиве и генераторе) */
const batchFromHash = (): string | null => {
  const m = window.location.hash.match(/^#exams\/([0-9a-f-]{36})/i);
  return m ? m[1] : null;
};

const fmtDate = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * Строка запуска в списке: название набора, предмет, срок, сводка и состояние; нажатие раскрывает таблицу учеников.
 * На телефоне название переносится целиком, а значки состояния стоят под ним; на широком экране — справа в строку.
 */
export const LaunchHeader: React.FC<{ link: ExamLinkRow; now: number; expanded: boolean; showAuthor: boolean; onToggle: () => void }> = ({ link: l, now, expanded, showAuthor, onToggle }) => {
  const state = linkState(l, now);
  const hw = isHomework(l);
  // Домашка: «Запланирована» до начала срока, затем «Идёт»; зала ожидания у неё нет
  const scheduled = hw && homeworkStage(l, now) === 'scheduled';
  const badges = (
    <>
      {hw && <Badge tone="info">Домашка</Badge>}
      <Badge tone={scheduled ? 'info' : state === 'open' ? 'success' : state === 'waiting' ? 'info' : 'neutral'}>{scheduled ? 'Запланирована' : state === 'open' ? 'Идёт' : state === 'waiting' ? 'Ожидание' : 'Закрыт'}</Badge>
      {l.review_sent_at && <Badge tone="info">{hw ? 'итоги отправлены' : 'разбор отправлен'}</Badge>}
    </>
  );
  return (
    <button type="button" aria-expanded={expanded} onClick={onToggle} className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3 text-left">
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-900 break-words sm:truncate">{l.batch?.title ?? 'Набор удалён'}</div>
        <div className="text-sm text-slate-600 flex flex-wrap gap-x-3">
          {l.batch?.subject?.name && <span>{l.batch.subject.name}</span>}
          <span>{hw ? `с ${fmtDate(l.opens_at ?? l.created_at)} до ${fmtDate(l.starts_until ?? l.closes_at)}` : `до ${fmtDate(l.closes_at)}`}</span>
          <span>{summaryText(l.counts, state)}</span>
          {showAuthor && l.creator && <span>Автор: {l.creator.full_name || l.creator.email}</span>}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">{badges}</div>
      </div>
      <div className="hidden sm:flex items-center gap-3 shrink-0">{badges}</div>
      <ChevronDown className={`w-5 h-5 shrink-0 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
    </button>
  );
};

export const ExamsView: React.FC = () => {
  const { isOwner } = useAuth();
  const [launchFor, setLaunchFor] = useState<{ batchId: string | null } | null>(() => {
    const id = batchFromHash();
    return id ? { batchId: id } : null;
  });
  const [openCode, setOpenCode] = useState<string | null>(null);

  // Адрес с набором — одноразовый: после открытия окна возвращаем чистый #exams, иначе обновление страницы снова откроет окно
  useEffect(() => {
    if (batchFromHash()) window.history.replaceState(null, '', '#exams');
    const onPop = () => {
      const id = batchFromHash();
      if (id) { setLaunchFor({ batchId: id }); window.history.replaceState(null, '', '#exams'); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const { data: links = [], isLoading } = useQuery({
    queryKey: [...EXAM_LINKS_KEY, isOwner],
    queryFn: () => fetchExamLinks(isOwner),
    // пока есть открытые запуски, цифры «сдали / идут» обновляются сами
    refetchInterval: (q) => ((q.state.data as ExamLinkRow[] | undefined)?.some((l) => ['open', 'waiting'].includes(linkState(l, Date.now()))) ? 10_000 : false),
    meta: { action: 'Не удалось загрузить запуски' },
  });

  const now = Date.now();
  const launchBtn = <Button variant="primary" icon={Rocket} onClick={() => setLaunchFor({ batchId: null })}>Запустить классу</Button>;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Users}
        title="Билеты классу"
        description="Запустите набор билетов в классе или задайте домашку на срок — ученики пройдут билеты в Telegram. Результаты появятся здесь."
        actions={launchBtn}
      />

      {isLoading ? <SkeletonList /> : links.length === 0 ? (
        <Card>
          <EmptyState
            icon={Rocket}
            title="Запусков пока нет"
            description="Выберите свой набор билетов и нажмите «Запустить классу»: вы получите ссылку и QR-код. Ученики откроют их в Telegram, введут имя и пройдут свой билет, а оценки появятся в таблице."
            action={launchBtn}
          />
        </Card>
      ) : (
        <div className="space-y-2">
          {links.map((l) => {
            const expanded = openCode === l.code;
            return (
              <Card key={l.code} padding="none">
                <LaunchHeader link={l} now={now} expanded={expanded} showAuthor={isOwner} onToggle={() => setOpenCode(expanded ? null : l.code)} />
                {expanded && <div className="px-3 sm:px-4 pb-4 border-t border-slate-100 pt-3"><ExamBoard link={l} /></div>}
              </Card>
            );
          })}
        </div>
      )}

      {launchFor && (
        <LaunchDialog
          initialBatchId={launchFor.batchId}
          onClose={() => setLaunchFor(null)}
          onCreated={(l) => setOpenCode(l.code)}
        />
      )}
    </div>
  );
};
