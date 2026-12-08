// Права доступа (RLS) и функции базы на встроенном Postgres. Источник ожиданий — docs/ARCHITECTURE.md, разделы 3 и 4.4.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb, type TestDb } from './db';
import { as, rejected, seed, snapshot, switchUser, type Q, type Seed } from './helpers';

let db: TestDb;
let s: Seed;
beforeAll(async () => {
  db = await startTestDb();
  if (db.schemaErrors.length === 0) s = await seed(db.admin);
});
afterAll(async () => { await db?.stop(); });

const ids = (rows: any[]) => rows.map((r) => r.id).sort();
const visibleQuestions = (userId: string | null) => as(db.admin, userId, async (q) => ids(await q('select id from public.questions')));
const saveBatch = (q: Q, subjectId: string, questionId: string, params: Record<string, unknown> = {}) =>
  q('select public.save_ticket_batch($1::jsonb, $2::jsonb) as r', [
    JSON.stringify({ title: 'Набор', subject_id: subjectId, generation_params: params }),
    JSON.stringify([{ ticket_number: 1, questions: [{ question_id: questionId, order_index: 1, question_snapshot: snapshot(questionId) }] }]),
  ]).then((rows) => rows[0].r);
const emptyBatch = (title: string, subjectId: string, params: Record<string, unknown> = {}) =>
  [JSON.stringify({ title, subject_id: subjectId, generation_params: params }), '[]'];

describe('схема из supabase/sql', () => {
  it('применяется с нуля без ошибок', () => {
    expect(db.schemaErrors).toEqual([]);
  });
});

describe('вопросы: кто что видит', () => {
  it('без входа вопросы недоступны', async () => {
    const err = await as(db.admin, null, (q) => rejected(q, 'select id from public.questions'));
    expect(err).toMatch(/permission denied/);
  });
  it('преподаватель видит неудалённые вопросы всех предметов', async () => {
    expect(await visibleQuestions(s.users.teacher)).toEqual([s.questions.chem, s.questions.law].sort());
  });
  it('преподаватель по предметам — только неудалённые своего предмета', async () => {
    expect(await visibleQuestions(s.users.subjTeacher)).toEqual([s.questions.chem]);
  });
  it('админ по предметам — все вопросы своего предмета, включая удалённые', async () => {
    expect(await visibleQuestions(s.users.subjAdmin)).toEqual([s.questions.chem, s.questions.chemDeleted].sort());
  });
  it('админ видит всё, включая удалённые', async () => {
    expect(await visibleQuestions(s.users.admin)).toEqual(Object.values(s.questions).sort());
  });
  it('варианты ответа чужого предмета преподавателю по предметам не видны', async () => {
    const rows = await as(db.admin, s.users.subjTeacher, (q) => q('select distinct question_id as id from public.question_options'));
    const seen = ids(rows);
    expect(seen).toContain(s.questions.chem);
    expect(seen).not.toContain(s.questions.law);
    expect(seen).not.toContain(s.questions.lawDeleted);
  });
  it('варианты удалённых вопросов видны только тем, кто видит сами удалённые вопросы', async () => {
    const optionsOf = (userId: string) =>
      as(db.admin, userId, async (q) => ids(await q('select distinct question_id as id from public.question_options')));
    expect(await optionsOf(s.users.subjTeacher)).toEqual([s.questions.chem]);
    expect(await optionsOf(s.users.teacher)).toEqual([s.questions.chem, s.questions.law].sort());
    expect(await optionsOf(s.users.subjAdmin)).toEqual([s.questions.chem, s.questions.chemDeleted].sort());
    expect(await optionsOf(s.users.admin)).toEqual(Object.values(s.questions).sort());
  });
  it('пары соответствия удалённого вопроса преподавателю по предметам не видны', async () => {
    const seen = await as(db.admin, s.users.subjTeacher, async (q) => {
      await q('reset role');
      await q("insert into public.matching_items (question_id, side, text, order_index) values ($1, 'left', 'удалённый', 1), ($2, 'left', 'живой', 1)",
        [s.questions.chemDeleted, s.questions.chem]);
      await q('set local role authenticated');
      return ids(await q('select distinct question_id as id from public.matching_items'));
    });
    expect(seen).toEqual([s.questions.chem]);
  });
});

describe('вопросы: кто что меняет', () => {
  const update = (userId: string, qid: string) =>
    as(db.admin, userId, async (q) => (await q("update public.questions set content = 'правка' where id = $1 returning id", [qid])).length);
  it('преподаватель не может править вопрос', async () => {
    expect(await update(s.users.teacher, s.questions.chem)).toBe(0);
  });
  it('админ по предметам правит свой предмет и не правит чужой', async () => {
    expect(await update(s.users.subjAdmin, s.questions.chem)).toBe(1);
    expect(await update(s.users.subjAdmin, s.questions.law)).toBe(0);
  });
  it('преподаватель не может добавить вопрос', async () => {
    const err = await as(db.admin, s.users.teacher, (q) => rejected(q,
      "insert into public.questions (subject_id, chapter_id, topic_id, type, content, version) values ($1, $2, $3, 'test', 'x', 1)",
      [s.subjects.chem, s.chapters.chem, s.topics.chem]));
    expect(err).toMatch(/row-level security/);
  });
  it('физически удалить вопрос может только админ', async () => {
    const del = (userId: string) =>
      as(db.admin, userId, async (q) => (await q('delete from public.questions where id = $1 returning id', [s.questions.chemDeleted])).length);
    expect(await del(s.users.subjAdmin)).toBe(0);
    expect(await del(s.users.admin)).toBe(1);
  });
});

describe('роли и предметы', () => {
  it('пользователь не может поднять себе роль', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const err = await rejected(q, "update public.profiles set role = 'admin' where id = $1", [s.users.teacher]);
      return { err, role: (await q('select role from public.profiles where id = $1', [s.users.teacher]))[0].role };
    });
    expect(res.err).not.toBeNull();
    expect(res.role).toBe('user');
  });
  it('админ не может сделать себя главным админом', async () => {
    const after = await as(db.admin, s.users.admin, async (q) => {
      await rejected(q, 'update public.profiles set is_owner = true where id = $1', [s.users.admin]);
      return (await q('select is_owner from public.profiles where id = $1', [s.users.admin]))[0].is_owner;
    });
    expect(after).toBe(false);
  });
  it('своё ФИО пользователь меняет сам (страница «Профиль»), чужое — нет', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => ({
      own: (await q("update public.profiles set full_name = 'Новое Имя' where id = $1 returning full_name", [s.users.teacher])).map((r) => r.full_name),
      other: (await q("update public.profiles set full_name = 'Чужое Имя' where id = $1 returning id", [s.users.admin])).length,
    }));
    expect(res.own).toEqual(['Новое Имя']);
    expect(res.other).toBe(0);
  });
  it('пользователь видит только свой профиль, админ — все', async () => {
    expect(await as(db.admin, s.users.teacher, async (q) => (await q('select id from public.profiles')).length)).toBe(1);
    expect(await as(db.admin, s.users.admin, async (q) => (await q('select id from public.profiles')).length)).toBe(5);
  });
  it('предметы назначает только главный админ', async () => {
    const assign = (userId: string) => as(db.admin, userId, (q) => rejected(q,
      'insert into public.user_subjects (user_id, subject_id) values ($1, $2)', [s.users.subjTeacher, s.subjects.law]));
    expect(await assign(s.users.admin)).toMatch(/row-level security/);
    expect(await assign(s.users.owner)).toBeNull();
  });
  it('регистрация без приглашения отклоняется', async () => {
    await db.admin.query('begin');
    const err = await db.admin.query("insert into auth.users (email) values ('stranger@test.tj')").then(() => null, (e) => String(e.message));
    await db.admin.query('rollback');
    expect(err).toMatch(/Регистрация закрыта/);
  });
});

describe('наборы билетов', () => {
  it('набор виден автору и главному админу, но не другим', async () => {
    const seen = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const seenBy = async (userId: string) => {
        await switchUser(q, userId);
        return (await q('select id from public.ticket_batches where id = $1', [r.batch.id])).length;
      };
      return {
        author: await seenBy(s.users.teacher),
        owner: await seenBy(s.users.owner),
        admin: await seenBy(s.users.admin),
        other: await seenBy(s.users.subjTeacher),
      };
    });
    expect(seen).toEqual({ author: 1, owner: 1, admin: 0, other: 0 });
  });
  it('удалить набор может только главный админ', async () => {
    const tryDelete = (deleter: string) => as(db.admin, s.users.owner, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      await switchUser(q, deleter);
      return (await q('delete from public.ticket_batches where id = $1 returning id', [r.batch.id])).length;
    });
    expect(await tryDelete(s.users.admin)).toBe(0);
    expect(await tryDelete(s.users.owner)).toBe(1);
  });
  it('кластерный набор обычный преподаватель создать не может', async () => {
    const err = await as(db.admin, s.users.teacher, (q) => rejected(q, 'select public.save_ticket_batch($1::jsonb, $2::jsonb)',
      emptyBatch('Кластер', s.subjects.chem, { source: 'cluster' })));
    expect(err).toMatch(/row-level security/);
  });
  it('update_batch_questions: чужой набор менять нельзя, кластерный — никому', async () => {
    const res = await as(db.admin, s.users.owner, async (q) => {
      const own = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const cluster = await saveBatch(q, s.subjects.chem, s.questions.chem, { source: 'cluster' });
      const clusterErr = await rejected(q, "select public.update_batch_questions($1, '[]'::jsonb)", [cluster.batch.id]);
      await switchUser(q, s.users.admin);
      const foreignErr = await rejected(q, "select public.update_batch_questions($1, '[]'::jsonb)", [own.batch.id]);
      return { clusterErr, foreignErr };
    });
    expect(res.clusterErr).toMatch(/кластера менять нельзя/);
    expect(res.foreignErr).toMatch(/только его автор/);
  });
  it('update_batch_questions: автор правит текст вопроса в своём наборе, вопрос в банке не меняется', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const tq = (await q('select tq.id from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = $1', [r.batch.id]))[0];
      const edited = { ...snapshot(s.questions.chem), content: 'Правка в наборе', edited: true };
      await q('select public.update_batch_questions($1, $2::jsonb)', [
        r.batch.id, JSON.stringify([{ ticket_question_id: tq.id, question_id: s.questions.chem, question_snapshot: edited }]),
      ]);
      return {
        snap: (await q('select question_id, question_snapshot from public.ticket_questions where id = $1', [tq.id]))[0],
        bank: (await q('select content from public.questions where id = $1', [s.questions.chem]))[0].content,
        used: (await q('select times_used from public.question_usage where question_id = $1', [s.questions.chem]))[0].times_used,
      };
    });
    expect(res.snap.question_id).toBe(s.questions.chem);
    expect(res.snap.question_snapshot).toMatchObject({ content: 'Правка в наборе', edited: true });
    expect(res.bank).toBe('Формула воды');
    expect(res.used).toBe(1);
  });
  it('счётчик использования вопроса растёт при сохранении набора', async () => {
    const used = await as(db.admin, s.users.owner, async (q) => {
      await saveBatch(q, s.subjects.chem, s.questions.chem);
      return (await q('select times_used from public.question_usage where question_id = $1', [s.questions.chem]))[0]?.times_used;
    });
    expect(used).toBe(1);
  });
});

