// Run with node --test _analytics/counts.test.mjs (Node 22.13+).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database } from './local-db.mjs';
import { counts, report, localDay, csv } from './counts.js';
import { cityFromEdge, geography, geographyCsv } from './geography.js';

test('repeat visits, multiple browsers and a timezone boundary', async () => {
  const db = database();
  const day = '2026-01-31';
  const now = Date.parse('2026-01-31T15:59:30Z');
  assert.equal(localDay(now, 'Asia/Shanghai'), day);
  assert.equal(localDay(now+30000, 'Asia/Shanghai'), '2026-02-01');
  assert.equal(localDay(now+30000, 'America/New_York'), day);
  assert.deepEqual(await counts(db, day, now), { cities:[], today:0, total:0, todayUV:0, totalUV:0 });
  await counts(db, day, now, 'a');
  await counts(db, day, now+1000, 'b');
  assert.deepEqual(await counts(db, day, now+29999, 'a'), { cities:[], today:2, total:2, todayUV:2, totalUV:2 });
  assert.deepEqual(await counts(db, '2026-02-01', now+30000, 'a'), { cities:[], today:1, total:3, todayUV:1, totalUV:2 });
  assert.deepEqual(await counts(db, '2026-02-01', now+60000, 'a'), { cities:[], today:2, total:4, todayUV:1, totalUV:2 });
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

const city = cityFromEdge({ country:'CN', regionCode:'ZJ', city:'Hangzhou', latitude:'30.274', longitude:'120.153' });
const other = cityFromEdge({ country:'JP', city:'Tokyo', latitude:35.68, longitude:139.69 });

test('only real city metadata is accepted and coordinates are coarse', () => {
  assert.deepEqual(city, { country:'CN', region:'ZJ', city:'Hangzhou', lat:30.5, lon:120 });
  const valid = { country:'US', city:'Seattle', latitude:47, longitude:-122 };
  for (const extra of [{country:'XX'}, {city:''}, {latitude:' '}, {longitude:null}, {latitude:92}, {longitude:181}]) {
    assert.equal(cityFromEdge({...valid, ...extra}), null);
  }
  assert.equal(cityFromEdge(null), null);
});

test('the first attributed visitor makes a city visible, but a view alone does not', async () => {
  const db = database(), day = '2026-12-01';
  const hit = (tag, ms, place) => counts(db, day, ms, tag, place);
  const firstBand = [{ country:'CN', city:'Hangzhou', lat:30.5, lon:120, band:1 }];
  assert.deepEqual((await hit('a', 0, city)).cities, firstBand);
  assert.deepEqual((await hit('a', 12, other)).cities, firstBand);
  assert.deepEqual((await hit('a', 50000, other)).cities, firstBand);
  assert.deepEqual((await hit('b', 0, city)).cities, firstBand);
  const data = await hit('c', 0, city);
  assert.deepEqual(data.cities, [{ country:'CN', city:'Hangzhou', lat:30.5, lon:120, band:3 }]);
  assert.deepEqual(await counts(db, day, 0), data);
  for (let i=0; i<7; ++i) await hit(String(i), 0, city);
  assert.equal((await counts(db, day, 0)).cities[0].band,10);
  const geo = await geography(db, {all:true});
  assert.deepEqual(geo.cities.map(c=>[c.city,c.visitors,c.views]), [['Hangzhou',10,10],['Tokyo',0,1]]);
});

test('existing cities use the same public bands without waiting for another visit', async () => {
  const cases = [[0,null], [1,1], [2,1], [3,3], [9,3], [10,10], [49,10], [50,50],
    [199,50], [200,200], [999,200], [1000,1000], [5000,1000]];
  const db = database(sql => {
    const add = sql.prepare("INSERT INTO homepage_places(country,region,city,lat,lon,visitors,views) VALUES('CN','',?,30,120,?,?)");
    for (const [n] of cases) add.run(String(n), n, n + 1);
  });
  const { cities } = await counts(db, '2026-12-01', 0);
  assert.equal(cities.length, cases.length - 1);
  for (const [n, band] of cases) {
    assert.equal(cities.find(c => c.city === String(n))?.band ?? null, band);
  }
});

test('first known city per interval, mobile browsers, missing locations, exported totals', async () => {
  const db = database();
  const a = '2026-11-26', b = '2026-11-27', c = '2026-11-28';
  await counts(db,a,1,'old');
  await counts(db,a,2,'old',city); // refresh must not assign a city
  await counts(db,a,2,'unlocated');
  await counts(db,b,3,'old',other);
  await counts(db,c,4,'old',city);
  await counts(db,c,5,'new',city);
  const all = await geography(db,{all:true});
  assert.deepEqual(all.unknown,{visitors:1,views:2});
  assert.equal(all.visitors,3);
  assert.equal(all.views,5);
  const entire = await geography(db,{from:a,to:c});
  assert.deepEqual(entire,all);
  const selected = await geography(db,{from:c,to:c});
  assert.deepEqual(selected.cities.map(c=>[c.city,c.visitors,c.views]),[['Hangzhou',2,2]]);
  const historical = await geography(db,{from:a,to:a});
  assert.deepEqual(historical.unknown,{visitors:2,views:2});
  assert.deepEqual(historical.cities,[]);
  assert.match(geographyCsv(all),/"CN","ZJ","Hangzhou",1,2/);
  assert.match(geographyCsv(all),/Unknown,1,2/);
  assert.doesNotMatch(geographyCsv(all),/old|unlocated|latitude/);
});

test('a lost response can be retried after the refresh window and across midnight', async () => {
  const db = database();
  const first = '2026-12-15', next = '2026-12-16';
  const original = await counts(db, first, 0, 'a', city, 'event-1');
  await counts(db, first, 100, 'a', other, 'event-2');
  // A retry of either the counted visit or the ignored refresh is read-only.
  assert.deepEqual(await counts(db, first, 45_000, 'a', other, 'event-1'), original);
  assert.deepEqual(await counts(db, first, 45_100, 'a', other, 'event-2'), original);
  const after = await counts(db, next, 100_000, 'a', other, 'event-1');
  assert.deepEqual([after.today,after.todayUV,after.total,after.totalUV],[0,0,1,1]);
  const fresh = await counts(db, next, 100_001, 'a', other, 'event-3');
  assert.deepEqual([fresh.today,fresh.todayUV,fresh.total,fresh.totalUV],[1,1,2,1]);
  const geo = await geography(db,{all:true});
  assert.deepEqual(geo.cities.map(c => [c.city,c.views,c.visitors]), [['Hangzhou',1,1],['Tokyo',1,0]]);
});

test('receipts expire with bounded cleanup and replay does not extend the refresh window', async () => {
  const db = database(), day = '2026-12-01';
  await counts(db,day,0,'a',null,'id1');
  await counts(db,day,31_000,'a',city,'id1');
  const current = await counts(db,day,32_000,'a',city,'id2');
  assert.equal(current.total,2);
  assert.equal(current.cities.length,1);
  await counts(db,'2026-12-02',86_400_001,'a',null,'id3');
  const rows = (await db.batch([db.prepare('SELECT receipt FROM homepage_receipts ORDER BY receipt')]))[0].results;
  assert.deepEqual(rows,[{receipt:'id2'}, {receipt:'id3'}]);
});
