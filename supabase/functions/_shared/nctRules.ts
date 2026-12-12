// Строгие правила билета НЦТ по химии: какие метки типов решаются одним приёмом и какие задачи расчётные.
// Без импортов: модуль берут подбор (nct.ts) и замена вопросов на сайте.

/**
 * Метки с одним приёмом решения: в билете не больше одного задания из группы (тест, соответствие и открытый вместе).
 * Метка вне списка — сама себе группа; соответствие M_X / OM_X приравнено к теме X там, где приём тот же.
 */
const FAMILIES: Record<string, string[]> = {
  'моль': ['MOL', 'GASMASS'],
  'плотность газа': ['DENS', 'DENS_CALC', 'GASMIX_DENS'],
  'расчёт по уравнению': ['CALC1', 'STOICH1', 'STOICH2', 'ORG_STOICH1', 'ORG_CALC', 'EL_PROD'],
  'вывод формулы': ['ORG_FORMULA', 'FORMULA_CALC'],
  'определить металл расчётом': ['EQUIV_AR', 'EL_IDENT_CALC'],
  'выход': ['YIELD', 'ORG_YIELD'],
  'избыток': ['EXCESS', 'EXCESS_SALT', 'EXCESS_PIC'],
  'смеси': ['MIX_ACID', 'MIX_SALT', 'MIX_METAL', 'ORG_MIX'],
  'массовая доля раствора': ['SOL_ADD', 'SOL_EVAP', 'SOL_DILUTE'],
  'скорость': ['RATE', 'RATE_CALC'],
  'сумма коэффициентов': ['REDOX_SUM', 'NEUTR_SUM', 'IONEQ_SUM', 'REDOX_COEF', 'M_COEF', 'EQCOEF'],
  'молекулярная масса': ['MR', 'ORG_MR', 'MOLAR_PPT'],
  'частицы в атоме': ['EPN', 'ATOM_EP', 'ATOM_POS'],
  'неспаренные электроны': ['UNPAIRED', 'ATOM_UNPAIRED'],
  'внешний уровень': ['OUTER_E', 'ORBITALS'],
  'электронная конфигурация': ['CONFIG', 'ATOM_CONF_Z', 'ION_CONFIG'],
  'число связей': ['SIGMAPI', 'OM_COUNT'],
  'продукт реакции': ['PRODUCT', 'M_PRODUCT', 'DECOMP'],
  'продукт органической реакции': ['ORG_PRODUCT', 'OM_PRODUCT'],
  'степень окисления и валентность': ['SO', 'VAL', 'VAL_SO'],
  'класс органического вещества': ['ORG_CLASS', 'OM_CLASS'],
};

const FAMILY_OF = new Map(Object.entries(FAMILIES).flatMap(([name, codes]) => codes.map((c) => [c, name] as const)));

/** Группа приёма решения по метке; у задания без метки — null */
export function familyOf(code: string | null | undefined): string | null {
  return code ? FAMILY_OF.get(code) ?? code : null;
}

/** Расчётные задачи в одно действие */
const CALC_ONE_STEP = new Set([
  'CALC1', 'ORG_CALC', 'STOICH1', 'MOL', 'DENS', 'GASMASS', 'MASSFRAC_EL', 'MASSRATIO', 'NPART', 'SOL_ADD', 'SOL_DILUTE',
  'SOL_EVAP', 'CRYST', 'RATE', 'RATE_CALC', 'VANTHOFF', 'MOLAR_PPT', 'DENS_CALC', 'MR', 'ORG_MR', 'MIXFRAC', 'DISS_DEG',
]);
/** Расчётные задачи в несколько действий: в тесты не ставятся, только в открытые */
const CALC_MULTI_STEP = new Set([
  'STOICH2', 'EL_MULTISTEP', 'EL_IDENT_CALC', 'EQUIV_AR', 'EXCESS', 'EXCESS_SALT', 'EXCESS_PIC', 'MIX_ACID', 'MIX_SALT',
  'MIX_METAL', 'ORG_MIX', 'YIELD', 'ORG_YIELD', 'ORG_FORMULA', 'FORMULA_CALC', 'EQ_CALC', 'STOICH_REDOX', 'DISPLACE', 'THERMO',
]);

export const MAX_CALC_TESTS = 2;
export const isMultiStep = (code: string | null | undefined): boolean => !!code && CALC_MULTI_STEP.has(code);
export const isCalcTest = (code: string | null | undefined): boolean => !!code && (CALC_ONE_STEP.has(code) || CALC_MULTI_STEP.has(code));

/** Можно ли задание этой сложности и типа ставить в билет на этот вид (без учёта остального билета) */
export function allowedInKind(q: { type: string; nct_type?: string | null; nct_difficulty?: number | null }): boolean {
  if (q.type !== 'test') return q.nct_difficulty !== 1; // лёгкие — только в тесты с выбором ответа
  if (isMultiStep(q.nct_type)) return false;
  return !(isCalcTest(q.nct_type) && q.nct_difficulty === 3); // сложная расчётная задача — не в одно действие
}