describe('билеты классу', () => {
  const newAttempt = async (q: Q, code: string, ticketId: string, tgUser = 1001) =>
    q(`insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id, deadline_at)
       values ($1, $2, 'Ученик', $3, now() + interval '30 minutes')`, [code, tgUser, ticketId]);
  it('автор создаёт запуск своего набора и видит его; другой преподаватель — нет, главный админ — да', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const seen = async (userId: string) => {
        await switchUser(q, userId);
        return (await q('select code from public.exam_links where code = $1', [link.code])).length;
      };
      return {
        link,
        author: await seen(s.users.teacher),
        owner: await seen(s.users.owner),
        other: await seen(s.users.subjTeacher),
        admin: await seen(s.users.admin),
      };
    });
    expect(res.link.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(res.link.created_by).toBe(s.users.teacher);
    expect(res.link.duration_min).toBe(30);
    expect(new Date(res.link.closes_at).getTime() - Date.now()).toBeGreaterThan(23 * 3600 * 1000);
    expect(res.link.closed_at).toBeNull();
    expect({ author: res.author, owner: res.owner, other: res.other, admin: res.admin }).toEqual({ author: 1, owner: 1, other: 0, admin: 0 });
  });

  it('попытки видны автору запуска и главному админу, но не другому преподавателю', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      await q('reset role');
      await newAttempt(q, link.code, ticket);
      const seen = async (userId: string) => {
        await switchUser(q, userId);
        return (await q('select id from public.exam_attempts')).length;
      };
      return { author: await seen(s.users.teacher), owner: await seen(s.users.owner), other: await seen(s.users.subjTeacher) };
    });
    expect(res).toEqual({ author: 1, owner: 1, other: 0 });
  });

  it('exam_attempts.lang: по умолчанию ru, tg принимается, мусор отклоняется', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      await q('reset role');
      const ins = (tg: number, lang?: string) => q(
        `insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id, deadline_at${lang ? ', lang' : ''})
         values ($1, $2, 'Ученик', $3, now() + interval '30 minutes'${lang ? ', $4' : ''}) returning lang`,
        lang ? [link.code, tg, ticket, lang] : [link.code, tg, ticket]);
      const def = (await ins(1))[0].lang;
      const tj = (await ins(2, 'tg'))[0].lang;
      const junk = await rejected(q, `insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id, deadline_at, lang)
        values ($1, 3, 'Ученик', $2, now() + interval '30 minutes', 'xx')`, [link.code, ticket]);
      return { def, tj, junk };
    });
    expect(res.def).toBe('ru');
    expect(res.tj).toBe('tg');
    expect(res.junk).toMatch(/check/i);
  });

  it('update_batch_questions: без запуска классу правка проходит, с запуском (в том числе закрытым) — отказ, снимок не меняется', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const tq = (await q('select tq.id from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = $1', [r.batch.id]))[0];
      const edit = (text: string) => JSON.stringify([{ ticket_question_id: tq.id, question_id: s.questions.chem, question_snapshot: { ...snapshot(s.questions.chem), content: text } }]);
      const content = async () => (await q("select question_snapshot->>'content' as c from public.ticket_questions where id = $1", [tq.id]))[0].c;
      await q('select public.update_batch_questions($1, $2::jsonb)', [r.batch.id, edit('До запуска')]);
      const before = await content();
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const open = await rejected(q, 'select public.update_batch_questions($1, $2::jsonb)', [r.batch.id, edit('С открытым запуском')]);
      await q('select public.exam_link_close($1)', [link.code]);
      const closed = await rejected(q, 'select public.update_batch_questions($1, $2::jsonb)', [r.batch.id, edit('С закрытым запуском')]);
      const onlyParams = await rejected(q, 'select public.update_batch_questions($1, $2::jsonb, $3::jsonb)', [r.batch.id, '[]', '{"x":1}']);
      return { before, open, closed, onlyParams, after: await content() };
    });
    expect(res.before).toBe('До запуска');
    expect(res.open).toMatch(/есть запуск классу/);
    expect(res.closed).toMatch(/Сделайте копию набора/);
    expect(res.onlyParams).toMatch(/есть запуск классу/);
    expect(res.after).toBe('До запуска');
  });

  it('exam_link_close: автор и главный админ закрывают, другой преподаватель получает отказ', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_link_close($1)', [link.code]);
      await switchUser(q, s.users.teacher);
      await q('select public.exam_link_close($1)', [link.code]);
      const closed = (await q('select closed_at from public.exam_links where code = $1', [link.code]))[0].closed_at;
      return { foreign, closed };
    });
    expect(res.foreign).toMatch(/Закрыть запуск может только его автор/);
    expect(res.closed).not.toBeNull();
  });

  it('exam_link_create: чужой набор — отказ, несуществующий — отказ, главный админ может любой', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const missing = await rejected(q, 'select public.exam_link_create($1)', ['00000000-0000-0000-0000-000000000000']);
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_link_create($1)', [r.batch.id]);
      await switchUser(q, s.users.owner);
      const ownerOk = await rejected(q, 'select public.exam_link_create($1)', [r.batch.id]);
      return { missing, foreign, ownerOk };
    });
    expect(res.missing).toMatch(/Набор билетов не найден/);
    expect(res.foreign).toMatch(/Запустить набор может только его автор/);
    expect(res.ownerOk).toBeNull();
  });

  it('кластерный набор классу запустить нельзя', async () => {
    const err = await as(db.admin, s.users.owner, async (q) => {
      const cluster = await saveBatch(q, s.subjects.chem, s.questions.chem, { source: 'cluster' });
      return rejected(q, 'select public.exam_link_create($1)', [cluster.batch.id]);
    });
    expect(err).toMatch(/Кластерный набор/);
  });

  it('exam_attempt_focus: уходы со страницы считаются только в идущей сессии, сдача закрывает незавершённый уход', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      const denied = await rejected(q, 'select public.exam_attempt_focus($1, true)', ['00000000-0000-0000-0000-000000000000']);
      await q('reset role');
      await newAttempt(q, link.code, ticket);
      const id = (await q('select id from public.exam_attempts where code = $1', [link.code]))[0].id;
      const focus = async (away: boolean, ms: number | null = null) =>
        (await q('select public.exam_attempt_focus($1, $2, $3) as ok', [id, away, ms]))[0].ok as boolean;
      const row = async () => {
        const x = (await q('select away_count, away_ms, away_since is not null as away, finished_at is not null as done from public.exam_attempts where id = $1', [id]))[0];
        return { count: x.away_count as number, ms: Number(x.away_ms), away: x.away as boolean, done: x.done as boolean };
      };
      // now() внутри транзакции стоит на месте, поэтому «прошло N секунд» задаём сдвигом away_since назад
      const ago = (sec: number) => q(`update public.exam_attempts set away_since = now() - make_interval(secs => $2) where id = $1`, [id, sec]);

      const beforeStart = await focus(true); // сессия не начата — не считается
      await q("update public.exam_links set session_start_at = now() - interval '1 minute' where code = $1", [link.code]);
      const left = await focus(true);
      const leftTwice = await focus(true);
      const afterLeave = await row();
      await ago(10);
      const back = await focus(false, 999_999); // уход записан — длительность по часам базы, не клиента
      const afterBack = await row();
      const backAgain = await focus(false); // уже на странице и без длительности — нечего писать
      const lost = await focus(false, 5000); // уход не дошёл: засчитывается по длительности клиента
      const afterLost = await row();
      await focus(false, 36_000_000); // клиент прислал 10 часов — не больше времени от старта сессии (1 минута)
      const afterHuge = await row();
      await focus(true);
      await ago(20);
      await q('select public.exam_attempt_close($1)', [id]);
      const afterClose = await row();
      const afterFinish = await focus(true);
      return { denied, beforeStart, left, leftTwice, afterLeave, back, afterBack, backAgain, lost, afterLost, afterHuge, afterClose, afterFinish };
    });
    expect(res.denied).toMatch(/permission denied/);
    expect(res.beforeStart).toBe(false);
    expect(res.left).toBe(true);
    expect(res.leftTwice).toBe(false);
    expect(res.afterLeave).toEqual({ count: 1, ms: 0, away: true, done: false });
    expect(res.back).toBe(true);
    expect(res.afterBack).toEqual({ count: 1, ms: 10_000, away: false, done: false });
    expect(res.backAgain).toBe(false);
    expect(res.lost).toBe(true);
    expect(res.afterLost).toEqual({ count: 2, ms: 15_000, away: false, done: false });
    expect(res.afterHuge).toEqual({ count: 3, ms: 75_000, away: false, done: false });
    expect(res.afterClose).toEqual({ count: 4, ms: 95_000, away: false, done: true });
    expect(res.afterFinish).toBe(false);
  });

  it('правило о выходах: закрывает билет после 3 выходов или 10 секунд вне страницы, только при away_strict; преподаватель возвращает в билет; попытки копирования считаются', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      const zero = '00000000-0000-0000-0000-000000000000';
      const deniedCheck = await rejected(q, 'select public.exam_attempt_away_check($1, 3, 10000)', [zero]);
      const deniedCopy = await rejected(q, 'select public.exam_attempt_copy($1)', [zero]);
      await q('reset role');
      await newAttempt(q, link.code, ticket);
      const id = (await q('select id from public.exam_attempts where code = $1', [link.code]))[0].id;
      const focus = (away: boolean) => q('select public.exam_attempt_focus($1, $2, null)', [id, away]);
      const check = async () => (await q('select public.exam_attempt_away_check($1, 3, 10000) as ok', [id]))[0].ok as boolean;
      const copy = async () => (await q('select public.exam_attempt_copy($1) as ok', [id]))[0].ok as boolean;
      const row = async () => {
        const x = (await q(`select away_count, away_ms, away_base_count, copy_count, win_epoch, away_since is not null as away,
          finished_at is not null as done, away_closed_at is not null as closed, score from public.exam_attempts where id = $1`, [id]))[0];
        return { count: x.away_count as number, ms: Number(x.away_ms), base: x.away_base_count as number, copy: x.copy_count as number, epoch: x.win_epoch as number, away: x.away as boolean, done: x.done as boolean, closed: x.closed as boolean, score: x.score };
      };
      // now() внутри транзакции стоит на месте: «прошло N секунд» задаём сдвигом away_since назад
      const ago = (sec: number) => q('update public.exam_attempts set away_since = now() - make_interval(secs => $2) where id = $1', [id, sec]);
      const strict = (on: boolean) => q('update public.exam_links set away_strict = $2 where code = $1', [link.code, on]);

      const copyBeforeStart = await copy(); // сессия не начата — не считается
      await q("update public.exam_links set session_start_at = now() - interval '1 minute' where code = $1", [link.code]);
      const copied = await copy();
      for (let i = 0; i < 2; i++) { await focus(true); await focus(false); }
      await strict(true);
      const twoLeaves = await check(); // два выхода — ещё не закрывает
      await focus(true); // третий выход
      await strict(false);
      const soft = await check(); // правило выключено — только запись
      await strict(true);
      const third = await check();
      const afterThird = await row();
      const again = await check(); // уже закрыта
      const copyAfterClose = await copy();
      await q('update public.exam_attempts set score = 7, max_score = 10 where id = $1', [id]);

      await switchUser(q, s.users.teacher);
      await q('select public.exam_attempt_reopen($1)', [id]);
      const reopenTwice = await rejected(q, 'select public.exam_attempt_reopen($1)', [id]);
      await q('reset role');
      const afterReopen = await row();
      const freshStart = await check(); // счёт для правила начался заново
      await focus(true);
      await ago(5);
      const fiveSec = await check(); // 5 секунд вне страницы — ещё можно
      await ago(11);
      const elevenSec = await check(); // больше 10 секунд, ученик ещё не вернулся — закрывает
      const afterTime = await row();

      // сессия закончилась — возвращать некуда
      await q("update public.exam_links set session_start_at = now() - interval '2 hours' where code = $1", [link.code]);
      await switchUser(q, s.users.teacher);
      const reopenLate = await rejected(q, 'select public.exam_attempt_reopen($1)', [id]);
      return { deniedCheck, deniedCopy, copyBeforeStart, copied, twoLeaves, soft, third, afterThird, again, copyAfterClose, reopenTwice, afterReopen, freshStart, fiveSec, elevenSec, afterTime, reopenLate };
    });
    expect(res.deniedCheck).toMatch(/permission denied/);
    expect(res.deniedCopy).toMatch(/permission denied/);
    expect(res.copyBeforeStart).toBe(false);
    expect(res.copied).toBe(true);
    expect(res.twoLeaves).toBe(false);
    expect(res.soft).toBe(false);
    expect(res.third).toBe(true);
    expect(res.afterThird).toMatchObject({ count: 3, away: false, done: true, closed: true, copy: 1, epoch: 0 });
    expect(res.again).toBe(false);
    expect(res.copyAfterClose).toBe(false);
    expect(res.reopenTwice).toMatch(/не закрыт за выходы/);
    // замер окна начинается заново: уменьшенное окно, из-за которого билет закрылся, больше не «меньше прежнего»
    expect(res.afterReopen).toMatchObject({ count: 3, base: 3, done: false, closed: false, score: null, epoch: 1 });
    expect(res.freshStart).toBe(false);
    expect(res.fiveSec).toBe(false);
    expect(res.elevenSec).toBe(true);
    expect(res.afterTime).toMatchObject({ count: 4, ms: 11_000, away: false, done: true, closed: true });
    expect(res.reopenLate).toMatch(/Сессия уже закончилась/);
  });

  it('прямая запись из приложения запрещена', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      return {
        attempt: await rejected(q, `insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id, deadline_at)
          values ($1, 1, 'Х', $2, now())`, [link.code, ticket]),
        linkInsert: await rejected(q, `insert into public.exam_links (code, batch_id, created_by, closes_at)
          values ('ZZZZZZ', $1, $2, now())`, [r.batch.id, s.users.teacher]),
        linkUpdate: await rejected(q, "update public.exam_links set duration_min = 999 where code = $1", [link.code]),
        linkDelete: await rejected(q, 'delete from public.exam_links where code = $1', [link.code]),
      };
    });
    expect(res.attempt).toMatch(/permission denied/);
    expect(res.linkInsert).toMatch(/permission denied/);
    expect(res.linkUpdate).toMatch(/permission denied/);
    expect(res.linkDelete).toMatch(/permission denied/);
  });

  it('без входа таблицы и функции недоступны', async () => {
    const res = await as(db.admin, null, async (q) => ({
      links: await rejected(q, 'select * from public.exam_links'),
      attempts: await rejected(q, 'select * from public.exam_attempts'),
      create: await rejected(q, 'select public.exam_link_create($1)', ['00000000-0000-0000-0000-000000000000']),
      close: await rejected(q, "select public.exam_link_close('AAAAAA')"),
    }));
    expect(res.links).toMatch(/permission denied/);
    expect(res.attempts).toMatch(/permission denied/);
    expect(res.create).toMatch(/permission denied/);
    expect(res.close).toMatch(/permission denied/);
  });

  it('удаление набора удаляет запуск и попытки; (code, tg_user_id) уникально', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      await q('reset role');
      await newAttempt(q, link.code, ticket);
      const dup = await rejected(q, `insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id, deadline_at)
        values ($1, 1001, 'Дубль', $2, now())`, [link.code, ticket]);
      await q('delete from public.ticket_batches where id = $1', [r.batch.id]);
      return {
        dup,
        links: (await q('select 1 from public.exam_links where code = $1', [link.code])).length,
        attempts: (await q('select 1 from public.exam_attempts where code = $1', [link.code])).length,
      };
    });
    expect(res.dup).toMatch(/duplicate key|unique/);
    expect(res.links).toBe(0);
    expect(res.attempts).toBe(0);
  });

  // Ответы и сдачу пишет только tg-exam сервисным ключом через exam_attempt_save / exam_attempt_close
  // Срок теперь на уровне запуска: session_start_at + duration_min. start — SQL-выражение для session_start_at
  // (по умолчанию сессия идёт: началась минуту назад, длительность 30 минут); null — сессия не запущена.
  const withAttempt = <T>(fn: (q: Q, a: { id: string; code: string }) => Promise<T>, start: string | null = "now() - interval '1 minute'", duration = 30) =>
    as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      await q('reset role');
      const id = (await q(`insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id)
        values ($1, 2002, 'Ученик', $2) returning id`, [link.code, ticket]))[0].id;
      if (start) await q(`update public.exam_links set session_start_at = ${start}, duration_min = $2 where code = $1`, [link.code, duration]);
      await q('set local role service_role');
      return fn(q, { id, code: link.code });
    });
  const save = async (q: Q, id: string, tq: string, ans: unknown) =>
    (await q('select public.exam_attempt_save($1, $2, $3::jsonb) as ok', [id, tq, JSON.stringify(ans)]))[0].ok as boolean;
  const answersOf = async (q: Q, id: string) => (await q('select answers from public.exam_attempts where id = $1', [id]))[0].answers;

  it('exam_attempt_save дописывает ответ, не теряя другие; null стирает ответ', async () => {
    const res = await withAttempt(async (q, a) => {
      const ok1 = await save(q, a.id, 'q1', 'opt1');
      const ok2 = await save(q, a.id, 'q2', { l1: 'r2' });
      const ok3 = await save(q, a.id, 'q3', '12,5');
      const both = await answersOf(q, a.id);
      await save(q, a.id, 'q3', null);
      return { ok: [ok1, ok2, ok3], both, after: await answersOf(q, a.id) };
    });
    expect(res.ok).toEqual([true, true, true]);
    expect(res.both).toEqual({ q1: 'opt1', q2: { l1: 'r2' }, q3: '12,5' });
    expect(res.after).toEqual({ q1: 'opt1', q2: { l1: 'r2' } });
  });

  it('exam_attempt_save до старта сессии и в незапущенной сессии ничего не меняет, в окне работы пишет', async () => {
    const res = await withAttempt(async (q, a) => {
      await q('reset role');
      await q("update public.exam_links set session_start_at = now() + interval '3 seconds' where code = $1", [a.code]);
      await q('set local role service_role');
      const beforeStart = await save(q, a.id, 'q1', 'early');
      const answersBefore = await answersOf(q, a.id);
      await q('reset role');
      await q("update public.exam_links set session_start_at = now() - interval '1 second' where code = $1", [a.code]);
      await q('set local role service_role');
      const inWindow = await save(q, a.id, 'q1', 'ok');
      return { beforeStart, answersBefore, inWindow, answers: await answersOf(q, a.id) };
    }, null);
    expect(res).toEqual({ beforeStart: false, answersBefore: {}, inWindow: true, answers: { q1: 'ok' } });
  });

  it('exam_attempt_save без запущенной сессии (ожидание) ничего не меняет', async () => {
    const res = await withAttempt(async (q, a) => ({ ok: await save(q, a.id, 'q1', 'x'), answers: await answersOf(q, a.id) }), null);
    expect(res).toEqual({ ok: false, answers: {} });
  });

  it('exam_attempt_save после конца сессии, после сдачи и после закрытия ссылки ничего не меняет', async () => {
    const res = await withAttempt(async (q, a) => {
      await save(q, a.id, 'q1', 'opt1');
      await q('reset role');
      await q("update public.exam_links set session_start_at = now() - interval '31 minutes' where code = $1", [a.code]);
      await q('set local role service_role');
      const late = await save(q, a.id, 'q1', 'late');
      await q('reset role');
      await q("update public.exam_links set session_start_at = now() - interval '1 minute' where code = $1", [a.code]);
      await q('update public.exam_links set closed_at = now() where code = $1', [a.code]);
      await q('set local role service_role');
      const closed = await save(q, a.id, 'q2', 'closed');
      await q('reset role');
      await q('update public.exam_links set closed_at = null, closes_at = now() - interval \'1 second\' where code = $1', [a.code]);
      await q('set local role service_role');
      const expiredLink = await save(q, a.id, 'q2', 'expired');
      return { late, closed, expiredLink, answers: await answersOf(q, a.id) };
    });
    expect(res).toEqual({ late: false, closed: false, expiredLink: false, answers: { q1: 'opt1' } });
  });

  it('exam_attempt_burn: выход закрывает вопрос — ответ на него больше не пишется, другие вопросы как обычно; только сервис и только в идущей сессии', async () => {
    const res = await withAttempt(async (q, a) => {
      const burn = async (tq: string) => (await q('select public.exam_attempt_burn($1, $2) as b', [a.id, tq]))[0].b as string[] | null;
      await save(q, a.id, 'q1', 'opt1');
      const first = await burn('q1');
      const again = await burn('q1');
      const second = await burn('q2');
      const lockedSave = await save(q, a.id, 'q1', 'opt2');
      const otherSave = await save(q, a.id, 'q3', 'x');
      const answers = await answersOf(q, a.id);
      await q('select public.exam_attempt_close($1)', [a.id]);
      const afterFinish = await burn('q4');
      const stored = (await q('select burned from public.exam_attempts where id = $1', [a.id]))[0].burned;
      await switchUser(q, s.users.teacher);
      const denied = await rejected(q, 'select public.exam_attempt_burn($1, $2)', [a.id, 'q5']);
      return { first, again, second, lockedSave, otherSave, answers, afterFinish, stored, denied };
    });
    expect(res.first).toEqual(['q1']);
    expect(res.again).toEqual(['q1']);
    expect(res.second).toEqual(['q1', 'q2']);
    expect(res.lockedSave).toBe(false);
    expect(res.otherSave).toBe(true);
    expect(res.answers).toEqual({ q1: 'opt1', q3: 'x' });
    expect(res.afterFinish).toBeNull();
    expect(res.stored).toEqual(['q1', 'q2']);
    expect(res.denied).toMatch(/permission denied/);
    const waiting = await withAttempt(async (q, a) => (await q('select public.exam_attempt_burn($1, $2) as b', [a.id, 'q1']))[0].b, null);
    expect(waiting).toBeNull();
  });

  it('exam_attempt_close сдаёт один раз и возвращает итоговые ответы; после этого save отклоняется', async () => {
    const res = await withAttempt(async (q, a) => {
      await save(q, a.id, 'q1', 'opt1');
      const first = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      const row1 = (await q('select finished_at from public.exam_attempts where id = $1', [a.id]))[0];
      const after = await save(q, a.id, 'q2', 'opt2');
      const again = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      const row2 = (await q('select finished_at from public.exam_attempts where id = $1', [a.id]))[0];
      const missing = (await q("select public.exam_attempt_close('00000000-0000-0000-0000-000000000000') as r"))[0].r;
      return { first, after, again, same: row1.finished_at.getTime() === row2.finished_at.getTime(), finished: !!row1.finished_at, missing };
    });
    expect(res).toEqual({ first: { q1: 'opt1' }, after: false, again: { q1: 'opt1' }, same: true, finished: true, missing: null });
  });

  it('exam_attempt_close после конца сессии ставит finished_at = конец сессии', async () => {
    const res = await withAttempt(async (q, a) => {
      await save(q, a.id, 'q1', 'opt1');
      const ans = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      const row = (await q(`select finished_at = l.session_start_at + make_interval(mins => l.duration_min) as eq, finished_at < now() as past
        from public.exam_attempts a join public.exam_links l on l.code = a.code where a.id = $1`, [a.id]))[0];
      return { ans, row };
    }, "now() - interval '40 minutes'");
    expect(res).toEqual({ ans: {}, row: { eq: true, past: true } });
  });

  it('exam_attempt_close в идущей сессии: finished_at не позже конца сессии; закрытый запуск — не позже closed_at', async () => {
    const run = await withAttempt(async (q, a) => {
      await save(q, a.id, 'q1', 'opt1');
      const ans = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      const row = (await q(`select finished_at <= l.session_start_at + make_interval(mins => l.duration_min) as in_end, finished_at <= now() as not_future
        from public.exam_attempts a join public.exam_links l on l.code = a.code where a.id = $1`, [a.id]))[0];
      return { ans, row };
    });
    expect(run).toEqual({ ans: { q1: 'opt1' }, row: { in_end: true, not_future: true } });
    const closed = await withAttempt(async (q, a) => {
      await q('reset role');
      await q("update public.exam_links set closed_at = now() - interval '2 minutes' where code = $1", [a.code]);
      await q('set local role service_role');
      await q('select public.exam_attempt_close($1)', [a.id]);
      return (await q(`select finished_at = l.closed_at as eq from public.exam_attempts a join public.exam_links l on l.code = a.code where a.id = $1`, [a.id]))[0].eq;
    });
    expect(closed).toBe(true);
  });

  it('exam_attempt_close при незапущенной сессии и закрытом запуске сдаёт попытку и возвращает ответы', async () => {
    const res = await withAttempt(async (q, a) => {
      await q('reset role');
      await q("update public.exam_attempts set answers = '{\"q1\":\"x\"}'::jsonb where id = $1", [a.id]);
      await q("update public.exam_links set closed_at = now() - interval '1 minute' where code = $1", [a.code]);
      await q('set local role service_role');
      const ans = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      const row = (await q(`select finished_at is not null as done, finished_at = l.closed_at as eq
        from public.exam_attempts a join public.exam_links l on l.code = a.code where a.id = $1`, [a.id]))[0];
      const again = (await q('select public.exam_attempt_close($1) as r', [a.id]))[0].r;
      return { ans, row, again };
    }, null);
    expect(res).toEqual({ ans: { q1: 'x' }, row: { done: true, eq: true }, again: { q1: 'x' } });
  });

  it('exam_attempts.deadline_at может быть null', async () => {
    const res = await withAttempt(async (q, a) => {
      await q('reset role');
      return (await q('select deadline_at from public.exam_attempts where id = $1', [a.id]))[0].deadline_at;
    }, null);
    expect(res).toBeNull();
  });

  it('exam_links.duration_min: от 5 до 45 минут', async () => {
    const res = await withAttempt(async (q, a) => {
      await q('reset role');
      const set = (m: number) => rejected(q, 'update public.exam_links set duration_min = $2 where code = $1', [a.code, m]);
      return { low: await set(4), high: await set(46), min: await set(5), max: await set(45), def: await set(30) };
    }, null);
    expect(res.low).toMatch(/check/i);
    expect(res.high).toMatch(/check/i);
    expect([res.min, res.max, res.def]).toEqual([null, null, null]);
  });

  // Зал ожидания: старт сессии и смена варианта (под преподавателем, автором запуска)
  const withLobby = <T>(fn: (q: Q, c: { code: string; batch: string; attempt: string; ticket: string }) => Promise<T>, attempts = 1) =>
    as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const link = (await q('select * from public.exam_link_create($1)', [r.batch.id]))[0];
      const ticket = (await q('select id from public.tickets where batch_id = $1', [r.batch.id]))[0].id;
      let attempt = '';
      if (attempts > 0) {
        await q('reset role');
        attempt = (await q(`insert into public.exam_attempts (code, tg_user_id, student_name, ticket_id)
          values ($1, 3003, 'Ученик', $2) returning id`, [link.code, ticket]))[0].id;
        await switchUser(q, s.users.teacher);
      }
      return fn(q, { code: link.code, batch: r.batch.id, attempt, ticket });
    });
  const start = (q: Q, code: string, minutes: number) => q('select * from public.exam_session_start($1, $2)', [code, minutes]);

  it('exam_session_start: автор запускает сессию, старт через ~6 с (EXAM_START_LEAD_SEC), длительность выбрана; повторный вызов ничего не меняет', async () => {
    const res = await withLobby(async (q, c) => {
      const first = (await start(q, c.code, 20))[0];
      const again = (await start(q, c.code, 40))[0];
      const row = (await q('select extract(epoch from session_start_at - now()) as d from public.exam_links where code = $1', [c.code]))[0];
      return { first, again, delta: Number(row.d) };
    });
    expect(res.first.duration_min).toBe(20);
    expect(res.first.session_start_at).not.toBeNull();
    expect(res.delta).toBeGreaterThan(5);
    expect(res.delta).toBeLessThan(7);
    expect(res.again.duration_min).toBe(20);
    expect(new Date(res.again.session_start_at).getTime()).toBe(new Date(res.first.session_start_at).getTime());
  });

  it('exam_session_start: правило о выходах включается только галочкой преподавателя (прежний вызов без неё — выключено)', async () => {
    const on = await withLobby(async (q, c) => (await q('select * from public.exam_session_start($1, $2, true)', [c.code, 20]))[0]);
    const off = await withLobby(async (q, c) => (await start(q, c.code, 20))[0]);
    expect(on.away_strict).toBe(true);
    expect(off.away_strict).toBe(false);
    expect(on.no_back).toBe(false);
  });

  it('без возврата к вопросам: галочка при старте; номер вопроса только растёт и только в идущей сессии', async () => {
    const res = await withLobby(async (q, c) => {
      const denied = await rejected(q, 'select public.exam_attempt_advance($1, 1)', [c.attempt]);
      const started = (await q('select * from public.exam_session_start($1, $2, false, true)', [c.code, 20]))[0];
      await q('reset role');
      const adv = async (p: number | null) => (await q('select public.exam_attempt_advance($1, $2) as pos', [c.attempt, p]))[0].pos as number | null;
      const early = await adv(2); // отсчёт ещё идёт — попытка не «идёт»
      await q("update public.exam_links set session_start_at = now() - interval '1 minute' where code = $1", [c.code]);
      const steps = [await adv(2), await adv(1), await adv(5), await adv(-3), await adv(null), await adv(999_999)];
      await q('select public.exam_attempt_close($1)', [c.attempt]);
      const afterFinish = await adv(7);
      return { denied, noBack: started.no_back as boolean, early, steps, afterFinish };
    });
    expect(res.denied).toMatch(/permission denied/);
    expect(res.noBack).toBe(true);
    expect(res.early).toBeNull();
    expect(res.steps).toEqual([2, 2, 5, 5, 5, 1000]);
    expect(res.afterFinish).toBeNull();
  });

  it('защита от списывания при старте: «только с телефона» и «после начала не пускать» — галочки; вход опоздавших автор меняет и во время сессии', async () => {
    const res = await withLobby(async (q, c) => {
      const started = (await q('select * from public.exam_session_start($1, $2, false, false, true, true)', [c.code, 20]))[0];
      const opened = (await q('select * from public.exam_link_set_late($1, false)', [c.code]))[0];
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_link_set_late($1, true)', [c.code]);
      await switchUser(q, s.users.teacher);
      await q('select public.exam_link_close($1)', [c.code]);
      const closed = await rejected(q, 'select public.exam_link_set_late($1, true)', [c.code]);
      return { phoneOnly: started.phone_only as boolean, noLate: started.no_late as boolean, opened: opened.no_late as boolean, foreign, closed };
    });
    const plain = await withLobby(async (q, c) => (await start(q, c.code, 20))[0]);
    expect(res.phoneOnly).toBe(true);
    expect(res.noLate).toBe(true);
    expect(res.opened).toBe(false);
    expect(res.foreign).toMatch(/только автор запуска/);
    expect(res.closed).toMatch(/Запуск закрыт/);
    expect([plain.phone_only, plain.no_late]).toEqual([false, false]);
  });

  it('одно устройство: билет привязывается к первому, второе получает отказ и считается; автор снимает привязку', async () => {
    const res = await withLobby(async (q, c) => {
      const A = 'a'.repeat(32), B = 'b'.repeat(32);
      const denied = await rejected(q, 'select public.exam_attempt_device($1, $2, true)', [c.attempt, A]);
      await q('reset role');
      const dev = async (d: string | null, count = false) => (await q('select public.exam_attempt_device($1, $2, $3) as ok', [c.attempt, d, count]))[0].ok as boolean;
      const row = async () => (await q('select device_id, device_conflicts from public.exam_attempts where id = $1', [c.attempt]))[0];
      const short = await dev('abc');
      const empty = await dev(null);
      const first = await dev(A);
      const same = await dev(A);
      const otherQuiet = await dev(B); // запрос сохранения с чужого устройства: отказ без счёта
      const otherOpen = await dev(B, true);
      const bound = await row();
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_attempt_device_reset($1)', [c.attempt]);
      await switchUser(q, s.users.teacher);
      await q('select public.exam_attempt_device_reset($1)', [c.attempt]);
      await q('reset role');
      const afterReset = await row();
      const second = await dev(B);
      const firstNow = await dev(A);
      return { denied, short, empty, first, same, otherQuiet, otherOpen, bound, foreign, afterReset, second, firstNow };
    });
    expect(res.denied).toMatch(/permission denied/);
    expect([res.short, res.empty]).toEqual([false, false]);
    expect([res.first, res.same]).toEqual([true, true]);
    expect([res.otherQuiet, res.otherOpen]).toEqual([false, false]);
    expect(res.bound).toEqual({ device_id: 'a'.repeat(32), device_conflicts: 1 });
    expect(res.foreign).toMatch(/только автор запуска/);
    expect(res.afterReset.device_id).toBeNull();
    expect([res.second, res.firstNow]).toEqual([true, false]);
  });

  it('сигнал связи: долгий разрыв между сигналами — «не на связи»; записанный уход со страницы разрывом не считается', async () => {
    const res = await withLobby(async (q, c) => {
      const denied = await rejected(q, 'select public.exam_attempt_ping($1, 45000)', [c.attempt]);
      await q('reset role');
      const ping = () => q('select public.exam_attempt_ping($1, 45000)', [c.attempt]);
      const row = async () => {
        const x = (await q('select offline_count, offline_ms, last_seen_at is not null as seen from public.exam_attempts where id = $1', [c.attempt]))[0];
        return { count: x.offline_count as number, ms: Number(x.offline_ms), seen: x.seen as boolean };
      };
      // now() внутри транзакции стоит на месте: «прошло N секунд» задаём сдвигом last_seen_at назад
      const seenAgo = (sec: number) => q('update public.exam_attempts set last_seen_at = now() - make_interval(secs => $2) where id = $1', [c.attempt, sec]);
      await ping();
      const beforeStart = await row(); // сессия не начата — сигнал не пишется
      await q("update public.exam_links set session_start_at = now() - interval '10 minutes', duration_min = 30 where code = $1", [c.code]);
      await ping();
      const firstPing = await row(); // первый сигнал — только точка отсчёта
      await seenAgo(20);
      await ping();
      const shortGap = await row();
      await seenAgo(120);
      await ping();
      const longGap = await row();
      // ученик уходил на 100 секунд, и это записано: из разрыва в 120 с необъяснёнными остаются 20 — меньше порога
      await seenAgo(120);
      await q('update public.exam_attempts set away_ms = away_ms + 100000 where id = $1', [c.attempt]);
      await ping();
      const awayCovered = await row();
      // ученик не на странице прямо сейчас (уход идёт 90 с): разрыв объяснён
      await seenAgo(100);
      await q("update public.exam_attempts set away_since = now() - interval '90 seconds' where id = $1", [c.attempt]);
      await ping();
      const awayNow = await row();
      await q('select public.exam_attempt_close($1)', [c.attempt]);
      await seenAgo(300);
      await ping();
      const afterFinish = await row();
      return { denied, beforeStart, firstPing, shortGap, longGap, awayCovered, awayNow, afterFinish };
    });
    expect(res.denied).toMatch(/permission denied/);
    expect(res.beforeStart).toEqual({ count: 0, ms: 0, seen: false });
    expect(res.firstPing).toEqual({ count: 0, ms: 0, seen: true });
    expect(res.shortGap).toEqual({ count: 0, ms: 0, seen: true });
    expect(res.longGap).toEqual({ count: 1, ms: 120_000, seen: true });
    expect(res.awayCovered).toEqual({ count: 1, ms: 120_000, seen: true });
    expect(res.awayNow).toEqual({ count: 1, ms: 120_000, seen: true });
    expect(res.afterFinish).toEqual({ count: 1, ms: 120_000, seen: true });
  });

  it('журнал сигналов и замер окна: журнал пишет только сервис, хранятся последние 600 записей, после сдачи не дописывается; автор запуска видит замер', async () => {
    const res = await withLobby(async (q, c) => {
      const denied = await rejected(q, `select public.exam_attempt_signals($1, '[[1,"vh"]]'::jsonb)`, [c.attempt]);
      await q('reset role');
      const add = (events: unknown) => q('select public.exam_attempt_signals($1, $2::jsonb)', [c.attempt, JSON.stringify(events)]);
      const read = async () => ((await q('select signals from public.exam_attempts where id = $1', [c.attempt]))[0].signals ?? null) as unknown[] | null;
      const before = await read();
      await add([[1, 'vh'], [2, 'vv']]);
      await add([[3, 'rs', 384, 800]]);
      const two = await read();
      await add({ not: 'array' });
      await add('vh');
      const afterJunk = await read();
      await add(Array.from({ length: 700 }, (_, i) => [100 + i, 'fo']));
      const capped = await read();
      await q(`update public.exam_attempts set client_info = '{"w":270,"h":500,"s":1}'::jsonb where id = $1`, [c.attempt]);
      await q('select public.exam_attempt_close($1)', [c.attempt]);
      await add([[9999, 'vh']]);
      const afterFinish = await read();
      await switchUser(q, s.users.teacher);
      const author = (await q('select client_info from public.exam_attempts where id = $1', [c.attempt]))[0]?.client_info ?? null;
      await switchUser(q, s.users.subjTeacher);
      const foreign = (await q('select client_info from public.exam_attempts where id = $1', [c.attempt])).length;
      return { denied, before, two, afterJunk, capped, afterFinish, author, foreign };
    });
    expect(res.denied).toMatch(/permission denied/);
    expect(res.before).toBeNull();
    expect(res.two).toEqual([[1, 'vh'], [2, 'vv'], [3, 'rs', 384, 800]]);
    expect(res.afterJunk).toEqual(res.two);
    expect(res.capped).toHaveLength(600);
    expect(res.capped![0]).toEqual([200, 'fo']); // три первые записи и первые 100 из 700 вытеснены
    expect(res.capped![599]).toEqual([799, 'fo']);
    expect(res.afterFinish).toEqual(res.capped);
    expect(res.author).toEqual({ w: 270, h: 500, s: 1 });
    expect(res.foreign).toBe(0);
  });

  it('сброс замера окна: автор запуска начинает замер заново и снимает отметку «уменьшено»; чужой преподаватель, посторонний без входа и сданная попытка — отказ', async () => {
    const res = await withLobby(async (q, c) => {
      const read = async () => {
        const x = (await q('select win_epoch, client_info from public.exam_attempts where id = $1', [c.attempt]))[0];
        return { epoch: x.win_epoch as number, info: x.client_info as Record<string, number> | null };
      };
      await q('reset role');
      const before = await read();
      await switchUser(q, s.users.teacher);
      await q('select public.exam_attempt_win_reset($1)', [c.attempt]); // замера ещё нет — сброс всё равно считается
      await q('reset role');
      const noInfo = await read();
      await q(`update public.exam_attempts set client_info = '{"w":270,"h":500,"s":1,"mw":384}'::jsonb where id = $1`, [c.attempt]);
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_attempt_win_reset($1)', [c.attempt]);
      await switchUser(q, s.users.teacher);
      await q('select public.exam_attempt_win_reset($1)', [c.attempt]);
      const missing = await rejected(q, "select public.exam_attempt_win_reset('00000000-0000-0000-0000-000000000000')");
      await q('reset role');
      const after = await read();
      await q('select public.exam_attempt_close($1)', [c.attempt]);
      await switchUser(q, s.users.teacher);
      const finished = await rejected(q, 'select public.exam_attempt_win_reset($1)', [c.attempt]);
      await q('reset role');
      await q('set local role anon');
      const anon = await rejected(q, 'select public.exam_attempt_win_reset($1)', [c.attempt]);
      await q('reset role');
      return { before, noInfo, foreign, missing, after, finished, anon, last: await read() };
    });
    expect(res.before).toEqual({ epoch: 0, info: null });
    expect(res.noInfo).toEqual({ epoch: 1, info: null });
    expect(res.foreign).toMatch(/только автор запуска/);
    expect(res.missing).toMatch(/Попытка не найдена/);
    expect(res.after).toEqual({ epoch: 2, info: { w: 270, h: 500, s: 0, mw: 384 } });
    expect(res.finished).toMatch(/уже сдан/);
    expect(res.anon).toMatch(/permission denied/);
    expect(res.last.epoch).toBe(2);
  });

  it('exam_session_start: 4 и 46 минут, пустой зал, закрытый запуск, чужой преподаватель, несуществующий код — отказ', async () => {
    const res = await withLobby(async (q, c) => {
      const short = await rejected(q, 'select public.exam_session_start($1, 4)', [c.code]);
      const long = await rejected(q, 'select public.exam_session_start($1, 46)', [c.code]);
      const missing = await rejected(q, "select public.exam_session_start('ZZZZZZ', 30)");
      await switchUser(q, s.users.subjTeacher);
      const foreign = await rejected(q, 'select public.exam_session_start($1, 30)', [c.code]);
      await switchUser(q, s.users.teacher);
      await q('select public.exam_link_close($1)', [c.code]);
      const closed = await rejected(q, 'select public.exam_session_start($1, 30)', [c.code]);
      const started = (await q('select session_start_at from public.exam_links where code = $1', [c.code]))[0].session_start_at;
      return { short, long, missing, foreign, closed, started };
    });
    expect(res.short).toMatch(/Длительность от 5 до 45 минут/);
    expect(res.long).toMatch(/Длительность от 5 до 45 минут/);
    expect(res.missing).toMatch(/Запуск не найден/);
    expect(res.foreign).toMatch(/Начать сессию может только автор запуска/);
    expect(res.closed).toMatch(/Запуск закрыт/);
    expect(res.started).toBeNull();
    const empty = await withLobby((q, c) => rejected(q, 'select public.exam_session_start($1, 30)', [c.code]), 0);
    expect(empty).toMatch(/Пока никто не зашёл — начинать некому/);
  });

  it('exam_session_start: истёкший запуск — отказ; главный админ может начать чужой запуск', async () => {
    const expired = await withLobby(async (q, c) => {
      await q('reset role');
      await q("update public.exam_links set closes_at = now() - interval '1 second' where code = $1", [c.code]);
      await switchUser(q, s.users.teacher);
      return rejected(q, 'select public.exam_session_start($1, 30)', [c.code]);
    });
    expect(expired).toMatch(/Запуск закрыт/);
    const byOwner = await withLobby(async (q, c) => {
      await switchUser(q, s.users.owner);
      return (await start(q, c.code, 30))[0].session_start_at;
    });
    expect(byOwner).not.toBeNull();
  });

  it('exam_session_start: ссылка закроется раньше конца сессии — отказ, сессия не начата; ровно до закрытия — можно', async () => {
    const res = await withLobby(async (q, c) => {
      await q('reset role');
      // старт через 6 с + 30 мин > closes_at (через 20 мин)
      await q("update public.exam_links set closes_at = now() + interval '20 minutes' where code = $1", [c.code]);
      await switchUser(q, s.users.teacher);
      const tooLong = await rejected(q, 'select public.exam_session_start($1, 30)', [c.code]);
      const started = (await q('select session_start_at from public.exam_links where code = $1', [c.code]))[0].session_start_at;
      const ok = (await start(q, c.code, 15))[0];
      return { tooLong, started, ok };
    });
    expect(res.tooLong).toMatch(/Ссылка закроется раньше конца сессии/);
    expect(res.started).toBeNull();
    expect(res.ok.duration_min).toBe(15);
    expect(res.ok.session_start_at).not.toBeNull();
  });

  it('exam_attempt_set_variant: до старта автор меняет на билет своего набора; после старта, чужой, чужой набор, сданная — отказ', async () => {
    // билеты создаёт save_ticket_batch; второй билет набора и билет чужого набора добавляем под суперпользователем
    const out = await withLobby(async (q, c) => {
      await q('reset role');
      const t2 = (await q('insert into public.tickets (batch_id, ticket_number) values ($1, 2) returning id', [c.batch]))[0].id;
      await switchUser(q, s.users.owner); // у главного админа нет паузы между генерациями
      const otherBatch = await saveBatch(q, s.subjects.chem, s.questions.chem);
      await q('reset role');
      const foreignTicket = (await q('select id from public.tickets where batch_id = $1', [otherBatch.batch.id]))[0].id;
      await switchUser(q, s.users.subjTeacher);
      const stranger = await rejected(q, 'select public.exam_attempt_set_variant($1, $2)', [c.attempt, t2]);
      await switchUser(q, s.users.teacher);
      const missing = await rejected(q, "select public.exam_attempt_set_variant('00000000-0000-0000-0000-000000000000', $1)", [t2]);
      const wrongBatch = await rejected(q, 'select public.exam_attempt_set_variant($1, $2)', [c.attempt, foreignTicket]);
      await q('select public.exam_attempt_set_variant($1, $2)', [c.attempt, t2]);
      await q('reset role');
      const changed = (await q('select ticket_id from public.exam_attempts where id = $1', [c.attempt]))[0].ticket_id;
      await q('update public.exam_attempts set finished_at = now() where id = $1', [c.attempt]);
      await switchUser(q, s.users.teacher);
      const finished = await rejected(q, 'select public.exam_attempt_set_variant($1, $2)', [c.attempt, c.ticket]);
      await q('reset role');
      await q('update public.exam_attempts set finished_at = null where id = $1', [c.attempt]);
      await switchUser(q, s.users.teacher);
      await start(q, c.code, 30);
      const afterStart = await rejected(q, 'select public.exam_attempt_set_variant($1, $2)', [c.attempt, c.ticket]);
      return { t2, changed, stranger, missing, wrongBatch, finished, afterStart };
    });
    expect(out.changed).toBe(out.t2);
    expect(out.stranger).toMatch(/Сменить вариант может только автор запуска/);
    expect(out.missing).toMatch(/Попытка не найдена/);
    expect(out.wrongBatch).toMatch(/Этого билета нет в наборе/);
    expect(out.finished).toMatch(/Сменить вариант можно только до начала сессии/);
    expect(out.afterStart).toMatch(/Сменить вариант можно только до начала сессии/);
  });

  it('exam_attempt_set_variant: владелец запуска меняет вариант ученику до старта', async () => {
    const out = await withLobby(async (q, c) => {
      await q('reset role');
      const t2 = (await q('insert into public.tickets (batch_id, ticket_number) values ($1, 2) returning id', [c.batch]))[0].id;
      await switchUser(q, s.users.owner);
      await q('select public.exam_attempt_set_variant($1, $2)', [c.attempt, t2]);
      await q('reset role');
      const changed = (await q('select ticket_id from public.exam_attempts where id = $1', [c.attempt]))[0].ticket_id;
      return { t2, changed };
    });
    expect(out.changed).toBe(out.t2);
  });

  it('exam_attempt_set_variant: закрытый запуск без старта — отказ', async () => {
    const out = await withLobby(async (q, c) => {
      await q('reset role');
      const t2 = (await q('insert into public.tickets (batch_id, ticket_number) values ($1, 2) returning id', [c.batch]))[0].id;
      await switchUser(q, s.users.teacher);
      await q('select public.exam_link_close($1)', [c.code]);
      const closed = await rejected(q, 'select public.exam_attempt_set_variant($1, $2)', [c.attempt, t2]);
      await q('reset role');
      const ticket = (await q('select ticket_id from public.exam_attempts where id = $1', [c.attempt]))[0].ticket_id;
      return { closed, same: ticket === c.ticket };
    });
    expect(out.closed).toMatch(/Запуск закрыт/);
    expect(out.same).toBe(true);
  });

  it('exam_attempt_save: граница окна сессии — при now = старт + длительность отклоняется, на секунду раньше принимается', async () => {
    // now() в транзакции неподвижен, поэтому конец окна выставляем ровно в now()
    const atEnd = await withAttempt((q, a) => save(q, a.id, 'q1', 'x'), "now() - interval '30 minutes'");
    const secondBefore = await withAttempt((q, a) => save(q, a.id, 'q1', 'x'), "now() - interval '30 minutes' + interval '1 second'");
    expect(atEnd).toBe(false);
    expect(secondBefore).toBe(true);
  });

  it('exam_session_start и exam_attempt_set_variant недоступны без входа', async () => {
    const id = '00000000-0000-0000-0000-000000000000';
    const anon = await as(db.admin, null, async (q) => [
      await rejected(q, "select public.exam_session_start('AAAAAA', 30)"),
      await rejected(q, 'select public.exam_attempt_set_variant($1, $1)', [id]),
    ]);
    for (const e of anon) expect(e).toMatch(/permission denied/);
  });

  it('exam_attempt_save и exam_attempt_close доступны только сервисному ключу', async () => {
    const id = '00000000-0000-0000-0000-000000000000';
    const call = async (q: Q) => [
      await rejected(q, "select public.exam_attempt_save($1, 'q', '\"x\"'::jsonb)", [id]),
      await rejected(q, 'select public.exam_attempt_close($1)', [id]),
    ];
    const teacher = await as(db.admin, s.users.teacher, call);
    const anon = await as(db.admin, null, call);
    const service = await as(db.admin, null, async (q) => { await q('reset role'); await q('set local role service_role'); return call(q); });
    for (const e of [...teacher, ...anon]) expect(e).toMatch(/permission denied/);
    expect(service).toEqual([null, null]);
  });
});

