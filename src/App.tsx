import React, { Suspense, lazy, useState } from 'react';
import { useAuth } from './hooks/useAuth';
import { isSupabaseConfigured } from './lib/supabase';
// Тяжёлые разделы грузятся по требованию — сайт открывается быстрее
const TaxonomyManager = lazy(() => import('./components/TaxonomyManager').then((m) => ({ default: m.TaxonomyManager })));
const QuestionList = lazy(() => import('./components/QuestionList').then((m) => ({ default: m.QuestionList })));
const QuestionForm = lazy(() => import('./components/QuestionForm').then((m) => ({ default: m.QuestionForm })));
const TicketGenerator = lazy(() => import('./components/TicketGenerator').then((m) => ({ default: m.TicketGenerator })));
const SavedTicketsView = lazy(() => import('./components/SavedTicketsView').then((m) => ({ default: m.SavedTicketsView })));
const BulkImport = lazy(() => import('./components/BulkImport').then((m) => ({ default: m.BulkImport })));
const UserManagementView = lazy(() => import('./components/UserManagementView').then((m) => ({ default: m.UserManagementView })));
const ClusterExam = lazy(() => import('./components/ClusterExam').then((m) => ({ default: m.ClusterExam })));
const TrashView = lazy(() => import('./components/TrashView').then((m) => ({ default: m.TrashView })));
const GamesView = lazy(() => import('./components/GamesView').then((m) => ({ default: m.GamesView })));
const ReleasesView = lazy(() => import('./components/ReleasesView').then((m) => ({ default: m.ReleasesView })));
const QuestionUsageView = lazy(() => import('./components/QuestionUsageView').then((m) => ({ default: m.QuestionUsageView })));
const QualityView = lazy(() => import('./components/QualityView').then((m) => ({ default: m.QualityView })));
const QuestionReportsView = lazy(() => import('./components/QuestionReportsView').then((m) => ({ default: m.QuestionReportsView })));
const ExamsView = lazy(() => import('./components/ExamsView').then((m) => ({ default: m.ExamsView })));
const StatsView = lazy(() => import('./components/StatsView').then((m) => ({ default: m.StatsView })));
const ProfileView = lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
import { AuthModal } from './components/AuthModal';
import { Logo } from './components/Logo';
import { ChangePasswordScreen } from './components/ChangePasswordScreen';
import { OwnPasswordDialog } from './components/OwnPasswordDialog';
import { TelegramLink } from './components/TelegramLink';
import { useDialog } from './hooks/useDialog';
import { WhatsNewModal } from './components/WhatsNewModal';
import { TipPopup } from './components/TipPopup';
import { FirstSteps } from './components/FirstSteps';
import { tipKeyOfTab } from './lib/tips';
import { confirmAction } from './lib/confirm';
import { SideNav, type SideNavGroup } from './components/SideNav';
import { shownTab, tabAllowed } from './lib/appTabs';
import { useUnreadReleases } from './hooks/useReleases';
import { Question, ROLE_LABELS } from './types/database';
import { 
  BookOpen, 
  Layers, 
  FileCheck2, 
  Sparkles, 
  Upload,
  Users,
  LogOut,
  ShieldCheck,
  User as UserIcon,
  Menu,
  BarChart3,
  Trash2,
  Bell,
  Gamepad2,
  X,
  FileQuestion,
  Loader2,
  MoreHorizontal,
  Rocket,
  ChevronRight,
  Flag
} from 'lucide-react';
import { IconButton } from './components/ui';
import { useQuery } from '@tanstack/react-query';
import { countOpenReports } from './lib/questionReports';

/** Число новых сообщений рядом с пунктом меню */
const NavBadge = ({ n }: { n?: number }) => n ? (
  <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-amber-500 text-white text-xs font-bold leading-5 text-center tabular-nums" aria-label={`новых: ${n}`}>{n > 99 ? '99+' : n}</span>
) : null;

type TabType = 'questions' | 'taxonomy' | 'generator' | 'saved_tickets' | 'bulk_import' | 'users' | 'stats' | 'usage' | 'quality' | 'trash' | 'cluster' | 'releases' | 'games' | 'exams' | 'reports' | 'profile';

