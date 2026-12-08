import { describe, expect, it } from 'vitest';
import { shownTab, tabAllowed, type TabAccess } from '../src/lib/appTabs';

const teacher: TabAccess = { isGameOnly: false, isAdmin: false, isStaff: false, isOwner: false };
const subjectAdmin: TabAccess = { ...teacher, isStaff: true };
const admin: TabAccess = { ...teacher, isStaff: true, isAdmin: true };
const owner: TabAccess = { ...admin, isOwner: true };
const gameTeacher: TabAccess = { ...teacher, isGameOnly: true };
const everyone = [teacher, subjectAdmin, admin, owner, gameTeacher];

describe('tabAllowed: кому какой раздел открыт', () => {
  it('профиль открыт любой роли', () => {
    for (const who of everyone) expect(tabAllowed('profile', who)).toBe(true);
  });

  it('общие разделы открыты преподавателю', () => {
    for (const tab of ['generator', 'questions', 'saved_tickets', 'exams', 'releases', 'games']) {
      expect(tabAllowed(tab, teacher)).toBe(true);
    }
  });

  it('разделы администратора закрыты преподавателю и админу по предметам', () => {
    for (const tab of ['users', 'stats', 'trash']) {
      expect(tabAllowed(tab, teacher)).toBe(false);
      expect(tabAllowed(tab, subjectAdmin)).toBe(false);
      expect(tabAllowed(tab, admin)).toBe(true);
    }
  });

  it('работа с банком открыта админу по предметам и закрыта преподавателю', () => {
    for (const tab of ['taxonomy', 'bulk_import', 'quality', 'reports']) {
      expect(tabAllowed(tab, teacher)).toBe(false);
      expect(tabAllowed(tab, subjectAdmin)).toBe(true);
    }
  });

  it('разделы главного админа закрыты обычному админу', () => {
    for (const tab of ['cluster', 'usage']) {
      expect(tabAllowed(tab, admin)).toBe(false);
      expect(tabAllowed(tab, owner)).toBe(true);
    }
  });

  it('учителю игры открыты только игры и профиль', () => {
    expect(tabAllowed('games', gameTeacher)).toBe(true);
    for (const tab of ['generator', 'questions', 'saved_tickets', 'exams', 'releases', 'users', 'cluster']) {
      expect(tabAllowed(tab, gameTeacher)).toBe(false);
    }
  });
});

describe('shownTab: какой раздел показать', () => {
  it('доступный раздел показывается как есть', () => {
    expect(shownTab('saved_tickets', teacher)).toBe('saved_tickets');
    expect(shownTab('users', admin)).toBe('users');
    expect(shownTab('profile', teacher)).toBe('profile');
  });

  it('вместо недоступного раздела открывается генератор', () => {
    expect(shownTab('users', teacher)).toBe('generator');
    expect(shownTab('cluster', admin)).toBe('generator');
  });

  it('учитель игры вместо любого раздела видит игры, а профиль ему открыт', () => {
    expect(shownTab('generator', gameTeacher)).toBe('games');
    expect(shownTab('users', gameTeacher)).toBe('games');
    expect(shownTab('games', gameTeacher)).toBe('games');
    expect(shownTab('profile', gameTeacher)).toBe('profile');
  });
});