describe('лимиты генерации', () => {
  it('преподаватель упирается в дневной лимит, админ — нет', async () => {
    const perDay = (await db.admin.query('select per_day from public.generation_settings')).rows[0].per_day as number;
    const run = (userId: string) => as(db.admin, userId, async (q) => {
      // Пауза между генерациями не должна мешать проверке дневного лимита
      await q('reset role');
      await q('update public.generation_settings set cooldown_seconds = 0');
      await q('set local role authenticated');
      let err: string | null = null;
      for (let i = 0; i < perDay + 1 && !err; i++) {
        err = await rejected(q, 'select public.save_ticket_batch($1::jsonb, $2::jsonb)', emptyBatch(`Набор ${i}`, s.subjects.chem));
      }
      return err;
    });
    expect(await run(s.users.teacher)).not.toBeNull();
    expect(await run(s.users.admin)).toBeNull();
  });
});

describe('служебные таблицы', () => {
  it('журнал ошибок интерфейса читает только главный админ', async () => {
    const count = (userId: string) => as(db.admin, userId, async (q) => {
      await q("select public.report_client_error('проба')");
      return (await q('select id from public.client_errors')).length;
    });
    expect(await count(s.users.admin)).toBe(0);
    expect(await count(s.users.owner)).toBe(1);
  });
  it('журнал ошибок хранит записи 400 дней (нужно годовой сводке) и сохраняет лимит на отправителя', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => {
      await q('reset role');
      await q(`insert into public.client_errors (created_at, user_id, message) values
        (now() - interval '100 days', null, 'сто дней назад'), (now() - interval '500 days', null, 'полтора года назад')`);
      await switchUser(q, s.users.teacher);
      for (let i = 0; i < 15; i++) await q('select public.report_client_error($1)', [`ошибка ${i}`]);
      await q('reset role');
      const old = (await q("select message from public.client_errors where message like '%назад' order by message")).map((r) => r.message);
      const mine = (await q("select count(*)::int as n from public.client_errors where user_id = $1", [s.users.teacher]))[0].n;
      return { old, mine };
    });
    expect(res.old).toEqual(['сто дней назад']);
    expect(res.mine).toBe(10); // не больше 10 записей в минуту от одного отправителя
  });
  it('журнал аудита преподавателю не виден и из приложения не пополняется', async () => {
    const res = await as(db.admin, s.users.teacher, async (q) => ({
      insertErr: await rejected(q, "insert into public.audit_logs (user_id, action, entity_type) values ($1, 'x', 'y')", [s.users.teacher]),
      rows: (await q('select id from public.audit_logs')).length,
    }));
    expect(res.insertErr).not.toBeNull();
    expect(res.rows).toBe(0);
  });
  it('журнал отката массовых правок закрыт для всех ролей приложения, даже для главного админа', async () => {
    for (const userId of [s.users.owner, s.users.teacher, null]) {
      const err = await as(db.admin, userId, (q) => rejected(q, 'select * from public.bulk_change_backups limit 1'));
      expect(err).toMatch(/permission denied/);
    }
  });
  it('без входа закрыты профили, наборы билетов и служебные таблицы', async () => {
    for (const table of ['profiles', 'ticket_batches', 'user_subjects', 'audit_logs', 'telegram_links']) {
      const err = await as(db.admin, null, (q) => rejected(q, `select * from public.${table} limit 1`));
      expect(err, table).toMatch(/permission denied/);
    }
  });
});

