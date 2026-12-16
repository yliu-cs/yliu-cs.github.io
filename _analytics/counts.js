import { locationWrites, publicCities } from './geography.js';

// A day has one row per browser. The indexed existence check also covers
// returning browsers on later days. D1 serializes each batch as one transaction.
const increment = `
  INSERT INTO homepage_counts (day, views, visitors)
  SELECT bucket, 1, CASE
    WHEN bucket = 'all' THEN NOT EXISTS (SELECT 1 FROM homepage_seen WHERE tag = ?2)
    ELSE s.tag IS NULL END
  FROM (SELECT ?1 AS bucket UNION ALL SELECT 'all')
  LEFT JOIN homepage_seen AS s ON s.day = ?1 AND s.tag = ?2
  WHERE (s.last_ms IS NULL OR s.last_ms <= ?3)
    AND NOT EXISTS (SELECT 1 FROM homepage_receipts WHERE receipt = ?4)
  ON CONFLICT(day) DO UPDATE SET
    views = views + 1, visitors = visitors + excluded.visitors`;

const remember = `
  INSERT INTO homepage_seen (day, tag, last_ms) SELECT ?1, ?2, ?3
  WHERE NOT EXISTS (SELECT 1 FROM homepage_receipts WHERE receipt = ?5)
  ON CONFLICT(day, tag) DO UPDATE SET last_ms = excluded.last_ms
  WHERE last_ms <= ?4`;

const read = `
  SELECT
    COALESCE(MAX(CASE WHEN day = ?1 THEN views END), 0) AS today,
    COALESCE(MAX(CASE WHEN day = 'all' THEN views END), 0) AS total,
    COALESCE(MAX(CASE WHEN day = ?1 THEN visitors END), 0) AS todayUV,
    COALESCE(MAX(CASE WHEN day = 'all' THEN visitors END), 0) AS totalUV
  FROM homepage_counts WHERE day IN (?1, 'all')`;

export function localDay(now, timeZone) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export async function counts(db, day, now, tag, location, receipt = null) {
  const queries = [];
  if (tag) {
    const cutoff = now - 30_000;
    if (location) queries.push(...locationWrites(db, day, tag, cutoff, location, receipt));
    queries.push(db.prepare(increment).bind(day, tag, cutoff, receipt),
      db.prepare(remember).bind(day, tag, now, cutoff, receipt));
    if (receipt) {
      // Record even a suppressed refresh. Its retry must not count after 30 seconds.
      queries.push(
        db.prepare('INSERT OR IGNORE INTO homepage_receipts VALUES (?, ?)').bind(receipt, now),
        db.prepare(`DELETE FROM homepage_receipts WHERE receipt IN (
          SELECT receipt FROM homepage_receipts WHERE received_ms < ? ORDER BY received_ms LIMIT 32
        )`).bind(now - 86_400_000)
      );
    }
  }
  queries.push(db.prepare(read).bind(day), db.prepare(publicCities));
  const results = await db.batch(queries);
  const cities = results.at(-1).results;
  // Don't disclose the ordering of exact counts within a band.
  cities.sort((a, b) => b.band - a.band || a.lon - b.lon || a.lat - b.lat);
  return { ...results.at(-2).results[0], cities };
}

const dayMs = 86_400_000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && iso(Date.parse(value)) === value;
}

// Weeks start on Monday. Boundaries are clipped to the selected interval.
const grouping = {
  day: 'day',
  week: "date(day, '-6 days', 'weekday 1')",
  month: "date(day, 'start of month')"
};

export function reportRange(today, search) {
  const from = search.get('from') ?? iso(Date.parse(today) - (search.get('days') === '7' ? 6 : 29) * dayMs);
  const to = search.get('to') ?? today;
  const unit = search.get('unit') ?? 'day';
  if (!validDate(from) || !validDate(to) || from < '2000-01-01' || to > today || from > to ||
      Date.parse(to) - Date.parse(from) >= 366 * dayMs || !Object.hasOwn(grouping, unit)) return null;

  return { from, to, unit };
}

export async function report(db, today, zone, search) {
  const range = reportRange(today, search);
  if (!range) return null;
  const { from, to, unit } = range;
  const group = grouping[unit];
  // Never add daily uniques together to compute weekly, monthly or range UV.
  const [daily, grouped, unique, all] = await db.batch([
    db.prepare('SELECT * FROM homepage_counts WHERE day BETWEEN ? AND ? ORDER BY day').bind(from, to),
    db.prepare(`SELECT ${group} AS bucket, COUNT(DISTINCT tag) AS uv
      FROM homepage_seen WHERE day BETWEEN ? AND ? GROUP BY bucket`).bind(from, to),
    db.prepare('SELECT COUNT(DISTINCT tag) AS uv FROM homepage_seen WHERE day BETWEEN ? AND ?').bind(from, to),
    db.prepare(read).bind(today)
  ]);
  const days = new Map(daily.results.map(row => [row.day, row]));
  const visitors = new Map(grouped.results.map(row => [row.bucket, row.uv]));
  const series = [];
  let views = 0;
  for (let ms = Date.parse(from); ms <= Date.parse(to); ms += dayMs) {
    const date = iso(ms);
    const key = unit === 'month' ? date.slice(0, 8) + '01'
      : unit === 'week' ? iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * dayMs) : date;
    const day = days.get(date);
    if (series.at(-1)?.key !== key) {
      series.push({ key, start: date, end: date, views: 0,
        visitors: unit === 'day' ? day?.visitors ?? 0 : visitors.get(key) ?? 0 });
    }
    const row = series.at(-1);
    row.end = date;
    row.views += day?.views ?? 0;
    views += day?.views ?? 0;
  }
  return { from, to, unit, zone, date: today, views, visitors: unique.results[0].uv, ...all.results[0], series };
}

export function csv(data) {
  const rows = data.series.map(row => [row.start, row.end, row.views, row.visitors].join(','));
  return '\uFEFFStart,End,Page views,Unique visitors\r\n' + rows.join('\r\n') + '\r\n';
}
