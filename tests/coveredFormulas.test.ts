import { describe, expect, it } from 'vitest';
import { dropCoveredFormulas } from '../supabase/functions/_shared/ticketing';

const CALC = 'd06134b7-4b16-472b-8768-9fd9476b0d55'; // «Расчёт по формулам»
const HOOKE = 'a113492f-77cb-4573-a316-c8bd94a87143';
const ROTATION = '00000000-0000-0000-0002-000000000006';

const q = (id: string, topic_id: string, nct_type: string | null = null) => ({ id, topic_id, nct_type });
const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

const pool = [
  q('calc-hooke', CALC, 'PHYS_HOOKE'),
  q('calc-rot', CALC, 'PHYS_ROT'),
  q('calc-units', CALC),
  q('hooke-own', HOOKE, 'PHYS_HOOKE'),
];

describe('dropCoveredFormulas', () => {
  it('отмечена тема формулы — из «Расчёта по формулам» уходит только эта формула', () => {
    expect(ids(dropCoveredFormulas(pool))).toEqual(['calc-rot', 'calc-units', 'hooke-own']);
  });

  it('тема формулы не отмечена — всё остаётся', () => {
    const only = pool.filter((x) => x.topic_id === CALC);
    expect(dropCoveredFormulas(only)).toEqual(only);
  });

  it('замена в готовом билете: темы набора передаются отдельно от пула', () => {
    const only = pool.filter((x) => x.topic_id === CALC);
    expect(ids(dropCoveredFormulas(only, [CALC, ROTATION]))).toEqual(['calc-hooke', 'calc-units']);
  });
});