// Раздел виден в адресе (#archive и т. п.): работает кнопка «Назад» на телефоне, на раздел можно дать ссылку
const TAB_HASH: Record<TabType, string> = {
  generator: 'generator', saved_tickets: 'archive', questions: 'questions', taxonomy: 'taxonomy',
  bulk_import: 'import', users: 'users', stats: 'stats', usage: 'usage', quality: 'quality', trash: 'trash', cluster: 'cluster', releases: 'news', games: 'games', exams: 'exams', reports: 'reports', profile: 'profile',
};
const tabFromHash = (hash: string): TabType | null => {
  const key = hash.replace(/^#/, '').split('/')[0];
  return (Object.keys(TAB_HASH) as TabType[]).find((t) => TAB_HASH[t] === key) ?? null;
};
const isFormHash = (hash: string) => hash.startsWith('#questions/');
// Несохранённые изменения в форме вопроса: true — можно уходить
const confirmLeaveForm = () => confirmAction({
  title: 'Закрыть вопрос без сохранения?',
  message: 'Внесённые изменения пропадут.',
  confirmLabel: 'Закрыть без сохранения',
  cancelLabel: 'Продолжить редактирование',
  tone: 'danger',
});

export const App: React.FC = () => {
  const { user, profile, isAdmin, isOwner, isStaff, signOut, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const fromHash = tabFromHash(window.location.hash);
    if (fromHash) return fromHash;
    const saved = localStorage.getItem('examiner_active_tab');
    const validTabs: TabType[] = ['questions', 'taxonomy', 'generator', 'saved_tickets', 'bulk_import', 'users', 'stats', 'usage', 'quality', 'trash', 'cluster', 'releases', 'games', 'exams', 'reports'];
    return (validTabs.includes(saved as TabType)) ? (saved as TabType) : 'generator';
  });
  const isGameOnly = profile?.role === 'game_teacher';
  // Кому какой раздел открыт — lib/appTabs.ts; «Профиль» открыт любой роли
  const access = { isGameOnly, isAdmin, isStaff, isOwner };
  // Новые сообщения об ошибках в вопросах — значок у пункта меню (видят те, кто правит предметы)
  const { data: openReports = 0 } = useQuery({ queryKey: ['question_reports', 'count'], queryFn: countOpenReports, enabled: !!user && isStaff, staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });
  const currentTab: TabType = shownTab(activeTab, access);

  // Вкладок администрирования больше, чем помещается на телефоне: полосу можно листать, активная вкладка всегда в кадре
  React.useEffect(() => {
    document.querySelector('[data-admin-tab-active="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [currentTab]);
  React.useEffect(() => {
    // «Профиль» не запоминаем: в следующий раз сайт откроется на последнем рабочем разделе
    if (activeTab !== 'profile') localStorage.setItem('examiner_active_tab', activeTab);
  }, [activeTab]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Состояние формы редактирования/добавления вопроса
  const [isQuestionFormOpen, setIsQuestionFormOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);

  // История браузера: разделы, форма вопроса и меню «Ещё» — отдельные шаги, «Назад» возвращает на предыдущий.
  // Ref-ы читаются в обработчике popstate, где состояние React может быть устаревшим.
  const formOpenRef = React.useRef(false);
  const formDirtyRef = React.useRef(false);
  const sheetOpenRef = React.useRef(false);
  // Окно «Сменить пароль» (со страницы «Профиль») — тоже шаг истории: «Назад» на телефоне закрывает окно, а не уводит из раздела
  const [passwordOpen, setPasswordOpen] = useState(false);
  const passwordOpenRef = React.useRef(false);
  const passwordBusyRef = React.useRef(false);
  const hashOf = (tab: TabType) => `#${TAB_HASH[tab]}`;

  React.useEffect(() => {
    // Открыли сайт со ссылкой на форму (после перезагрузки) — формы уже нет, показываем раздел
    window.history.replaceState(null, '', hashOf(tabFromHash(window.location.hash) ?? activeTab));
    const onPop = () => {
      if (passwordOpenRef.current) {
        // Пока пароль сохраняется, окно остаётся: человек должен увидеть, сменился ли пароль
        if (passwordBusyRef.current) { window.history.pushState(null, '', window.location.hash); return; }
        passwordOpenRef.current = false;
        setPasswordOpen(false);
        return;
      }
      if (sheetOpenRef.current) {
        sheetOpenRef.current = false;
        setMobileMenuOpen(false);
        return;
      }
      const hash = window.location.hash;
      if (formOpenRef.current && !isFormHash(hash)) {
        if (formDirtyRef.current) {
          // Шаг формы сразу возвращаем в историю, пока человек отвечает; «Закрыть» — снова шаг назад
          window.history.pushState(null, '', '#questions/edit');
          confirmLeaveForm().then((ok) => {
            if (!ok) return;
            formDirtyRef.current = false;
            window.history.back();
          });
          return;
        }
        formOpenRef.current = false;
        formDirtyRef.current = false;
        setIsQuestionFormOpen(false);
        setEditingQuestion(null);
      }
      // «Вперёд» на шаг уже закрытой формы: формы нет, поэтому шаг заменяем адресом раздела,
      // иначе следующее закрытие формы возвращалось бы на него и форма не закрывалась
      if (!formOpenRef.current && isFormHash(hash)) window.history.replaceState(null, '', hashOf(tabFromHash(hash) ?? 'questions'));
      const tab = tabFromHash(hash);
      if (tab) setActiveTab(tab);
    };
    window.addEventListener('popstate', onPop);
    // Закрытие вкладки с несохранённым вопросом — браузер спросит сам
    const onUnload = (e: BeforeUnloadEvent) => {
      if (formOpenRef.current && formDirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  const closeFormState = () => {
    formOpenRef.current = false;
    formDirtyRef.current = false;
    setIsQuestionFormOpen(false);
    setEditingQuestion(null);
  };

  // Переход в раздел. Из формы или меню «Ещё» — заменяем их шаг истории, чтобы «Назад» не открывал их снова
  const goTab = async (tab: TabType) => {
    if (formOpenRef.current && formDirtyRef.current && !(await confirmLeaveForm())) return false;
    const replace = formOpenRef.current || sheetOpenRef.current;
    sheetOpenRef.current = false;
    setMobileMenuOpen(false);
    if (formOpenRef.current) closeFormState();
    if (replace) window.history.replaceState(null, '', hashOf(tab));
    else if (window.location.hash !== hashOf(tab)) window.history.pushState(null, '', hashOf(tab));
    if (tab !== activeTab) window.scrollTo({ top: 0 });
    setActiveTab(tab);
    return true;
  };

  const openSheet = () => {
    sheetOpenRef.current = true;
    window.history.pushState(null, '', window.location.hash);
    setMobileMenuOpen(true);
  };
  const closeSheet = () => {
    if (sheetOpenRef.current) window.history.back();
  };
  const sheetPanel = React.useRef<HTMLDivElement>(null);
  useDialog(sheetPanel, closeSheet, mobileMenuOpen);

  // «Сменить пароль» на странице «Профиль»: окно добавляет свой шаг истории
  const openPassword = () => {
    window.history.pushState(null, '', window.location.hash);
    passwordOpenRef.current = true;
    setPasswordOpen(true);
  };
  const closePassword = () => {
    if (passwordOpenRef.current) window.history.back();
  };
  // Вышли из аккаунта (или сервер закрыл сессию) — следующему вошедшему окно не открываем
  React.useEffect(() => {
    if (user) return;
    passwordOpenRef.current = false;
    passwordBusyRef.current = false;
    setPasswordOpen(false);
  }, [user]);

  // Обновления сайта: окно «Что нового» при входе, пока есть непрочитанные версии
  const { unread, markRead } = useUnreadReleases();
  const [newsDismissed, setNewsDismissed] = useState(false);
  const showNews = !!user && !isGameOnly && !newsDismissed && unread.length > 0 && currentTab !== 'releases';
  const closeNews = () => {
    setNewsDismissed(true);
    markRead(unread.map((r) => r.id));
  };
  const openReleases = () => {
    goTab('releases');
  };

  // Подсказки «А вы знали?»: не в тот заход, когда показывали «Что нового»; «Показать» — только в доступный раздел
  const [newsShownThisSession, setNewsShownThisSession] = useState(false);
  React.useEffect(() => { if (showNews) setNewsShownThisSession(true); }, [showNews]);
  const canOpenTab = (tab: string) => {
    const t = tab as TabType;
    if (isGameOnly || !(t in TAB_HASH)) return false;
    return tabAllowed(t, access);
  };

  // Навигационные ссылки
  const navItems = isGameOnly ? [{ id: 'games', label: 'Игры', icon: Gamepad2 }] : [
    { id: 'questions', label: 'Банк вопросов', icon: FileQuestion },
    ...(isStaff ? [{ id: 'taxonomy', label: 'Предметы и темы', icon: Layers }] : []),
    { id: 'generator', label: 'Генератор билетов', icon: Sparkles },
    { id: 'saved_tickets', label: 'Архив билетов', icon: FileCheck2 },
    { id: 'exams', label: 'Билеты классу', icon: Rocket },
    ...(isStaff ? [{ id: 'bulk_import', label: 'Массовый импорт', icon: Upload }, { id: 'quality', label: 'Качество банка', icon: ShieldCheck }, { id: 'reports', label: 'Сообщения об ошибках', icon: Flag, badge: openReports }] : []),
    ...(isOwner ? [{ id: 'cluster', label: 'Экзамен-кластер', icon: BookOpen }] : []),
    ...(isAdmin ? [{ id: 'admin', label: 'Администрирование', icon: Users }] : []),
    { id: 'games', label: 'Игры', icon: Gamepad2 },
  ];
  // Боковое меню (широкие экраны): те же разделы, но по группам, а «Администрирование» раскрыто в три пункта
  const sideGroups: SideNavGroup[] = isGameOnly ? [{ title: 'Игры', items: [{ id: 'games', label: 'Игры', icon: Gamepad2 }] }] : [
    { title: 'Билеты', items: [
      { id: 'generator', label: 'Генератор билетов', icon: Sparkles },
      { id: 'saved_tickets', label: 'Архив билетов', icon: FileCheck2 },
      { id: 'exams', label: 'Билеты классу', icon: Rocket },
    ] },
    { title: 'Вопросы', items: [
      { id: 'questions', label: 'Банк вопросов', icon: FileQuestion },
      ...(isStaff ? [{ id: 'taxonomy', label: 'Предметы и темы', icon: Layers }, { id: 'bulk_import', label: 'Массовый импорт', icon: Upload }, { id: 'quality', label: 'Качество банка', icon: ShieldCheck }, { id: 'reports', label: 'Сообщения об ошибках', icon: Flag, badge: openReports }] : []),
    ] },
    ...(isAdmin ? [{ title: 'Администрирование', items: [
      { id: 'users', label: 'Пользователи', icon: Users },
      { id: 'stats', label: 'Статистика', icon: BarChart3 },
      ...(isOwner ? [{ id: 'usage', label: 'Подборы', icon: Layers }] : []),
      { id: 'trash', label: 'Корзина', icon: Trash2 },
    ] }] : []),
    ...(isOwner ? [{ title: 'Дополнительно', items: [
      { id: 'cluster', label: 'Экзамен-кластер', icon: BookOpen },
    ] }] : []),
    { title: 'Игры', items: [{ id: 'games', label: 'Игры', icon: Gamepad2 }] },
  ];
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try { return localStorage.getItem('examiner_sidenav_collapsed') === 'true'; } catch { return false; }
  });
  const toggleNav = () => setNavCollapsed((v) => {
    try { localStorage.setItem('examiner_sidenav_collapsed', String(!v)); } catch { /* память браузера недоступна — не страшно */ }
    return !v;
  });
  const isAdminSection = currentTab === 'users' || currentTab === 'stats' || currentTab === 'usage' || currentTab === 'trash';

  const openForm = (q: Question | null) => {
    setEditingQuestion(q);
    setIsQuestionFormOpen(true);
    formOpenRef.current = true;
    formDirtyRef.current = false;
    window.history.pushState(null, '', q ? '#questions/edit' : '#questions/new');
    window.scrollTo({ top: 0 });
  };
  const handleAddQuestion = () => openForm(null);
  const handleEditQuestion = (q: Question) => openForm(q);

  // Закрыть форму: шаг формы в истории убираем «Назад»-ом (popstate закроет форму)
  const closeForm = async (force = false) => {
    if (!force && formDirtyRef.current && !(await confirmLeaveForm())) return;
    formDirtyRef.current = false;
    if (isFormHash(window.location.hash)) window.history.back();
    else closeFormState();
  };

  // Пока идёт проверка сессии — показываем загрузку, не раскрывая содержимое
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
      </div>
    );
  }

  // Неавторизованным пользователям сайт полностью недоступен — только форма входа
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AuthModal isOpen={true} />
      </div>
    );
  }

  // Пароль задал администратор — сначала свой пароль, потом сайт
  if (profile?.must_change_password) {
    return <ChangePasswordScreen />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-sans text-slate-900 antialiased selection:bg-indigo-500/20 selection:text-indigo-900">
      {/* Главный заголовок */}
      <header className="bg-white/85 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-40 shadow-xs pt-[env(safe-area-inset-top)]">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Логотип */}

          <div
            role="link"
            tabIndex={0}
            aria-label="Экзаменатор — на главную"
            className="flex min-w-0 items-center space-x-3 cursor-pointer group rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            onClick={() => goTab('generator')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goTab('generator'); } }}
          >
            <div className="group-hover:scale-105 transition-transform">
              <Logo size="md" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-1.5">
                <h1 className="truncate font-bold text-base sm:text-lg text-slate-900 leading-tight tracking-tight">
                  Экзаменатор
                </h1>
              </div>
              <p className="hidden sm:block text-xs text-slate-500 font-medium">Банк вопросов и генератор билетов</p>
            </div>
          </div>




          {/* Шапка на компьютере: имя открывает «Профиль» (ФИО, пароль, тема); рядом — бот, «Что нового» и выход */}
          <div className="hidden md:flex items-center">
            <div className="flex items-center space-x-1 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-xs">
              <button
                type="button"
                onClick={() => goTab('profile')}
                data-tip="account-profile"
                title="Профиль: ФИО, пароль, тема оформления"
                aria-current={currentTab === 'profile' ? 'page' : undefined}
                className={`flex items-center space-x-2.5 min-h-[40px] pl-1.5 pr-1.5 rounded-xl text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  currentTab === 'profile' ? 'bg-indigo-50' : 'hover:bg-slate-100'
                }`}
              >
                <span className="w-7 h-7 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <UserIcon className="w-4 h-4" />
                </span>
                <span className="block min-w-0 max-w-[10rem] lg:max-w-[16rem]">
                  <span className="sr-only">Профиль: </span>
                  <span className="block truncate text-xs font-bold text-slate-800 leading-tight">
                    {profile?.full_name || user.email?.split('@')[0]}
                  </span>
                  <span className="flex items-center text-xs text-slate-500 font-semibold">
                    {isStaff ? (
                      <span className="text-amber-700 flex items-center">
                        <ShieldCheck className="w-3 h-3 mr-0.5" /> {isOwner ? 'Главный админ' : ROLE_LABELS[profile?.role ?? 'admin']}
                      </span>
                    ) : (
                      ROLE_LABELS[profile?.role ?? 'user']
                    )}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" aria-hidden />
              </button>
              {!isGameOnly && <TelegramLink />}
              <button 
                onClick={openReleases} 
                className="relative p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition min-h-[40px]" 
                title="Что нового" 
                aria-label="Что нового"
              >
                <Bell className="w-4 h-4" />
                {unread.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[11px] leading-none font-bold flex items-center justify-center animate-pulse motion-reduce:animate-none">
                    {unread.length}
                  </span>
                )}
              </button>
              <IconButton
                icon={LogOut}
                label="Выйти"
                onClick={() => signOut()}
                className="w-10 h-10 text-slate-500 hover:text-red-600 hover:bg-red-50"
              />
            </div>
          </div>

          {/* Мобильные быстрые кнопки в шапке */}
          <div className="md:hidden flex shrink-0 items-center space-x-1.5">
            {!isGameOnly && <TelegramLink />}
            <button 
              onClick={openReleases} 
              className="relative p-2 text-slate-500 hover:text-indigo-600 active:scale-90 rounded-xl transition hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center" 
              title="Что нового" 
              aria-label="Что нового"
            >
              <Bell className="w-4 h-4" />
              {unread.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[11px] leading-none font-bold flex items-center justify-center">
                  {unread.length}
                </span>
              )}
            </button>
            <button
              onClick={openSheet}
              data-tip="account-profile"
              className="flex items-center space-x-1.5 p-1.5 pl-2.5 bg-slate-100/90 active:scale-95 border border-slate-200/80 rounded-2xl text-slate-700 min-h-[44px]"
              aria-label="Открыть меню профиля"
            >
              <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">
                {(profile?.full_name || user.email || 'U')[0].toUpperCase()}
              </div>
              <Menu className="w-4 h-4 text-slate-500" />
            </button>
          </div>
        </div>

        {/* Навигационная панель табов (десктоп) в Bento-стиле */}
        <div className="hidden md:block xl:hidden bg-white/70 border-t border-slate-200/60 px-4 sm:px-6 lg:px-8">
          <div className="max-w-[1680px] mx-auto flex space-x-1 py-1.5 overflow-x-auto no-scrollbar">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === 'admin' ? isAdminSection : currentTab === item.id;
              return (
                <button
                  key={item.id}
                  data-tip={tipKeyOfTab(item.id)}
                  onClick={() => {
                    if (item.id === 'game') { window.open('/game', '_blank'); return; }
                    goTab(item.id === 'admin' ? (isAdminSection ? currentTab : 'users') : (item.id as TabType));
                  }}
                  className={`py-2 px-3.5 rounded-xl text-sm font-semibold flex items-center space-x-2 whitespace-nowrap transition-all duration-150 active:scale-98 ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/80 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 border border-transparent'
                  } min-h-[40px]`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-indigo-600' : 'text-slate-500'}`} />
                  <span>{item.label}</span>
                  <NavBadge n={(item as { badge?: number }).badge} />
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Мобильное всплывающее меню (Bottom Sheet Drawer) */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          {/* Затемнение фона с закрытием при тапе */}
          <div 
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={closeSheet}
          />

          {/* Панель-шторка снизу */}
          <div ref={sheetPanel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Меню" className="relative bg-white rounded-t-3xl border-t border-slate-200/80 shadow-2xl p-5 max-h-[85vh] overflow-y-auto pb-[calc(2rem+env(safe-area-inset-bottom))] z-10">
            {/* Индикатор смахивания */}
            <div className="w-12 h-1 bg-slate-200 rounded-full mx-auto mb-4" />

            {/* Блок с именем открывает страницу «Профиль»: ФИО, пароль и тема живут там */}
            <div className="p-2 bg-slate-50/90 rounded-2xl border border-slate-200/70 mb-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => goTab('profile')}
                aria-current={currentTab === 'profile' ? 'page' : undefined}
                className="flex-1 min-w-0 min-h-[56px] flex items-center gap-3 p-2 rounded-xl text-left active:bg-slate-200/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-bold text-base shadow-sm shadow-indigo-500/20 shrink-0">
                  {(profile?.full_name || user.email || 'U')[0].toUpperCase()}
                </span>
                <span className="block min-w-0 flex-1">
                  <span className="block font-bold text-sm text-slate-900 leading-tight break-words">
                    {profile?.full_name || user.email}
                  </span>
                  <span className="block text-xs text-indigo-600 font-semibold mt-0.5">Профиль: ФИО, пароль, тема</span>
                </span>
              </button>
              <button
                onClick={closeSheet}
                aria-label="Закрыть меню"
                className="w-10 h-10 rounded-xl bg-slate-200/70 text-slate-500 flex items-center justify-center active:scale-90 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Все разделы меню */}
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider px-2 py-1">
                Разделы
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === 'admin' ? isAdminSection : currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    data-tip={tipKeyOfTab(item.id)}
                    onClick={() => {
                      if (item.id === 'game') { window.open('/game', '_blank'); closeSheet(); return; }
                      goTab(item.id === 'admin' ? (isAdminSection ? currentTab : 'users') : (item.id as TabType));
                    }}
                    className={`w-full text-left py-3 px-3.5 rounded-2xl text-sm font-semibold flex items-center justify-between transition active:scale-98 ${
                      isActive 
                        ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/25' 
                        : 'text-slate-700 hover:bg-slate-100 active:bg-slate-100'
                    } min-h-[40px]`}
                  >
                    <div className="flex items-center space-x-3">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                      <span>{item.label}</span>
                      <NavBadge n={(item as { badge?: number }).badge} />
                    </div>
                    <ChevronRight className={`w-4 h-4 ${isActive ? 'text-indigo-200' : 'text-slate-500'}`} />
                  </button>
                );
              })}
            </div>

            {/* Быстрые действия */}
            <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
              <button
                onClick={openReleases}
                className="w-full py-2.5 px-3.5 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100/70 flex items-center justify-between min-h-[40px]"
              >
                <div className="flex items-center space-x-2">
                  <Bell className="w-4 h-4 text-indigo-600" />
                  <span>Что нового</span>
                </div>
                {unread.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-xs font-bold">
                    +{unread.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => {
                  closeSheet();
                  signOut();
                }}
                className="w-full py-2.5 px-3.5 rounded-xl text-sm font-semibold text-red-600 bg-red-50 hover:bg-red-100/80 flex items-center justify-center space-x-2 transition active:scale-98 min-h-[40px]"
              >
                <LogOut className="w-4 h-4" />
                <span>Выйти из аккаунта</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Основной контент */}
      <div className="flex-1 w-full max-w-[1680px] mx-auto flex">
      <SideNav
        groups={sideGroups}
        activeId={currentTab}
        collapsed={navCollapsed}
        onToggle={toggleNav}
        onSelect={(item) => {
          if (item.id === 'game') { window.open('/game', '_blank'); return; }
          goTab(item.id as TabType);
        }}
      />
      <main className="flex-1 min-w-0 px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-8">
        <Suspense fallback={<div className="flex justify-center py-16"><Loader2 className="w-7 h-7 text-indigo-600 animate-spin" /></div>}>
        {/* Экран формы создания / редактирования вопроса */}
        {isQuestionFormOpen && isStaff ? (
          <QuestionForm
            initialData={editingQuestion}
            onSuccess={() => closeForm(true)}
            onCancel={() => closeForm()}
            onDirtyChange={(d) => { formDirtyRef.current = d; }}
          />
        ) : (
          <>
            {isAdminSection && (
              <div className="flex space-x-1 mb-5 border-b border-slate-200 xl:hidden overflow-x-auto no-scrollbar max-w-full">
                {([['users', 'Пользователи', Users], ['stats', 'Статистика', BarChart3], ...(isOwner ? [['usage', 'Подборы', Layers] as const] : []), ['trash', 'Корзина', Trash2]] as const).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    onClick={() => goTab(id)}
                    data-admin-tab-active={currentTab === id}
                    className={`flex-1 shrink-0 sm:flex-none justify-center min-h-[44px] px-3 sm:px-4 text-sm font-semibold border-b-2 -mb-px flex items-center space-x-2 whitespace-nowrap transition-all ${
                      currentTab === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 hidden sm:block" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
            {currentTab === 'questions' && (
              <QuestionList
                onAddQuestion={handleAddQuestion}
                onEditQuestion={handleEditQuestion}
              />
            )}
            {currentTab === 'taxonomy' && <TaxonomyManager />}
            {currentTab === 'generator' && !isGameOnly && <FirstSteps onGoExams={() => goTab('exams')} />}
            {currentTab === 'generator' && <TicketGenerator />}
            {currentTab === 'saved_tickets' && <SavedTicketsView />}
            {currentTab === 'bulk_import' && (
              <BulkImport onSuccess={() => goTab('questions')} />
            )}
            {currentTab === 'users' && <UserManagementView />}
            {currentTab === 'stats' && <StatsView />}
            {currentTab === 'usage' && isOwner && <QuestionUsageView />}
            {currentTab === 'quality' && isStaff && <QualityView />}
            {currentTab === 'reports' && isStaff && <QuestionReportsView onEditQuestion={handleEditQuestion} />}
            {currentTab === 'trash' && <TrashView />}
            {currentTab === 'cluster' && isOwner && <ClusterExam />}
            {currentTab === 'exams' && <ExamsView />}
            {currentTab === 'releases' && <ReleasesView />}
            {currentTab === 'games' && <GamesView isOwner={isOwner} canHost={isGameOnly || isAdmin} />}
            {currentTab === 'profile' && <ProfileView onChangePassword={openPassword} />}
          </>
        )}
        </Suspense>
      </main>
      </div>

      <OwnPasswordDialog open={passwordOpen} email={user.email ?? ''} onClose={closePassword} onBusy={(busy) => { passwordBusyRef.current = busy; }} />
      {showNews && <WhatsNewModal releases={unread} onClose={closeNews} onOpenHistory={() => { closeNews(); openReleases(); }} />}
      <TipPopup
        currentTab={currentTab}
        canOpenTab={canOpenTab}
        goTab={(tab) => { if (canOpenTab(tab)) goTab(tab as TabType); }}
        newsOpen={showNews}
        newsShownThisSession={newsShownThisSession}
        blocked={isQuestionFormOpen || mobileMenuOpen}
        gameOnly={isGameOnly}
      />

      {/* Футер (десктоп) */}
      <footer className="hidden md:block bg-white/70 border-t border-slate-200/80 py-4 text-center text-xs text-slate-500">
        Экзаменатор — банк вопросов и генератор билетов
      </footer>

      {/* Мобильная нижняя навигация (Floating Bottom Bar под большой палец) */}
      {!isQuestionFormOpen && (
      <nav className={`${isGameOnly ? 'hidden' : 'md:hidden'} fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.06)]`}>
        <div className="grid grid-cols-4 h-16 items-center px-2">
          {/* Генератор */}
          <button
            onClick={() => goTab('generator')}
            data-tip={tipKeyOfTab('generator')}
            className={`flex flex-col items-center justify-center py-1 transition-transform active:scale-90 ${
              currentTab === 'generator' && !isQuestionFormOpen
                ? 'text-indigo-600 font-bold'
                : 'text-slate-500 hover:text-slate-900'
            } min-h-[40px]`}
          >
            <div className={`p-1.5 rounded-xl transition-colors ${
              currentTab === 'generator' && !isQuestionFormOpen ? 'bg-indigo-50 text-indigo-600 shadow-xs' : ''
            }`}>
              <Sparkles className="w-5 h-5" />
            </div>
            <span className="text-xs mt-0.5 tracking-tight">Билеты</span>
          </button>

          {/* Банк вопросов */}
          <button
            onClick={() => goTab('questions')}
            data-tip={tipKeyOfTab('questions')}
            className={`flex flex-col items-center justify-center py-1 transition-transform active:scale-90 ${
              currentTab === 'questions' && !isQuestionFormOpen
                ? 'text-indigo-600 font-bold'
                : 'text-slate-500 hover:text-slate-900'
            } min-h-[40px]`}
          >
            <div className={`p-1.5 rounded-xl transition-colors ${
              currentTab === 'questions' && !isQuestionFormOpen ? 'bg-indigo-50 text-indigo-600 shadow-xs' : ''
            }`}>
              <FileQuestion className="w-5 h-5" />
            </div>
            <span className="text-xs mt-0.5 tracking-tight">Вопросы</span>
          </button>

          {/* Сохраненные билеты */}
          <button
            onClick={() => goTab('saved_tickets')}
            data-tip={tipKeyOfTab('saved_tickets')}
            className={`flex flex-col items-center justify-center py-1 transition-transform active:scale-90 ${
              currentTab === 'saved_tickets' && !isQuestionFormOpen
                ? 'text-indigo-600 font-bold'
                : 'text-slate-500 hover:text-slate-900'
            } min-h-[40px]`}
          >
            <div className={`p-1.5 rounded-xl transition-colors ${
              currentTab === 'saved_tickets' && !isQuestionFormOpen ? 'bg-indigo-50 text-indigo-600 shadow-xs' : ''
            }`}>
              <FileCheck2 className="w-5 h-5" />
            </div>
            <span className="text-xs mt-0.5 tracking-tight">Архив</span>
          </button>

          {/* Меню "Ещё" */}
          <button
            onClick={openSheet}
            data-tip="nav-more"
            className={`flex flex-col items-center justify-center py-1 transition-transform active:scale-90 ${
              mobileMenuOpen || (!['generator', 'questions', 'saved_tickets'].includes(currentTab) && !isQuestionFormOpen)
                ? 'text-indigo-600 font-bold'
                : 'text-slate-500 hover:text-slate-900'
            } min-h-[40px]`}
          >
            <div className={`p-1.5 rounded-xl transition-colors ${
              !['generator', 'questions', 'saved_tickets'].includes(currentTab) && !isQuestionFormOpen ? 'bg-indigo-50 text-indigo-600 shadow-xs' : ''
            }`}>
              <MoreHorizontal className="w-5 h-5" />
            </div>
            <span className="text-xs mt-0.5 tracking-tight">Ещё</span>
          </button>
        </div>
      </nav>
      )}
    </div>
  );
};

export default App;
