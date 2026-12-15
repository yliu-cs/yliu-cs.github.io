// Run with node --test _analytics/counts.test.mjs (Node 22.13+).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { counts, report, localDay, csv } from './counts.js';

function database() {
  const sql = new DatabaseSync(':memory:');
  const schema = readFileSync(new URL('schema.sql', import.meta.url), 'utf8');
  sql.exec(schema);
  sql.exec(schema);
  return {
    prepare(text) {
      return { bind: (...args) => () => {
        const statement = sql.prepare(text.replaceAll(/\?(\d+)/g, ':p$1'));
        const rows = /:p\d/.test(statement.sourceSQL)
          ? statement.all(Object.fromEntries(args.map((v,i)=>['p'+(i+1),v]))) : statement.all(...args);
        return { results: rows.map(row => ({ ...row })) };
      }};
    },
    batch(items) {
      sql.exec('BEGIN');
      try {
        const results = items.map(run => run());
        sql.exec('COMMIT');
        return results;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    }
  };
}

test('repeat visits, multiple browsers and a timezone boundary', async () => {
  const db = database();
  const day = '2026-01-31';
  const now = Date.parse('2026-01-31T15:59:30Z');
  assert.equal(localDay(now, 'Asia/Shanghai'), day);
  assert.equal(localDay(now+30000, 'Asia/Shanghai'), '2026-02-01');
  assert.equal(localDay(now+30000, 'America/New_York'), day);
  assert.deepEqual(await counts(db, day, now), { today:0, total:0, todayUV:0, totalUV:0 });
  await counts(db, day, now, 'a');
  await counts(db, day, now+1000, 'b');
  assert.deepEqual(await counts(db, day, now+29999, 'a'), { today:2, total:2, todayUV:2, totalUV:2 });
  assert.deepEqual(await counts(db, '2026-02-01', now+30000, 'a'), { today:1, total:3, todayUV:1, totalUV:2 });
  assert.deepEqual(await counts(db, '2026-02-01', now+60000, 'a'), { today:2, total:4, todayUV:1, totalUV:2 });
});

test('custom, weekly and monthly reports deduplicate browsers and fill gaps', async () => {
  const db = database();
  const query = q => report(db, '2026-02-03', 'Asia/Shanghai', new URLSearchParams(q));
  await counts(db, '2026-01-31', 10, 'a');
  await counts(db, '2026-02-01', 20, 'a');
  await counts(db, '2026-02-02', 30, 'b');
  await counts(db, '2026-02-02', 40, 'a');
  const data = await query('from=2026-01-31');
  assert.equal(data.views,4);
  assert.equal(data.visitors,2);
  assert.deepEqual(data.series.map(row=>row.visitors),[1,1,2,0]);
  assert.equal((await query('days=7')).series.length, 7);
  assert.equal((await query('')).series.length, 30);
  const week = await query('from=2026-01-31&unit=week');
  assert.deepEqual(week.series.map(row=>[row.start, row.end,row.visitors]),[
    ['2026-01-31','2026-02-01',1],['2026-02-02','2026-02-03',2]
  ]);
  const month = await query('from=2026-01-31&unit=month');
  assert.deepEqual(month.series.map(row=>[row.views,row.visitors]),[[1,1],[3,2]]);
  assert.match(csv(month),/2026-02-01,2026-02-03,3,2\r\n$/);
  for(const invalid of ['unit=invalid','from=2026-01-32','to=2026-02-04','from=2024-01-01','from=2026-02-02&to=2026-02-01']) {
    assert.equal(await query(invalid), null);
  }
});
