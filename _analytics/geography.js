// The Worker supplies request.cf. Never take coordinates or city names from the POST body.
export function cityFromEdge(cf) {
  const country = cf?.country;
  const city = typeof cf?.city === 'string' ? cf.city.trim().normalize('NFC') : '';
  const region = cf?.regionCode || '';
  if (!/^[A-Z]{2}$/.test(country) || country === 'XX' || !city || city.length > 90 ||
      /[\u0000-\u001f\u007f]/.test(city) || !/^[\w-]{0,12}$/.test(region)) return null;
  function coordinate(value, bound) {
    if (!/^-?\d+(\.\d+)?$/.test(value) || Math.abs(value) > bound) return null;
    return Math.round(Number(value) * 2) / 2;
  }
  const lat = coordinate(cf.latitude, 90), lon = coordinate(cf.longitude, 180);
  if (lat === null || lon === null || (lat === 0 && lon === 0)) return null;
  return { country, region, city, lat, lon };
}

// Use the same pre-update deduplication test as the main counter. D1 commits
// all three statements and the main counter together before returning data.
export function locationWrites(db, day, tag, cutoff, location, receipt) {
  const { country, region, city, lat, lon } = location;
  const accepted = `NOT EXISTS (
    SELECT 1 FROM homepage_seen WHERE day = ?1 AND tag = ?2 AND last_ms > ?3
  ) AND NOT EXISTS (SELECT 1 FROM homepage_receipts WHERE receipt = ?7)`;
  const place = `FROM homepage_places
    WHERE country = ?4 AND region = ?5 AND city = ?6 AND ${accepted}`;
  const args = [day, tag, cutoff, country, region, city, receipt];
  return [
    db.prepare(`INSERT INTO homepage_places (country, region, city, lat, lon, visitors, views)
      SELECT ?4, ?5, ?6, ?8, ?9,
        NOT EXISTS (SELECT 1 FROM homepage_place_first WHERE tag = ?2), 1
      WHERE ${accepted}
      ON CONFLICT(country, region, city) DO UPDATE SET
        visitors = visitors + excluded.visitors, views = views + 1`).bind(...args, lat, lon),
    db.prepare(`INSERT INTO homepage_place_views (day, place, views)
      SELECT ?1, id, 1 ${place}
      ON CONFLICT(day, place) DO UPDATE SET views = views + 1`).bind(...args),
    db.prepare(`INSERT OR IGNORE INTO homepage_place_first (day, tag, place)
      SELECT ?1, ?2, id ${place}`).bind(...args)
  ];
}

// Limit response size and disclose only bands, even to a direct API caller.
export const publicCities = `
  SELECT city, country, lat, lon, CASE
    WHEN visitors >= 1000 THEN 1000 WHEN visitors >= 200 THEN 200
    WHEN visitors >= 50 THEN 50 WHEN visitors >= 10 THEN 10
    WHEN visitors >= 3 THEN 3 ELSE 1 END AS band
  FROM homepage_places WHERE visitors >= 1 ORDER BY visitors DESC, id LIMIT 120`;

const byPeriod = `
  WITH earliest AS (
    SELECT tag, MIN(day) AS day FROM homepage_place_first
    WHERE day BETWEEN ?1 AND ?2 GROUP BY tag
  ), uv AS (
    SELECT place, COUNT(*) AS visitors FROM earliest
    JOIN homepage_place_first USING (day, tag) GROUP BY place
  ), pv AS (
    SELECT place, SUM(views) AS views FROM homepage_place_views
    WHERE day BETWEEN ?1 AND ?2 GROUP BY place
  )
  SELECT country, region, city, lat, lon, COALESCE(uv.visitors, 0) AS visitors, pv.views
  FROM pv JOIN homepage_places p ON p.id = pv.place LEFT JOIN uv ON pv.place = uv.place
  ORDER BY visitors DESC, pv.views DESC, city`;

export async function geography(db, range) {
  const { from, to } = range;
  const all = range.all;
  const queries = all ? [
    db.prepare("SELECT views, visitors FROM homepage_counts WHERE day = 'all'"),
    db.prepare('SELECT country, region, city, lat, lon, visitors, views FROM homepage_places ORDER BY visitors DESC, views DESC, city')
  ] : [
    db.prepare(`SELECT COALESCE(SUM(views),0) AS views,
      (SELECT COUNT(DISTINCT tag) FROM homepage_seen WHERE day BETWEEN ?1 AND ?2) AS visitors
      FROM homepage_counts WHERE day BETWEEN ?1 AND ?2`).bind(from, to),
    db.prepare(byPeriod).bind(from, to)
  ];
  const [totals, rows] = await db.batch(queries);
  const { views, visitors } = totals.results[0] ?? { views: 0, visitors: 0 };
  const cities = rows.results;
  const unknown = {
    visitors: visitors - cities.reduce((sum, c) => sum + c.visitors, 0),
    views: views - cities.reduce((sum, c) => sum + c.views, 0)
  };
  return { views, visitors, cities, unknown };
}

export function geographyCsv({ cities, unknown }) {
  function cell(text) {
    const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const rows = cities.map(c => [cell(c.country), cell(c.region), cell(c.city), c.visitors, c.views].join(','));
  if (unknown.visitors || unknown.views) rows.push(',,Unknown,' + unknown.visitors + ',' + unknown.views);
  return ['\uFEFFCountry,Region,City,Unique visitors,Page views', ...rows, ''].join('\r\n');
}