describe('ускорение (perf_round1.sql)', () => {
  /** Вопрос, созданный в обход RLS (перед вызовом — reset role) */
  const addQuestion = async (q: Q, key: 'chem' | 'law', type: string, extra: { answer?: number; deleted?: boolean } = {}) =>
    (await q(
      `insert into public.questions (subject_id, chapter_id, topic_id, type, content, is_deleted, created_by, version, correct_numeric_answer)
       values ($1, $2, $3, $4, 'проверка', $5, $6, 1, $7) returning id`,
      [s.subjects[key], s.chapters[key], s.topics[key], type, extra.deleted ?? false, s.users.owner, extra.answer ?? null],
    ))[0].id as string;
  const addOptions = (q: Q, qid: string, correct: boolean[]) =>
    q(`insert into public.question_options (question_id, text, is_correct, order_index)
       select $1, 'v' || i, c, i from unnest($2::boolean[]) with ordinality as t(c, i)`, [qid, correct]);
  /** Соответствие: left левых, right правых; linked — сколько левых получают правильный ответ */
  const addMatching = async (q: Q, qid: string, left: number, right: number, linked: number) => {
    const rights = await q(
      `insert into public.matching_items (question_id, side, text, order_index)
       select $1, 'right', 'r' || i, i from generate_series(1, $2::int) i returning id`, [qid, right]);
    for (let i = 1; i <= left; i++) {
      await q(`insert into public.matching_items (question_id, side, text, order_index, correct_match_id) values ($1, 'left', $2, $3, $4)`,
        [qid, `l${i}`, i, i <= linked ? rights[(i - 1) % rights.length].id : null]);
    }
  };
  const withIssue = async (q: Q, issue: string, subjectId: string | null = null) =>
    ids(await q('select id from public.questions_with_issue($1, $2)', [issue, subjectId]));

  it('questions_with_issue находит вопросы без ответа и не по стандарту', async () => {
    const res = await as(db.admin, s.users.admin, async (q) => {
      await q('reset role');
      const made = {
        threeOptions: await addQuestion(q, 'chem', 'test'),
        twoCorrect: await addQuestion(q, 'chem', 'test'),
        noCorrect: await addQuestion(q, 'chem', 'test'),
        noOptions: await addQuestion(q, 'chem', 'test'),
        openEmpty: await addQuestion(q, 'chem', 'open'),
        openOk: await addQuestion(q, 'chem', 'open', { answer: 12 }),
        matchOk: await addQuestion(q, 'chem', 'matching'),
        matchUnlinked: await addQuestion(q, 'chem', 'matching'),
        matchThreeLeft: await addQuestion(q, 'chem', 'matching'),
        matchFourRight: await addQuestion(q, 'chem', 'matching'),
        deletedBroken: await addQuestion(q, 'chem', 'test', { deleted: true }),
      };
      await addOptions(q, made.threeOptions, [true, false, false]);
      await addOptions(q, made.twoCorrect, [true, true, false, false]);
      await addOptions(q, made.noCorrect, [false, false, false, false]);
      await addMatching(q, made.matchOk, 4, 5, 4);
      await addMatching(q, made.matchUnlinked, 4, 5, 3);
      await addMatching(q, made.matchThreeLeft, 3, 5, 3);
      await addMatching(q, made.matchFourRight, 4, 4, 4);
      await switchUser(q, s.users.admin);
      return { made, any: await withIssue(q, 'any'), noAnswer: await withIssue(q, 'no_answer'), count: await withIssue(q, 'count') };
    });
    const m = res.made;
    expect(res.any).toEqual([m.threeOptions, m.twoCorrect, m.noCorrect, m.noOptions, m.openEmpty, m.matchUnlinked, m.matchThreeLeft, m.matchFourRight].sort());
    expect(res.noAnswer).toEqual([m.noCorrect, m.noOptions, m.openEmpty, m.matchUnlinked].sort());
    expect(res.count).toEqual([m.threeOptions, m.noOptions, m.matchThreeLeft, m.matchFourRight].sort());
  });
  it('questions_with_issue показывает только доступные вопросы и умеет отбирать по предмету', async () => {
    const res = await as(db.admin, s.users.admin, async (q) => {
      await q('reset role');
      const chem = await addQuestion(q, 'chem', 'open');
      const law = await addQuestion(q, 'law', 'open');
      await switchUser(q, s.users.admin);
      const admin = await withIssue(q, 'any');
      const adminLaw = await withIssue(q, 'any', s.subjects.law);
      await switchUser(q, s.users.subjTeacher);
      const subjTeacher = await withIssue(q, 'any');
      return { chem, law, admin, adminLaw, subjTeacher };
    });
    expect(res.admin).toEqual([res.chem, res.law].sort());
    expect(res.adminLaw).toEqual([res.law]);
    expect(res.subjTeacher).toEqual([res.chem]);
  });
  it('questions_linking_to: кто ссылается на вопрос — только видимые и неудалённые', async () => {
    const res = await as(db.admin, s.users.admin, async (q) => {
      await q('reset role');
      const made = {
        chem: await addQuestion(q, 'chem', 'open', { answer: 1 }),
        law: await addQuestion(q, 'law', 'open', { answer: 1 }),
        deleted: await addQuestion(q, 'chem', 'open', { answer: 1, deleted: true }),
        elsewhere: await addQuestion(q, 'chem', 'open', { answer: 1 }),
      };
      await q('update public.questions set linked_ids = $2::uuid[] where id = any($1::uuid[])', [[made.chem, made.law, made.deleted], [s.questions.chem]]);
      await q('update public.questions set linked_ids = $2::uuid[] where id = $1', [made.elsewhere, [s.questions.law]]);
      const find = async (userId: string) => {
        await switchUser(q, userId);
        return ids(await q('select id from public.questions_linking_to($1::uuid[])', [[s.questions.chem]]));
      };
      return { made, admin: await find(s.users.admin), subjTeacher: await find(s.users.subjTeacher), teacher: await find(s.users.teacher) };
    });
    expect(res.admin).toEqual([res.made.chem, res.made.law].sort());
    expect(res.teacher).toEqual([res.made.chem, res.made.law].sort());
    expect(res.subjTeacher).toEqual([res.made.chem]);
    const anon = await as(db.admin, null, (q) => rejected(q, 'select id from public.questions_linking_to($1::uuid[])', [[s.questions.chem]]));
    expect(anon).toMatch(/permission denied/);
  });
  it('билеты и вопросы набора видны автору и главному админу, но не другим', async () => {
    const seen = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const seenBy = async (userId: string) => {
        await switchUser(q, userId);
        const tickets = (await q('select id from public.tickets where batch_id = $1', [r.batch.id])).length;
        const questions = (await q('select tq.id from public.ticket_questions tq where tq.ticket_id = any($1::uuid[])', [r.tickets.map((t: any) => t.id)])).length;
        return [tickets, questions];
      };
      return {
        author: await seenBy(s.users.teacher),
        owner: await seenBy(s.users.owner),
        admin: await seenBy(s.users.admin),
        other: await seenBy(s.users.subjTeacher),
      };
    });
    expect(seen).toEqual({ author: [1, 1], owner: [1, 1], admin: [0, 0], other: [0, 0] });
  });
  it('версии «Что нового»: пишет только главный админ, читатель видит пункты своего уровня', async () => {
    const res = await as(db.admin, s.users.owner, async (q) => {
      const rel = async (version: string, items: Array<[number, string]>) => {
        const id = (await q('insert into public.site_releases (version, title) values ($1, $1) returning id', [version]))[0].id as string;
        for (const [rank, scope] of items) {
          await q("insert into public.site_release_items (release_id, kind, text, min_rank, scope) values ($1, 'new', 'пункт', $2, $3)", [id, rank, scope]);
        }
        return id;
      };
      const forAll = await rel('9.0.1', [[1, 'site'], [3, 'site']]);
      const forAdmins = await rel('9.0.2', [[3, 'site']]);
      const gameOnly = await rel('9.0.3', [[1, 'game']]);
      const mine = [forAll, forAdmins, gameOnly];
      const visible = async () => ids(await q('select id from public.site_releases where id = any($1::uuid[])', [mine]));
      const unread = async () => ids(await q('select id from public.unread_site_releases() where id = any($1::uuid[])', [mine]));
      const owner = { visible: await visible(), unread: await unread() };
      await switchUser(q, s.users.admin);
      const adminInsert = await rejected(q, "insert into public.site_releases (version, title) values ('9.9.9', 'x')");
      const adminItem = await rejected(q, "insert into public.site_release_items (release_id, kind, text) values ($1, 'new', 'x')", [forAll]);
      const adminDeleted = (await q('delete from public.site_releases where id = $1 returning id', [forAll])).length;
      await switchUser(q, s.users.teacher);
      const teacher = { visible: await visible(), unread: await unread() };
      const teacherItems = (await q('select id from public.site_release_items where release_id = $1', [forAll])).length;
      await q('insert into public.site_release_reads (user_id, release_id) values ($1, $2)', [s.users.teacher, forAll]);
      const teacherAfterRead = await unread();
      return { forAll, forAdmins, gameOnly, owner, adminInsert, adminItem, adminDeleted, teacher, teacherItems, teacherAfterRead };
    });
    expect(res.owner.visible).toEqual([res.forAll, res.forAdmins, res.gameOnly].sort());
    expect(res.owner.unread).toEqual([res.forAll, res.forAdmins].sort());
    expect(res.adminInsert).toMatch(/row-level security/);
    expect(res.adminItem).toMatch(/row-level security/);
    expect(res.adminDeleted).toBe(0);
    expect(res.teacher.visible).toEqual([res.forAll, res.gameOnly].sort());
    expect(res.teacher.unread).toEqual([res.forAll]);
    expect(res.teacherItems).toBe(1);
    expect(res.teacherAfterRead).toEqual([]);
  });
});

