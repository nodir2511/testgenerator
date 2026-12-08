// Разделы сайта: кому какой открыт (docs/ARCHITECTURE.md, раздел 6.2).
// Интерфейс только прячет разделы — настоящая защита в правилах доступа базы.

export interface TabAccess {
  /** Роль «Учитель игры»: из разделов сайта ей нужны только «Игры» */
  isGameOnly: boolean;
  isAdmin: boolean;
  /** Администратор любого уровня (полный или по предметам) */
  isStaff: boolean;
  isOwner: boolean;
}

const ADMIN_TABS = ['users', 'stats', 'trash'];
const STAFF_TABS = ['taxonomy', 'bulk_import', 'quality', 'reports'];
const OWNER_TABS = ['cluster', 'usage'];
/** «Учителю игры» открыты игры и свой профиль */
const GAME_TABS = ['games', 'profile'];

/** Открыт ли раздел этой роли */
export function tabAllowed(tab: string, a: TabAccess): boolean {
  if (a.isGameOnly) return GAME_TABS.includes(tab);
  if (ADMIN_TABS.includes(tab)) return a.isAdmin;
  if (STAFF_TABS.includes(tab)) return a.isStaff;
  if (OWNER_TABS.includes(tab)) return a.isOwner;
  return true;
}

/** Раздел, который показывается на самом деле: вместо недоступного — игры («Учитель игры») или генератор */
export function shownTab<T extends string>(tab: T, a: TabAccess): T | 'games' | 'generator' {
  if (tabAllowed(tab, a)) return tab;
  return a.isGameOnly ? 'games' : 'generator';
}
