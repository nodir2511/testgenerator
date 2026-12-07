// Пределы баллов «Приёма пациента» в базе (clinic_case_limits.sql) должны совпадать со случаями игры.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');

describe('пределы баллов случаев «Приёма пациента»', () => {
  it('clinic_case_limits.sql создан из текущих случаев игры (иначе npm run clinic:limits)', () => {
    const r = spawnSync(process.execPath, ['scripts/gen-clinic-limits.mjs', '--check'], { cwd: root, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});
