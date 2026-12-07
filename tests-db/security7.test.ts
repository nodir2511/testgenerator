// Ограничение частоты запросов, журнал событий безопасности и задания pg_cron (security_round7.sql).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, type TestDb } from './db';
import { as, rejected, seed, type Q, type Seed } from './helpers';

let db: TestDb;
let s: Seed;
beforeAll(async () => {
  db = await startTestDb();
  if (db.schemaErrors.length === 0) s = await seed(db.admin);
});
afterAll(async () => { await db?.stop(); });

/** Запросы от имени Edge Function (сервисный ключ) */
const asService = async (q: Q) => {
  await q('reset role');
  await q("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
  await q('set local role service_role');
};

describe('security_round7.sql', () => {
  it('схема применилась', () => {
    expect(db.schemaErrors).toEqual([]);
  });

  it('rate_limit_hit: пропускает до предела, дальше отказывает; ключи независимы', async () => {
    const res = await as(db.admin, null, async (q) => {
      await asService(q);
      const hits: boolean[] = [];
      for (let i = 0; i < 5; i++) hits.push((await q("select public.rate_limit_hit('tg-app:42', 3600, 3) as ok"))[0].ok);
      const other = (await q("select public.rate_limit_hit('tg-app:43', 3600, 3) as ok"))[0].ok;
      const row = (await q("select hits from public.rate_limits where key = 'tg-app:42'"))[0];
      return { hits, other, row };
    });
    expect(res.hits).toEqual([true, true, true, false, false]);
    expect(res.other).toBe(true);
    expect(res.row.hits).toBe(5);
  });

  it('rate_limit_hit: старые окна ключа удаляются, неверные параметры отклоняются', async () => {
    const res = await as(db.admin, null, async (q) => {
      await q('reset role');
      await q("insert into public.rate_limits (key, window_start, hits) values ('k1', now() - interval '1 hour', 99), ('stale', now() - interval '3 days', 1)");
      await asService(q);
      await q("select public.rate_limit_hit('k1', 60, 10)");
      await q('select public.security_cleanup()');
      const rows = await q("select key, hits from public.rate_limits where key in ('k1', 'stale')");
      const bad = await rejected(q, "select public.rate_limit_hit('', 60, 10)");
      const badWindow = await rejected(q, "select public.rate_limit_hit('x', 0, 10)");
      return { rows, bad, badWindow };
    });
    expect(res.rows).toEqual([{ key: 'k1', hits: 1 }]);
    expect(res.bad).toMatch(/неверные параметры/);
    expect(res.badWindow).toMatch(/неверные параметры/);
  });

  it('rate_limit_hit и log_security_event вызывает только сервисный ключ', async () => {
    for (const userId of [null, s.users.owner]) {
      const errs = await as(db.admin, userId, async (q) => [
        await rejected(q, "select public.rate_limit_hit('x', 60, 1)"),
        await rejected(q, "select public.log_security_event('bad_jwt')"),
        await rejected(q, 'select public.security_cleanup()'),
        await rejected(q, 'select * from public.security_events_summary(24)'),
        await rejected(q, 'select * from public.rate_limits'),
      ]);
      for (const e of errs) expect(e).toMatch(/permission denied/);
    }
  });

  it('security_events: читает только главный админ, из приложения не пишется', async () => {
    await as(db.admin, null, async (q) => {
      await asService(q);
      await q("select public.log_security_event('bad_init_data', null, 42, '1.2.3.4', '{\"fn\":\"tg-app\"}')");
      await q('reset role');
      const read = async (userId: string) => {
        await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: 'authenticated' })]);
        await q('set local role authenticated');
        const n = (await q('select count(*)::int as n from public.security_events'))[0].n;
        const ins = await rejected(q, "insert into public.security_events (kind) values ('fake')");
        const del = await rejected(q, 'delete from public.security_events');
        await q('reset role');
        return { n, ins, del };
      };
      const owner = await read(s.users.owner);
      const admin = await read(s.users.admin);
      const teacher = await read(s.users.teacher);
      expect(owner.n).toBe(1);
      expect(admin.n).toBe(0);
      expect(teacher.n).toBe(0);
      for (const r of [owner, admin, teacher]) {
        expect(r.ins).toMatch(/permission denied/);
        expect(r.del).toMatch(/permission denied/);
      }
      await q('set local role anon');
      expect(await rejected(q, 'select * from public.security_events')).toMatch(/permission denied/);
    });
  });

  it('log_security_event: потолок 1000 событий одного вида в час, details обрезаются', async () => {
    const res = await as(db.admin, null, async (q) => {
      await asService(q);
      const rows = await q(`select public.log_security_event('rate_limited', null, null, null, '{}') as ok from generate_series(1, 1003)`);
      const okCount = rows.filter((r) => r.ok).length;
      await q("select public.log_security_event('bad_jwt', null, null, repeat('9', 100), jsonb_build_object('fn', repeat('x', 5000)))");
      const big = (await q("select ip, details from public.security_events where kind = 'bad_jwt'"))[0];
      return { okCount, big };
    });
    expect(res.okCount).toBe(1000);
    expect(res.big.ip).toHaveLength(64);
    expect(JSON.stringify(res.big.details).length).toBeLessThan(2200);
  });

  it('уборка: события старше 180 дней удаляются; сводка за сутки — по видам', async () => {
    const res = await as(db.admin, null, async (q) => {
      await q('reset role');
      await q(`insert into public.security_events (created_at, kind, ip) values
        (now() - interval '200 days', 'bad_jwt', '1.1.1.1'),
        (now() - interval '2 days', 'bad_jwt', '1.1.1.1'),
        (now() - interval '1 hour', 'bad_jwt', '1.1.1.1'),
        (now() - interval '2 hours', 'bad_jwt', '2.2.2.2'),
        (now() - interval '3 hours', 'not_admin', '3.3.3.3')`);
      await asService(q);
      await q('select public.security_cleanup()');
      const left = (await q('select count(*)::int as n from public.security_events'))[0].n;
      const summary = await q('select kind, events::int, ips::int from public.security_events_summary(24)');
      return { left, summary };
    });
    expect(res.left).toBe(4);
    expect(res.summary).toEqual([{ kind: 'bad_jwt', events: 2, ips: 2 }, { kind: 'not_admin', events: 1, ips: 1 }]);
  });

  it('задания pg_cron шлют x-cron-secret из Vault, самого секрета в тексте нет', async () => {
    const jobs = (await db.admin.query("select jobname, command from cron.job where jobname in ('release-notify', 'error-digest') order by jobname")).rows;
    expect(jobs.map((j: any) => j.jobname)).toEqual(['error-digest', 'release-notify']);
    for (const j of jobs) {
      expect(j.command).toContain('x-cron-secret');
      expect(j.command).toContain('vault.decrypted_secrets');
    }
    expect(jobs.find((j: any) => j.jobname === 'release-notify').command).toContain("'release_notify_secret'");
    expect(jobs.find((j: any) => j.jobname === 'error-digest').command).toContain("'error_digest_secret'");
  });
});