describe('подсказки «А вы знали?» (site_tips.sql)', () => {
  // Подсказки теста — «из будущего», чтобы быть новее подсказок, которые заполняет сам site_tips.sql
  const addTip = (q: Q, version: string, text: string, rank = 1, at = '2030-01-01') =>
    q("select public.add_site_tip($1, $2, 'nav-exams', 'exams', $3::smallint, $4::timestamptz) as id", [version, text, rank, at]).then((r) => r[0].id as string);
  const pending = async (q: Q, mine: string[]) =>
    (await q('select id from public.next_site_tips()')).map((r) => r.id as string).filter((id) => mine.includes(id));

  it('видны по уровню, самая новая — первой; после показа — следующая', async () => {
    const res = await as(db.admin, s.users.owner, async (q) => {
      const older = await addTip(q, '9.1.0', 'старая', 1, '2030-01-01');
      const newer = await addTip(q, '9.1.1', 'новая', 1, '2030-02-01');
      const forAdmins = await addTip(q, '9.1.2', 'для админов', 3, '2030-03-01');
      const again = await addTip(q, '9.1.1', 'новая', 1, '2030-02-01');
      const mine = [older, newer, forAdmins];
      const owner = await pending(q, mine);
      await switchUser(q, s.users.teacher);
      const teacher = await pending(q, mine);
      const teacherDirect = ids(await q('select id from public.site_tips where id = any($1::uuid[])', [mine]));
      await q('insert into public.site_tip_seen (user_id, tip_id) values ($1, $2)', [s.users.teacher, newer]);
      const teacherAfter = await pending(q, mine);
      const teacherSeen = (await q('select tip_id from public.site_tip_seen')).length;
      await switchUser(q, s.users.admin);
      const adminSeesOthers = (await q('select tip_id from public.site_tip_seen')).length;
      const adminFakeSeen = await rejected(q, 'insert into public.site_tip_seen (user_id, tip_id) values ($1, $2)', [s.users.teacher, older]);
      const admin = await pending(q, mine);
      return { older, newer, forAdmins, again, owner, teacher, teacherDirect, teacherAfter, teacherSeen, adminSeesOthers, adminFakeSeen, admin };
    });
    expect(res.again).toBe(res.newer);
    expect(res.owner).toEqual([res.forAdmins, res.newer, res.older]);
    expect(res.teacher).toEqual([res.newer, res.older]);
    expect(res.teacherDirect).toEqual([res.newer, res.older].sort());
    expect(res.teacherAfter).toEqual([res.older]);
    expect(res.teacherSeen).toBe(1);
    expect(res.adminSeesOthers).toBe(0);
    expect(res.adminFakeSeen).toMatch(/row-level security/);
    expect(res.admin).toEqual([res.forAdmins, res.newer, res.older]);
  });

  it('пока окно «Что нового» этой версии не закрыто, её подсказок нет', async () => {
    const res = await as(db.admin, s.users.owner, async (q) => {
      const rel = (await q("select public.add_site_release('9.2.0', 'x', $1::jsonb) as id", [JSON.stringify([{ kind: 'new', text: 'пункт', min_rank: 1 }])]))[0].id as string;
      // Версия, пункты которой учителю не видны: её окно ему не покажут, подсказка ждать не должна
      await q("select public.add_site_release('9.2.1', 'x', $1::jsonb)", [JSON.stringify([{ kind: 'new', text: 'для админов', min_rank: 3 }])]);
      const blocked = await addTip(q, '9.2.0', 'подсказка новой версии', 1, '2030-05-01');
      const hiddenRelease = await addTip(q, '9.2.1', 'подсказка к чужой версии', 1, '2030-04-01');
      const mine = [blocked, hiddenRelease];
      await switchUser(q, s.users.teacher);
      const before = await pending(q, mine);
      await q('insert into public.site_release_reads (user_id, release_id) values ($1, $2)', [s.users.teacher, rel]);
      const after = await pending(q, mine);
      return { blocked, hiddenRelease, before, after };
    });
    expect(res.before).toEqual([res.hiddenRelease]);
    expect(res.after).toEqual([res.blocked, res.hiddenRelease]);
  });

  it('писать подсказки можно только через add_site_tip главного админа', async () => {
    const res = await as(db.admin, s.users.owner, async (q) => {
      const ownerInsert = await rejected(q, "insert into public.site_tips (version, text, target) values ('9.3.0', 'x', 'nav-exams')");
      await switchUser(q, s.users.admin);
      const adminInsert = await rejected(q, "insert into public.site_tips (version, text, target) values ('9.3.0', 'x', 'nav-exams')");
      const adminAdd = await rejected(q, "select public.add_site_tip('9.3.0', 'x', 'nav-exams')");
      await switchUser(q, s.users.teacher);
      const teacherAdd = await rejected(q, "select public.add_site_tip('9.3.0', 'x', 'nav-exams')");
      const teacherDelete = await rejected(q, 'delete from public.site_tips');
      return { ownerInsert, adminInsert, adminAdd, teacherAdd, teacherDelete };
    });
    expect(res.ownerInsert).toMatch(/permission denied|row-level security/);
    expect(res.adminInsert).toMatch(/permission denied|row-level security/);
    expect(res.adminAdd).toMatch(/главный админ/);
    expect(res.teacherAdd).toMatch(/главный админ/);
    expect(res.teacherDelete).toMatch(/permission denied/);
  });

  it('гость не вызывает next_site_tips', async () => {
    const err = await as(db.admin, null, (q) => rejected(q, 'select * from public.next_site_tips()'));
    expect(err).toMatch(/permission denied/);
  });

  describe('автоочистка забытых наборов', () => {
    const old = (q: Q, id: string, usedDaysAgo: number) =>
      q(`update public.ticket_batches set created_at = now() - interval '20 days', last_used_at = now() - make_interval(days => $2) where id = $1`, [id, usedDaysAgo]);
    const left = async (q: Q, idList: string[]) =>
      (await q('select id from public.ticket_batches where id = any($1::uuid[])', [idList])).map((r) => r.id).sort();

    it('удаляет только старые, не использованные, без запусков классу, проверок работ и кластера', async () => {
      const res = await as(db.admin, s.users.owner, async (q) => {
        const forgotten = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        const fresh = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        const usedLately = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        const withExam = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        const withCheck = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        await q('select * from public.exam_link_create($1)', [withExam]);
        const cluster = (await saveBatch(q, s.subjects.chem, s.questions.chem, { source: 'cluster' })).batch.id;
        await q('reset role');
        await q('insert into public.omr_checks (user_id, batch_id, ticket_number, layout, score, max_score, details) values ($1, $2, 1, $3, 1, 1, $4::jsonb)',
          [s.users.owner, withCheck, 'chemphys-12', '{}']);
        await old(q, forgotten, 16);
        await old(q, usedLately, 3);
        await old(q, withExam, 16);
        await old(q, withCheck, 16);
        await old(q, cluster, 16);
        await q("update public.ticket_batches set created_at = now() - interval '2 days' where id = $1", [fresh]);
        const all = [forgotten, fresh, usedLately, withExam, withCheck, cluster];
        const dry = (await q('select id from public.stale_ticket_batches(15)')).map((r) => r.id);
        const deleted = (await q('select public.cleanup_stale_ticket_batches(15, 200) as n'))[0].n;
        const rows = (await q("select count(*)::int as n from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = $1", [forgotten]))[0].n;
        const audit = (await q("select details from public.audit_logs where action = 'stale_batches_cleanup'"))[0]?.details;
        return { forgotten, dry, deleted, kept: await left(q, all), all, rows, audit };
      });
      expect(res.dry).toEqual([res.forgotten]);
      expect(res.deleted).toBe(1);
      expect(res.kept).toEqual(res.all.filter((id) => id !== res.forgotten).sort());
      expect(res.rows).toBe(0);
      expect(res.audit).toMatchObject({ deleted_batches: 1, days: 15 });
    });

    it('срок меньше 15 дней не принимает и обычным пользователям не доступна', async () => {
      const res = await as(db.admin, s.users.owner, async (q) => {
        const owner = await rejected(q, 'select public.cleanup_stale_ticket_batches(15, 200)');
        await q('reset role');
        const days = await rejected(q, 'select public.cleanup_stale_ticket_batches(14, 200)');
        return { owner, days };
      });
      expect(res.owner).toMatch(/permission denied/);
      expect(res.days).toMatch(/15 дней/);
    });

    it('touch_ticket_batch: автор и главный админ отмечают набор, другой преподаватель — нет, чаще раза в час — нет', async () => {
      const res = await as(db.admin, s.users.teacher, async (q) => {
        const id = (await saveBatch(q, s.subjects.chem, s.questions.chem)).batch.id;
        const used = async () => {
          await q('reset role');
          const v = (await q("select extract(epoch from now() - last_used_at)::int as age_s from public.ticket_batches where id = $1", [id]))[0].age_s;
          return v;
        };
        const setAge = async (d: number) => { await q('reset role'); await q('update public.ticket_batches set last_used_at = now() - make_interval(days => $2) where id = $1', [id, d]); };
        await setAge(10);
        await switchUser(q, s.users.admin);
        await q('select public.touch_ticket_batch($1)', [id]);
        const byForeign = await used();
        await switchUser(q, s.users.teacher);
        await q('select public.touch_ticket_batch($1)', [id]);
        const byAuthor = await used();
        await setAge(0);
        await q("update public.ticket_batches set last_used_at = now() - interval '10 minutes' where id = $1", [id]);
        await switchUser(q, s.users.teacher);
        await q('select public.touch_ticket_batch($1)', [id]);
        const throttled = await used();
        await setAge(10);
        await switchUser(q, s.users.owner);
        await q('select public.touch_ticket_batch($1)', [id]);
        const byOwner = await used();
        return { byForeign, byAuthor, throttled, byOwner };
      });
      expect(res.byForeign).toBeGreaterThan(9 * 86400);
      expect(res.byAuthor).toBeLessThan(60);
      expect(res.throttled).toBeGreaterThanOrEqual(600);
      expect(res.byOwner).toBeLessThan(60);
    });
  });
});

