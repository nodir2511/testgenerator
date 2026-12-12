import { describe, expect, it } from 'vitest';
import { NCT_TYPES, isNctType, nctTypeName } from '../src/lib/nctTypes';
import { familyOf, isCalcTest } from '../supabase/functions/_shared/nctRules';

describe('метки типов НЦТ', () => {
  it('коды уникальны и непусты', () => {
    expect(NCT_TYPES.length).toBeGreaterThan(100);
    expect(new Set(NCT_TYPES.map((t) => t.code)).size).toBe(NCT_TYPES.length);
    for (const t of NCT_TYPES) expect(t.name.length).toBeGreaterThan(2);
  });
  it('название по коду', () => {
    expect(nctTypeName('BOND')).toBe('Вид химической связи');
    expect(nctTypeName('UNKNOWN')).toBe('UNKNOWN');
    expect(nctTypeName(null)).toBe('');
    expect(isNctType('MOL')).toBe(true);
    expect(isNctType('nope')).toBe(false);
  });
});

describe('типы заданий 1–2 уровней по химии', () => {
  it('есть в справочнике', () => {
    for (const code of ['PHENOM', 'SUBST', 'SYMBOL', 'ATOMCOUNT', 'SUBCLASS', 'NOMEN', 'EQCOEF', 'LAW', 'OXHYDR', 'MR', 'MIXFRAC',
      'PTABLE', 'ELEVELS', 'GRAPHF', 'DISS_DEG', 'ELEM_PROP', 'ORG_BASICS', 'ORG_MR', 'ORG_COMPOSITION', 'ORG_BIO']) {
      expect(isNctType(code), code).toBe(true);
    }
  });
  it('расчётные и однотипные объединены правилами билета', () => {
    for (const code of ['MR', 'ORG_MR', 'MIXFRAC', 'DISS_DEG']) expect(isCalcTest(code), code).toBe(true);
    expect(familyOf('EQCOEF')).toBe(familyOf('REDOX_SUM'));
    expect(familyOf('MR')).toBe(familyOf('ORG_MR'));
  });
});
