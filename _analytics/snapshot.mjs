// Allow only the fields shown by the public widget into a Pages artifact.
export function snapshot(data) {
  if (!data || !Array.isArray(data.cities) || data.cities.length > 120) return null;
  const { date, timeZone, checkedAt, today, total, todayUV, totalUV } = data;
  if (![today, total, todayUV, totalUV, checkedAt].every(n => Number.isSafeInteger(n) && n >= 0) ||
      today > total || todayUV > today || todayUV > totalUV || totalUV > total ||
      typeof timeZone !== 'string' || checkedAt > Date.now() + 300000) return null;
  try {
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    if (day.format(checkedAt) !== date) return null;
  } catch { return null; }
  const cities = [];
  for (const c of data.cities) {
    if (!c || typeof c.city !== 'string' || !c.city.trim() || c.city.length > 90 ||
        typeof c.country !== 'string' || !/^[A-Z]{2}$/.test(c.country) ||
        !Number.isFinite(c.lat) || Math.abs(c.lat) > 90 || !Number.isInteger(c.lat * 2) ||
        !Number.isFinite(c.lon) || Math.abs(c.lon) > 180 || !Number.isInteger(c.lon * 2) ||
        ![1, 3, 10, 50, 200, 1000].includes(c.band)) return null;
    cities.push({ city:c.city, country:c.country, lat:c.lat, lon:c.lon, band:c.band });
  }
  return { date, timeZone, checkedAt, today, total, todayUV, totalUV, cities };
}

export function chooseSnapshot(current, previous) {
  if (!current && !previous) throw new Error('No valid public visitor snapshot is available.');
  if (!previous) return { selected: current, changed: true };
  if (!current || current.checkedAt < previous.checkedAt) return { selected: previous, changed: false };
  const same = JSON.stringify({ ...current, checkedAt:0 }) === JSON.stringify({ ...previous, checkedAt:0 });
  return { selected: same ? previous : current, changed: !same };
}