describe('ежедневные тесты', () => {
  it('таблицы ежедневных тестов закрыты для входа с сайта', async () => {
    for (const user of [s.users.admin, s.users.teacher]) {
      for (const table of ['daily_tests', 'daily_test_items']) {
        const err = await as(db.admin, user, (q) => rejected(q, `select * from public.${table}`));
        expect(err).toMatch(/permission denied/);
      }
    }
  });
  it('у omr_checks есть колонки ежедневного теста', async () => {
    const rows = await db.admin.query(
      "select column_name from information_schema.columns where table_name = 'omr_checks' and column_name in ('daily_test_id', 'daily_session')");
    expect(rows.rows).toHaveLength(2);
  });
  it('состав и вариант проверяются базой', async () => {
    const res = await as(db.admin, s.users.admin, async (q) => {
      await q('reset role');
      const bad = await rejected(q,
        `insert into public.daily_tests (subject_id, group_kind, section, title, comp)
         values ($1, 'other', 'Раздел', 'Тест', '{}'::jsonb)`, [s.subjects.chem]);
      const t = (await q(
        `insert into public.daily_tests (subject_id, group_kind, section, title, comp)
         values ($1, 'standard', 'Раздел', 'Тест', '{}'::jsonb) returning id`, [s.subjects.chem]))[0].id;
      const badVariant = await rejected(q,
        `insert into public.daily_test_items (test_id, variant, position, snapshot) values ($1, 5, 1, '{}'::jsonb)`, [t]);
      return { bad, badVariant };
    });
    expect(res.bad).toMatch(/check constraint/);
    expect(res.badVariant).toMatch(/check constraint/);
  });
});

describe('сообщения об ошибках в вопросах', () => {
  it('пишут видящие вопрос, читают и закрывают те, кто правит предмет', async () => {
    const r = await as(db.admin, s.users.subjTeacher, async (q) => {
      const report = async (userId: string, qid: string, msg: string) => {
        await switchUser(q, userId);
        return (await q('select public.report_question($1, $2, $3) as id', [qid, msg, 'bank']))[0].id as string;
      };
      const seen = async (userId: string) => {
        await switchUser(q, userId);
        return (await q('select question_id from public.question_reports')).map((x) => x.question_id).sort();
      };
      const chem = await report(s.users.subjTeacher, s.questions.chem, 'Неверный ключ ответа');
      const hidden = await rejected(q, 'select public.report_question($1, $2)', [s.questions.law, 'Ошибка в условии']);
      const first = await report(s.users.teacher, s.questions.law, 'Первое');
      const again = await report(s.users.teacher, s.questions.law, 'Второе');
      const direct = await rejected(q, `insert into public.question_reports (question_id, source, message) values ($1, 'bank', 'Текст')`, [s.questions.chem]);
      const bySubjAdmin = await seen(s.users.subjAdmin);
      const byAdmin = await seen(s.users.admin);
      const byTeacher = await seen(s.users.teacher);
      await switchUser(q, s.users.subjAdmin);
      const foreignResolve = await rejected(q, 'select public.resolve_question_report($1, $2)', [first, 'fixed']);
      await q('select public.resolve_question_report($1, $2)', [chem, 'fixed']);
      await q('reset role');
      const rows = await q('select id, message, status, resolved_by from public.question_reports order by created_at');
      return { chem, hidden, first, again, direct, bySubjAdmin, byAdmin, byTeacher, foreignResolve, rows };
    });
    expect(r.hidden).toMatch(/Вопрос не найден/);
    expect(r.again).toBe(r.first);
    expect(r.rows.find((x: any) => x.id === r.first).message).toMatch(/Первое[\s\S]*Второе/);
    expect(r.direct).toMatch(/permission denied/);
    expect(r.bySubjAdmin).toEqual([s.questions.chem]);
    expect(r.byAdmin).toEqual([s.questions.chem, s.questions.law].sort());
    expect(r.byTeacher).toEqual([]);
    expect(r.foreignResolve).toMatch(/не найдено/);
    const chem = r.rows.find((x: any) => x.id === r.chem);
    expect(chem.status).toBe('fixed');
    expect(chem.resolved_by).toBe(s.users.subjAdmin);
  });
});

describe('поделиться набором (копия коллеге)', () => {
  it('копия у получателя, лимиты его не тратятся, чужим и не тем — нельзя', async () => {
    const r = await as(db.admin, s.users.teacher, async (q) => {
      await q('reset role');
      await q('update public.generation_settings set cooldown_seconds = 0');
      await q('set local role authenticated');
      const own = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const targets = (await q('select id from public.share_targets($1)', [own.batch.id])).map((x) => x.id).sort();
      const usageBefore = (await db.admin.query('select count(*)::int n from public.generation_usage')).rows[0].n;
      const sent = (await q('select public.share_ticket_batch($1, $2::uuid[]) as n', [own.batch.id, [s.users.subjTeacher]]))[0].n;
      const again = (await q('select public.share_ticket_batch($1, $2::uuid[]) as n', [own.batch.id, [s.users.subjTeacher]]))[0].n;
      const usageAfter = (await db.admin.query('select count(*)::int n from public.generation_usage')).rows[0].n;
      // получатель видит копию с теми же вопросами
      await switchUser(q, s.users.subjTeacher);
      const copies = await q(`select b.id, b.generation_params->>'shared_from' as src, b.created_by,
        (select count(*)::int from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = b.id) as nq
        from public.ticket_batches b where b.generation_params->>'shared_from' is not null`);
      // чужой набор — нельзя
      const foreign = await rejected(q, 'select public.share_ticket_batch($1, $2::uuid[])', [own.batch.id, [s.users.admin]]);
      // предмет «Право» преподавателю по химии отправить нельзя
      await switchUser(q, s.users.teacher);
      const lawBatch = await saveBatch(q, s.subjects.law, s.questions.law);
      const lawTargets = (await q('select id from public.share_targets($1)', [lawBatch.batch.id])).map((x) => x.id);
      const wrongSubject = await rejected(q, 'select public.share_ticket_batch($1, $2::uuid[])', [lawBatch.batch.id, [s.users.subjTeacher]]);
      return { targets, sent, again, usageBefore, usageAfter, copies, ownId: own.batch.id, foreign, lawTargets, wrongSubject };
    });
    expect(r.targets).toContain(s.users.subjTeacher);
    expect(r.targets).not.toContain(s.users.teacher);
    expect(r.sent).toBe(1);
    expect(r.again).toBe(0);
    expect(r.usageAfter).toBe(r.usageBefore);
    expect(r.copies).toHaveLength(1);
    expect(r.copies[0]).toMatchObject({ src: r.ownId, created_by: s.users.subjTeacher, nq: 1 });
    expect(r.foreign).toMatch(/Набор не найден/);
    expect(r.lawTargets).not.toContain(s.users.subjTeacher);
    expect(r.wrongSubject).toMatch(/нельзя/);
  });
});

describe('проверка безопасности 7.12.2026 (security_round6.sql)', () => {
  const tqOf = async (q: Q, batchId: string) =>
    (await q('select tq.id from public.ticket_questions tq join public.tickets t on t.id = tq.ticket_id where t.batch_id = $1', [batchId]))[0].id;

  it('update_batch_questions: удалённый вопрос в набор не подставить даже админу по предметам', async () => {
    const err = await as(db.admin, s.users.subjAdmin, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem);
      const tq = await tqOf(q, r.batch.id);
      return rejected(q, 'select public.update_batch_questions($1, $2::jsonb)', [
        r.batch.id, JSON.stringify([{ ticket_question_id: tq, question_id: s.questions.chemDeleted, question_snapshot: snapshot(s.questions.chemDeleted) }]),
      ]);
    });
    expect(err).toMatch(/Вопрос недоступен/);
  });

  it('update_batch_questions: служебные поля «Поделиться» и источник через p_params не подделать', async () => {
    const params = await as(db.admin, s.users.teacher, async (q) => {
      const r = await saveBatch(q, s.subjects.chem, s.questions.chem, { source: 'site', ticket_count: 1 });
      await q('select public.update_batch_questions($1, $2::jsonb, $3::jsonb)', [
        r.batch.id, '[]', JSON.stringify({ source: 'telegram', ticket_count: 2, shared_from: s.questions.law, shared_by_name: 'Директор' }),
      ]);
      return (await q('select generation_params from public.ticket_batches where id = $1', [r.batch.id]))[0].generation_params;
    });
    expect(params.ticket_count).toBe(2);
    expect(params.source).toBe('site');
    expect(params).not.toHaveProperty('shared_from');
    expect(params).not.toHaveProperty('shared_by_name');
  });

  it('журнал ошибок: у анонимов свой потолок, вошедшие пишут дальше', async () => {
    const r = await as(db.admin, null, async (q) => {
      await q('reset role');
      await q(`insert into public.client_errors (user_id, message, created_at)
               select null, 'спам', now() - interval '1 hour' from generate_series(1, 2000)`);
      await q('set local role anon');
      await q("select public.report_client_error('аноним после потолка')");
      await switchUser(q, s.users.teacher);
      await q("select public.report_client_error('ошибка преподавателя')");
      await q('reset role');
      return (await q("select message from public.client_errors where message <> 'спам'")).map((x) => x.message);
    });
    expect(r).toEqual(['ошибка преподавателя']);
  });

  it('функции ведущего «Своей игры» анониму недоступны', async () => {
    const fns = ['game_create()', 'game_buzz_drop(text, int)', 'game_buzz_clear(text)', 'game_rename(text, int, text)',
      'game_remove_team(text, int)', 'game_bids_get(text)', 'game_team_pins(text)'];
    const rows = (await db.admin.query(
      `select f, has_function_privilege('anon', ('public.' || f)::regprocedure, 'execute') as anon,
              has_function_privilege('authenticated', ('public.' || f)::regprocedure, 'execute') as auth
         from unnest($1::text[]) f`, [fns])).rows;
    expect(rows.filter((x: any) => x.anon).map((x: any) => x.f)).toEqual([]);
    expect(rows.every((x: any) => x.auth)).toBe(true);
  });
});

describe('занятия «Приём пациента»: баллы ординатора (clinic_class_v4.sql, clinic_class_v5.sql, clinic_report_lock.sql)', () => {
  /** Запросы от имени Edge Function clinic-report (сервисный ключ) */
  const asService = async (q: Q) => {
    await q('reset role');
    await q("select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
    await q('set local role service_role');
  };
  const asAnon = async (q: Q) => {
    await q('reset role');
    await q("select set_config('request.jwt.claims', '', true)");
    await q('set local role anon');
  };
  /**
   * Учитель (админ) создаёт занятие, ординатор входит анонимно, результат записывает функция clinic-report
   * (clinic_report_verified сервисным ключом, баллы уже пересчитаны по журналу); всё в одной транзакции
   */
  const inClass = <T>(modes: string[], fn: (q: Q, rep: (key: string | null, pts: number, hard?: boolean) => Promise<any>, code: string, me: any) => Promise<T>) =>
    as(db.admin, s.users.admin, async (q) => {
      const code = (await q('select public.clinic_create($1, $2::text[], $3::text[]) as c', ['Занятие', ['hp', 'graves'], modes]))[0].c;
      await asAnon(q);
      const me = (await q("select public.clinic_join($1, 'Ординатор') as r", [code]))[0].r;
      const rep = async (key: string | null, pts: number, hard = false) => {
        await asService(q);
        return (await q('select public.clinic_report_verified($1, $2, $3, $4, $5, $6) as r', [code, me.n, me.secret, key, pts, hard]))[0].r;
      };
      return fn(q, rep, code, me);
    });
  const limit = async (key: string) => (await db.admin.query('select max_pts, min_pts from public.clinic_case_limits where key = $1', [key])).rows[0];

  it('пределы есть у каждого случая из cases.json', async () => {
    const cases = JSON.parse(fs.readFileSync(new URL('../public/games/priem-patsienta/cases.json', import.meta.url), 'utf8')).cases.map((c: any) => c.key);
    const have = (await db.admin.query('select key from public.clinic_case_limits')).rows.map((r: any) => r.key);
    expect(cases.filter((k: string) => !have.includes(k))).toEqual([]);
  });

  it('записать баллы может только сервисный ключ: анониму и вошедшим clinic_report_verified и старый clinic_report закрыты', async () => {
    const rows = (await db.admin.query(
      `select r, has_function_privilege(r, 'public.clinic_report_verified(text, int, text, text, int, boolean)', 'execute') v,
              has_function_privilege(r, 'public.clinic_report(text, int, text, text, int)', 'execute') o
         from unnest(array['anon', 'authenticated', 'service_role']) r`)).rows;
    expect(rows).toEqual([
      { r: 'anon', v: false, o: false },
      { r: 'authenticated', v: false, o: false },
      { r: 'service_role', v: true, o: false },
    ]);
    const errs = await inClass(['norm'], async (q, _rep, code, me) => {
      await asAnon(q);
      const a = await rejected(q, 'select public.clinic_report_verified($1, $2, $3, $4, $5, $6)', [code, me.n, me.secret, 'hp', 100, false]);
      const b = await rejected(q, 'select public.clinic_report($1, $2, $3, $4, $5)', [code, me.n, me.secret, 'hp', 100]);
      await switchUser(q, s.users.owner);
      const c = await rejected(q, 'select public.clinic_report_verified($1, $2, $3, $4, $5, $6)', [code, me.n, me.secret, 'hp', 100, false]);
      // Даже сервисному ключу старая функция ничего не записывает
      await asService(q);
      const d = await rejected(q, 'select public.clinic_report($1, $2, $3, $4, $5)', [code, me.n, me.secret, 'hp', 100]);
      return [a, b, c, d];
    });
    expect(errs.slice(0, 3).every((e) => e && /permission denied/.test(e))).toBe(true);
    expect(errs[3]).toBeTruthy();
  });

  it('больше максимума случая не засчитать: в обычном режиме — максимум, в хардкоре — вдвое', async () => {
    const hp = await limit('hp');
    expect(hp.max_pts).toBeGreaterThan(0);
    expect(hp.max_pts).toBeLessThan(1000);
    const norm = await inClass(['norm', 'hard'], async (_q, rep) => (await rep('hp', 1000)).score);
    expect(norm).toBe(hp.max_pts);
    const hard = await inClass(['norm', 'hard'], async (_q, rep) => (await rep('hp', 1000, true)).score);
    expect(hard).toBe(2 * hp.max_pts);
  });

  it('режим проверяется по занятию: хардкор без разрешения учителя и обычный при «только хардкор» отклоняются', async () => {
    const errs = await inClass(['norm'], async (q, rep) => {
      await q('savepoint a');
      try { await rep('hp', 100, true); return null; } catch (e: any) { await q('rollback to savepoint a'); return String(e.message); }
    });
    expect(errs).toMatch(/Хардкор/);
    const errs2 = await inClass(['hard'], async (q, rep) => {
      await q('savepoint a');
      try { await rep('hp', 100, false); return null; } catch (e: any) { await q('rollback to savepoint a'); return String(e.message); }
    });
    expect(errs2).toMatch(/Обычный режим/);
  });

  it('меньше минимума тоже не записать, честные баллы проходят как есть', async () => {
    const g = await limit('graves');
    const r = await inClass(['norm'], async (_q, rep) => [(await rep('graves', -300)).score, (await rep('hp', 37)).score]);
    expect(r).toEqual([g.min_pts, g.min_pts + 37]);
  });

  it('случай не из занятия, неизвестный и пустой ключ отклоняются, неверный секрет — тоже', async () => {
    const errs = await inClass(['norm'], async (q, rep, code, me) => {
      const out: (string | null)[] = [];
      for (const k of ['storm', 'nope', null]) {
        await q('savepoint a');
        try { await rep(k, 10); out.push(null); await q('release savepoint a'); } catch (e: any) { out.push(String(e.message)); await q('rollback to savepoint a'); }
      }
      await asService(q);
      out.push(await rejected(q, 'select public.clinic_report_verified($1, $2, $3, $4, $5, $6)', [code, me.n, 'чужой', 'hp', 10, false]));
      return out;
    });
    expect(errs.slice(0, 3).every((e) => e && /нет в занятии/.test(e))).toBe(true);
    expect(errs[3]).toMatch(/Вход не подтверждён/);
  });

  it('учитель не создаст занятие с неизвестным случаем', async () => {
    const err = await as(db.admin, s.users.admin, (q) =>
      rejected(q, 'select public.clinic_create($1, $2::text[], $3::text[])', ['Занятие', ['hp', 'nope'], ['norm']]));
    expect(err).toMatch(/Неизвестный случай/);
  });

  it('повторный отчёт по тому же случаю баллы не меняет', async () => {
    const r = await inClass(['norm'], async (_q, rep) => [await rep('hp', 10), await rep('hp', 150)]);
    expect(r[0]).toMatchObject({ counted: true, score: 10 });
    expect(r[1]).toMatchObject({ counted: false, score: 10 });
  });

  it('после закрытия занятия баллы не принимаются', async () => {
    const r = await inClass(['norm'], async (q, rep, code) => {
      await switchUser(q, s.users.admin);
      await q('select public.clinic_close($1)', [code]);
      return rep('hp', 50);
    });
    expect(r).toMatchObject({ ok: false, reason: 'closed' });
  });

  it('пределы случаев анониму и вошедшим не видны и не меняются', async () => {
    const rows = (await db.admin.query(
      `select r, has_table_privilege(r, 'public.clinic_case_limits', 'select') s, has_table_privilege(r, 'public.clinic_case_limits', 'update') u
         from unnest(array['anon', 'authenticated']) r`)).rows;
    expect(rows.every((x: any) => !x.s && !x.u)).toBe(true);
  });
});

describe('«Своя игра»: список игр закрыт (game_v7.sql)', () => {
  const newGame = (q: Q) => q('select public.game_create() as c').then((r) => r[0].c as string);
  const asAnon = async (q: Q) => {
    await q('reset role');
    await q("select set_config('request.jwt.claims', '', true)");
    await q('set local role anon');
  };

  it('аноним не видит game_sessions: ни кодов, ни ведущего', async () => {
    const r = await as(db.admin, s.users.owner, async (q) => {
      const code = await newGame(q);
      await asAnon(q);
      return { code, err: await rejected(q, 'select code, host_id from public.game_sessions') };
    });
    expect(r.code).toMatch(/^[A-Z0-9]{5}$/);
    expect(r.err).toMatch(/permission denied/);
  });

  it('вошедший не ведущий не видит чужие игры, ведущий видит свои', async () => {
    const r = await as(db.admin, s.users.owner, async (q) => {
      const code = await newGame(q);
      const own = (await q('select code from public.game_sessions where host_id = $1', [s.users.owner])).map((x) => x.code);
      await switchUser(q, s.users.teacher);
      const other = await q('select code from public.game_sessions');
      return { code, own, other };
    });
    expect(r.own).toEqual([r.code]);
    expect(r.other).toEqual([]);
  });

  it('game_get по коду отдаёт игру без host_id; неизвестный код — null', async () => {
    const r = await as(db.admin, s.users.owner, async (q) => {
      const code = await newGame(q);
      await q(`update public.game_sessions set board = '{"round":"r1"}'::jsonb where code = $1`, [code]);
      await asAnon(q);
      const row = (await q('select public.game_get($1) as g', [` ${code.toLowerCase()} `]))[0].g;
      const miss = (await q("select public.game_get('ZZZZZ') as g"))[0].g;
      return { code, row, miss };
    });
    expect(r.row.code).toBe(r.code);
    expect(r.row.board).toEqual({ round: 'r1' });
    expect(r.row).not.toHaveProperty('host_id');
    expect(r.row).not.toHaveProperty('rt');
    expect(r.row.topic).toMatch(/^game:[0-9a-f]{32}$/);
    expect(r.miss).toBeNull();
  });

  it('изменения игры уходят в открытый Broadcast-канал игры без host_id', async () => {
    const r = await as(db.admin, s.users.owner, async (q) => {
      const code = await newGame(q);
      const topic = (await q('select public.game_get($1) as g', [code]))[0].g.topic;
      await q(`update public.game_sessions set board = '{"round":"r2"}'::jsonb where code = $1`, [code]);
      await asAnon(q);
      const join = (await q("select public.game_join($1, 'Альфа') as j", [code]))[0].j;
      await q('reset role');
      const msgs = await q('select event, payload, private from realtime.messages where topic = $1 order by id', [topic]);
      await q('delete from public.game_sessions where code = $1', [code]);
      const last = (await q('select event, payload from realtime.messages where topic = $1 order by id desc limit 1', [topic]))[0];
      return { join, msgs, last };
    });
    expect(r.msgs.length).toBe(2);
    expect(r.msgs.every((m: any) => m.event === 'row' && m.private === false)).toBe(true);
    expect(r.msgs[0].payload.board).toEqual({ round: 'r2' });
    expect(r.msgs[1].payload.teams).toEqual([{ n: r.join.n, name: 'Альфа' }]);
    expect(r.msgs.some((m: any) => 'host_id' in m.payload || 'rt' in m.payload)).toBe(false);
    expect(r.last.event).toBe('delete');
    expect(r.last.payload).toEqual({ code: r.msgs[0].payload.code });
  });
});
