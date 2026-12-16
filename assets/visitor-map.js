// Shared by the lazy homepage popover and the authenticated analytics dashboard.
// Equirectangular projection in degrees. The base map has no remote tile requests.
const ns = 'http://www.w3.org/2000/svg';
const bands = {
  1: { label:'1–2', radius:2 },
  3: { label:'3–9', radius:2.5 },
  10: { label:'10–49', radius:3.5 },
  50: { label:'50–199', radius:4.5 },
  200: { label:'200–999', radius:6 },
  1000: { label:'1,000+', radius:7 }
};

function mark(parent, tag, attributes) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

const regions = Intl.DisplayNames && new Intl.DisplayNames(['en'], { type: 'region' });
export function countryName(code) {
  return regions?.of(code) || code;
}

export function createVisitorMap(svg, caption, { mini = false, hint, empty }) {
  const dots = mini ? 'city-dots-small' : 'city-dots-large';
  const pattern = mark(mark(svg, 'defs', {}), 'pattern', { id:dots, patternUnits:'userSpaceOnUse' });
  const dot = mark(pattern, 'circle', { fill:'var(--land)' });
  mark(svg, 'path', { d:land, transform:'scale(.1)', fill:'url(#' + dots + ')', 'fill-rule':'evenodd' });
  const bubbles = mark(svg, 'g', { 'aria-hidden':true });
  let zoom = 1, left = -180, top = -86, scale, drag;
  let metric = 'visitors', entries = [], clusters = [], selected = -1, active;
  const value = c => mini ? c.band : c[metric];

  function describe(city, short = false) {
    const amount = mini ? bands[city.band].label : value(city).toLocaleString('en-US');
    const noun = metric === 'views' ? 'view' : 'visitor';
    const country = short ? city.country : countryName(city.country);
    return city.city + ', ' + country + ' · ' + amount + ' ' + noun +
      (amount === '1' ? '' : 's');
  }
  function highlight(index) {
    if (selected === index && caption.textContent) return;
    if (active) {
      active.outline.setAttribute('opacity', '0');
      active = null;
    }
    selected = index;
    const city = entries[index];
    if (!city) {
      caption.textContent = entries.length ? hint : empty;
      return;
    }
    active = clusters.find(c => c.members.includes(city));
    if (active) active.outline.setAttribute('opacity', '1');
    const more = (active?.members.length || 1) - 1;
    const nearby = more ? '  +' + more + ' nearby' : '';
    caption.textContent = describe(city) + nearby;
    if (mini && caption.scrollWidth > caption.clientWidth) {
      caption.textContent = describe(city, true) + (more ? '  +' + more : '');
    }
  }

  function draw() {
    if (!svg.clientWidth) return;
    const width = 360 / zoom, height = 150 / zoom;
    left = Math.max(-180, Math.min(180 - width, left));
    top = Math.max(-86, Math.min(64 - height, top));
    scale = svg.clientWidth / width;
    svg.setAttribute('viewBox', [left, top, width, height].join(' '));
    const pitch = 10 * (mini ? 2.5 : 3.5) / scale;
    pattern.setAttribute('width', pitch);
    pattern.setAttribute('height', pitch);
    for (const name of ['cx','cy']) dot.setAttribute(name, pitch / 2);
    dot.setAttribute('r', pitch * .33);
    bubbles.replaceChildren();
    clusters = [];
    // The largest city anchors its neighbours. Re-group in screen space after zooming.
    for (const city of entries) {
      const x = city.lon, y = -city.lat;
      const radius = mini ? bands[city.band].radius : 3 + 2.5 * Math.log10(value(city));
      if (x < left - 16/scale || x > left + width + 16/scale ||
          y < top - 16/scale || y > top + height + 16/scale) continue;
      const nearby = clusters.find(c => Math.hypot(x - c.x, y - c.y) * scale < c.radius + radius + 1.5);
      if (nearby) {
        nearby.members.push(city);
        nearby.weight += value(city);
      } else clusters.push({x, y, radius, weight:value(city), members:[city]});
    }
    for (const c of clusters) {
      const r = Math.min(mini ? 7 : 15, c.radius + Math.log2(c.weight / value(c.members[0])));
      const group = mark(bubbles, 'g', {transform:'translate(' + c.x + ' ' + c.y + ') scale(' + 1/scale + ')'});
      mark(group, 'circle', { r:r+2, fill:'var(--blue)', opacity:.15 });
      mark(group, 'circle', { r, fill:'var(--blue)', 'fill-opacity':.78, stroke:'var(--paper)', 'stroke-width':.85 });
      c.outline = mark(group, 'circle', { r:r+2, fill:'none', stroke:'var(--blue)', opacity:0 });
    }
    selected = null;
    highlight(-1);
  }

  function atPointer(event, cycle) {
    const box = svg.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    let nearest, distance = event.pointerType === 'touch' ? 19 : 10;
    for (const c of clusters) {
      const d = Math.hypot(x - (c.x - left)*scale, y - (c.y - top)*scale) - c.radius;
      if (d < distance) { nearest = c; distance = d; }
    }
    if (!nearest) return highlight(-1);
    if (active === nearest && !cycle) return;
    const group = nearest.members;
    const next = cycle && active === nearest ? (group.indexOf(entries[selected]) + 1) % group.length : 0;
    highlight(entries.indexOf(group[next]));
  }

  function zoomBy(factor, x = .5, y = .5) {
    const next = Math.min(12, Math.max(1, zoom * factor));
    left += 360 * x * (1/zoom - 1/next);
    top += 150 * y * (1/zoom - 1/next);
    zoom = next;
    svg.classList.toggle('zoomed', zoom > 1);
    draw();
  }
  function step(direction) {
    if (!entries.length) return;
    const i = selected < 0 ? direction > 0 ? 0 : entries.length-1 :
      (selected + direction + entries.length) % entries.length;
    if (zoom > 1) {
      left = entries[i].lon - 180 / zoom;
      top = -entries[i].lat - 75 / zoom;
      draw();
    }
    highlight(i);
  }
  svg.addEventListener('pointermove', event => {
    if (drag) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx,dy) < 4) return;
      drag.moved = true;
      left = drag.left - dx / scale;
      top = drag.top - dy / scale;
      draw();
    } else if (event.pointerType !== 'touch') atPointer(event, false);
  });
  svg.addEventListener('pointerdown', event => {
    if (zoom > 1) {
      svg.setPointerCapture(event.pointerId);
      drag = { x:event.clientX, y:event.clientY, left, top };
    }
  });
  svg.addEventListener('pointerup', event => {
    if (!drag?.moved) atPointer(event, true);
    drag = null;
  });
  svg.addEventListener('pointercancel', () => { drag = null; });
  svg.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !drag) highlight(-1);
  });
  if (!mini) {
    svg.addEventListener('dblclick', event => {
      const box = svg.getBoundingClientRect();
      zoomBy(2, (event.clientX-box.left)/box.width, (event.clientY-box.top)/box.height);
    });
    svg.addEventListener('keydown', event => {
      if (event.key === '+' || event.key === '=') zoomBy(2);
      if (event.key === '-') zoomBy(.5);
      if (event.key === 'Home') zoomBy(0);
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -1 : 1);
      }
      if (event.key === 'Escape') highlight(-1);
    });
  }
  new ResizeObserver(draw).observe(svg);
  return {
    zoomBy, step, clear: () => highlight(-1),
    focus(city) {
      const i = entries.indexOf(city);
      if (i < 0) return;
      zoom = 4;
      left = city.lon - 180 / zoom;
      top = -city.lat - 75 / zoom;
      svg.classList.add('zoomed');
      draw();
      highlight(i);
    },
    set(cities, field = 'visitors') {
      metric = field;
      entries = cities.filter(c => c && typeof c.city === 'string' && /^[A-Z]{2}$/.test(c.country) &&
        Number.isFinite(c.lon) && Math.abs(c.lon) <= 180 && Number.isFinite(c.lat) && c.lat >= -64 && c.lat <= 86 &&
        (mini ? Object.hasOwn(bands, c.band) : value(c) > 0)).sort((a,b) => value(b)-value(a));
      zoomBy(0);
    }
  };
}

// Natural Earth 1:110m land, public domain. Longitude / inverted latitude, tenths of a degree.
const land = [
  "M-677 538l27 9-5 5-15-3-11 7-11-1-31-10-24-17 36 13 18-16 7 1Z",
  "M-585 511l8 4-3 4-27 4-5-5Z",
  "M703 497l-16 1 2-12 16 5Z",
  "M1454 408l29 1-4 23-19 3-13-23 0-5Z",
  "M1730 409l12 4-15 21 4 5-16 3-9 17-13 7-26-4 3-11 35-21 16-20 7-5Z",
  "M1746 362l7 10 1-7 14 14 17-2-5 15-8-1-12 22-8 4-5-4 5-8-3-6-11-4 8-7 1-14-21-29 17 8Z",
  "M1671 222l-16-5-15-16Z",
  "M1784 173l2 9-12 0 3-8Z",
  "M1794 168l-8-2 14-5Z",
  "M1671 149l2 8-5 0-2-11Z",
  "M501 136l3 21-7 0 1 12-27 80-17 7-14-6-7-29 11-20-4-27 4-12 19-4 14-12 15-26Z",
  "M1436 138l3 7 7-3 8 8 10 40 24 14 9 19 10 1 2 11 22 26 5 20-7 35-26 41-3 17-37 16-14-6 1-5-14 9-30-8-10-19-15-5 1-12-14 9 11-17-1-7-18 20-8-4-9-19-30-11-52 7-19 8-5 9-38 1-19 11-14-1-16-8 7-9 0-17-24-55 5 4-4-9 8 7-8-19 7-26 1 7 25-18 42-10 21-33 4 9 5-2-4-5 3-5 5 2 14-21 14-4 13 11 12 1-2-6 12-19 20-4-8-8 6-2 29 11 12-3 5 5-10 9-5 17 47 27 11-13 4-40 8-17Z",
  "M1621 105l3 3-7 0-4-6Z",
  "M1207 102l-17-6 9-2Z",
  "M1609 99l-11-1-1-6Z",
  "M1244 101l-9 1 16-15 22-3Z",
  "M1179 81l12 6-24 3Z",
  "M1229 81l-1 5-29 2 8-6Z",
  "M1086 68l19 1 3-4 49 19-11 4-92-19 7-10Z",
  "M1347 62l-5 7 3-15Z",
  "M1559 68l-7-3-7-14Z",
  "M1520 55l-18 8-19-6 15-2 3-5 1 5 6 0 8-7-1-6 8 1Z",
  "M1272 35l-3 3-9-6Z",
  "M1305 31l3 8-29-5 2-6Z",
  "M1531 45l-3 3-4-10-17-11 15 5Z",
  "M1341 12l3 16 11 6 8-11 20-6 63 22 14 16 16 6 3 5-9 1 2 7 35 32-28-5-19-20-13-5-14 6 1 8-8 3-35-12-15 3 11-11-8-19-42-19-7 6-10-13 17-6-15 0-17-13 19-5Z",
  "M1252-14l-15 12-35 0-2 7 9 9 24-8-18 13 17 34-10 0 5-8-12 1-5-20-7 3 1 26-10-1 1-19-7-7 12-34 9-7 20 4Z",
  "M1287-11l-6 20-7-19 5-12Z",
  "M1058 59l-11 0-21-17-40-60-33-37 22 3 31 31 11 0 21 20-4 8 27 24Z",
  "M1179-18l11 9-12 1-3 16-9 7-5 25-1-3-11 4-16-10-12 4-4-5-15-1-1-13-10-11 0-18 6-7 15 1 2-8 16-4 37-38 25 15-19 22Z",
  "M1264-84l1 12-3 9-4-10-4 5 0 12-12-6 0-12-6-4-17 6 16-15 3 5 17-8-1-8 8 5Z",
  "M812-62l-9 2-4-8 2-30 17 23Z",
  "M-609-101l-10 0 8-8Z",
  "M1240-103l-10 13-6-7 5-12 6 0-2 6 8-9Z",
  "M1185-93l-13 9 23-30 2 8Z",
  "M1219-119l12 3-11 12Z",
  "M1255-122l3 12-8-3 3 9-5 3-5-14 6-3-6-8Z",
  "M1215-131l-2 9-10-13Z",
  "M1213-185l9 0 3 14-8 12 0 16 23 5 1 13-12-11-2 4-7-6-14-1 4-6-9-5-2-14 4 4 4-25Z",
  "M-656-182l-16 3 0-5Z",
  "M-769-179l-14-3 14-2 7 5Z",
  "M-726-199l26 3 17 10-4 4-20-2-7 8-10-6-21-1 22-4-11-9Z",
  "M1103-187l-8 5-8-3-1-9 22-7Z",
  "M-1555-191l-4 0 0-12 11 8Z",
  "M-797-228l55 25-36 4 7-5-10-3-6-9-35-8 4-2-32 7 27-13Z",
  "M-775-238l-9-8 2-6Z",
  "M1212-228l-5 8-6-16 14-17 5 3Z",
  "M-778-266l-11 2-1-4Z",
  "M-770-266l-2 7-6-11Z",
  "M1346-341l-4 9-4-3-8 8-6-3 5-11Z",
  "M346-357l-16 11-7-5Z",
  "M237-357l26 4-16 4-12-4Z",
  "M155-382l-4 16-27-10 2-5Z",
  "M92-412l6 7-1 13-9 3-6-21Z",
  "M1410-371l-7 20-31 5-14 11-7-3 0-8-41 7 10 8-7 16-6 5-5-4 2-9-10-10 32-21 31-1 10-18 7 5 20-14 7-12-2-12 4-6 11-2 5 22-9 10Z",
  "M96-422l-4 8-7-9 9-7Z",
  "M1439-442l14-2 2 11-14 3-9 10-16-7-5 11-11 0-2-10 5-7 11-1 6-22Z",
  "M-637-466l17 2-9 4-15-7 4-3Z",
  "M-1235-485l-22-3-24-12-3-8 26 5Z",
  "M-561-507l-7 9 7-4 6 3-3 3 23 4-3 7 7-2 5 12-5 8-11-1 0-10-12 9-6 0 7-5-10-2-30 0 5-7-4-2 18-22 20-9Z",
  "M-1327-540l10-1-3 11 8 8-19-12-1-8Z",
  "M1436-507l11 17-15-3-6 14 9 11 0 7-8-6-6 7 1-50-6-9 1-14 9-5-4-4 5-2Z",
  "M-68-523l-32 5 8-11-5-10 30-13 10 6Z",
  "M127-556l-6 8-12-10 15-3Z",
  "M-1530-571l-10 4-7-8 15-5 11 4Z",
  "M-30-586l-11 10 21-1-11 17 10 1 26 30 12 2-6 9 3 5-66 13-6-2 24-12-19-6 11-3-6-5 2-7 15 1 2-6-19-8-2-10-6 5-5-15 11-18Z",
  "M-1656-599l-19-3 18-1Z",
  "M-793-622l-4 6-7-4Z",
  "M-819-627l-12 5-9-3 7-4Z",
  "M-1717-638l30 5-8 3-21-3Z",
  "M-852-657l51 20-9 3-21-7-24 10-4-5-13 1 8-5 5-17Z",
  "M-145-665l-2 7 11 7-51 16-41-5 10-4-22-5 18-5-21-2 6-7 16-1 15 7 15-6Z",
  "M-759-671l-11 0-2-5 4-5 17 1Z",
  "M-1750-666l7 3-3-8 27 2 20 9-26 6-5 11-32-11-22 0-5-3 2-4-12 2 5 5-6 4 0-40 51 18Z",
  "M-956-691l-7 3-35-6 16-7Z",
  "M1800-708l-13-3 13-4Z",
  "M-1787-709l-13 1 0-7 24 2Z",
  "M-905-695l-1 10 14-8 12 7-3 7 9 7 18-16 1-11 29 2 13 5-7 11 7 5-1 5-19 7-25-2-15 18-26 8-8 4-1 6-24 10-10 11-5 20 15 1 9 17 14-2 59 20 27 2 2 18 22 21 13-14-12-21 16-4 17-14-8-16-12-7 12-11-8-24 43-1 24 13 18 0 3 21 17 8 14-6 16-15 32 33-4 7 45 17 4 8 11 5 1 12-43 19-64 0-47 34 24-15 36-9 9 5-9 6 6 19 30 3 10-11 7 11-56 24-7-1-1-9 18-8-27 2 1 3-37 18-1 7 8 7-37 7 18 0-21 1-9 19-6-6 4 11-8 12 2-7-6-13 0 11-7-1 7 3 6 23-56 42 0 14 12 31-3 17-8 0-5-7-12-20 0-12-12-10-10 5-13-8-28 1-4 1 4 9-10 2-36-6-28 14-8 9 3 15-8 35 16 31 19 12 24-6 12-6 5-17 32-5 3 7-10 25-5-2-1 20-5 6 39-1 16 7-4 42 16 21 8 2 18-8 28 10 11-8 8-17 15-1 16-12 7 3-8 7 2 23 7-8-4-11 12-4 3-8 17 16 20 0 13 5 6-5 24-1-8 3 3 5 16 5 1 8 16 6 20 20 31 2 27 16 8 23 5 2-7 15 3 3 18 1 0 10 8-6 29 10 3 11 12-3 34 5 28 19 16 3 9 22-4 17-36 41-6 48-16 40-11 11-26 4-30 15-9 10-4 28-49 57-24 5-22-10-1 5 13 9 4 16-9 13-15 5-31 1 2 19-6 3-24 1 1 10 12-1 3 6-17 9-4 15-17 6-3 7 20 9-4 9-31 26 9 16-26 6-2 9-39-15-7-36 15-18-15-3 9-8 3-17 12 4 5-21-7-3-3 13-6-2 11-39-4-21 4-1 18-47-1-35 6-13 7-78-2-15-11-9-45-28-38-74-14-11 3-4-5-10 16-20-12-5 1-11 8-19 12-6 5-12 13-12-11-45-14-6-9 8 5 6-9 3-2-6-24-6-15-17-1 5-6-3 0-12-20-18 2-4-37-6-35-23-19 5-69-26-20-16 2-15-7-14-62-62-9-22-17-6 1 16 53 70-6 4-22-19-1-13-28-17 9-9-13-10-18-34-12-10-21-6-38-57-1-25 6-27-8-27 16 2 5 9-2-19-46-18-5-15-12-5-2-8-27-19-21-26-25-1-33-13-72-14-11 2 2 7-37 8 3-15 11-3-3-3-34 19 7 5-9 8-42 21-64 16 71-32 7-13-21 5-13-7-16 4 1-9-19-2-23-17 15-16 38-7-7-6 7-4-42 4-31-13 36-9 8 0-1 5 21 0-51-23 6-5 30-5 13-9 53-11 23 7 107 5 71 13 67-13 7 4 10-7 23 10 14-7 1 8 28-4 76 14-14 5 54-1 10 6 11-5-10-4 6-4 20-1 47 12 31-2-2-6 9-2 16 4 0 9 6-8 8 0 5-10-23-10 1-11 12-7 23 6 14 11-9 5Z",
  "M-1142-731l-5 4 23-3 13 5 12-5 17 13 5-4-7-10 19 0 11 4 9 17 35 10-1 4-16 1 6 4-3 3-36-4-73 7-40-15 49-4-55-1-5-4 23-4-33-3 15-11Z",
  "M-1045-734l-9 6-15-7Z",
  "M-763-731l-32 4-14-6 5-5 23 1Z",
  "M-866-732l8 7 9-8 26-5 17 11-1 6 29-6 36 9 1 5 19-3 34 11 18 13-18 5 69 18-20 19-28-14-13 1-1 6 28 13 6 10-3 7-38-10 26 18-48-10-38-18-29 5-9-4 7-7 39-2-3-3 16-15-2-4-40-12 7-2-28-11-59 2-38-4-8-4 10-4-14 0-3-10 8-9 36-7Z",
  "M-1004-738l30 0 3 3-10 5 16 4-2 9-26 3-32-11 21-2-11-7Z",
  "M1436-732l-37-2 22-5Z",
  "M-932-728l-11 8-11-1-6-13 15-7 40 2Z",
  "M-1205-714l-26 5-28-10 20-18-10-6 73 1 21 7-37 10Z",
  "M1507-751l-11 4-35-5Z",
  "M-936-750l-6 4-26-3 19-7Z",
  "M1451-756l-8 8-53 2-20-7 5-6 13-2Z",
  "M-985-767l8 4-5 13-43-6-1-7Z",
  "M-1082-762l23 2 2 5-6 5-59 6-17-3 21-5-59 0 23-13 63 10-14-9 9-4Z",
  "M575-707l-38-1-21-7-1-5 29-16-9-1 24-9-3-5 56-12 70-6 7 4-104 22-31 19 2 9Z",
  "M-947-771l31 3 9 4-3 3 18 5 81-1 13 8-21 5-79-1-26-3-5-11-10-4-32-5 4-4Z",
  "M-1162-776l-1 7-8 4-58 4 38-14Z",
  "M1070-770l2 5 39-2 30 9-2 5-45 11 36 2 5 7 21-5 76 8 1-7 37 1 16 6 5 6-6 4 28 12 10-10 16 4 60-1-8-9 14-4 90 6 35 14 60-1 8 4-1 8 12 3 69-2 18 9 12-3-8-7 5-4 52 2 43 9 0 40-26 4 20 16-2 7-18-2-37 8-34 18-14-7-26 8-5-4-23 3-15 17 12 6-1 14-10 1-4 8 4 4-17 6-4 11-15 2-3 11-14 9-14-44 5-14 9-10 16-3 53-30 8-15-12 1-6 9-26 11-8-13-26 4-25 16 8 7-37 3 0-7-15-2-13 5-63 2-71 43 16 1 15 8 17-4 14 11 1 9-8 10-5 28-19 21-33 29-14 6-12-5-23 14-3 10-22 11-1 6 21 24-4 17-26 7-4-23 8-2-7-8-15-4 6-15-10-3-32 10 11-15-6-5-26 16-10 1-5 5 14 13 8 2 11-7 16 4 1 6-14 2-19 18 10 5 17 27 0 8-6 2 8 9-4 16-6 1-24 36-28 17-51 14-4 11-5 0 0-11-14-3-26 19-2 7 32 38 4 19-1 17-40 31-1-13-16-7-9-16-18-4 2-8-9 0-9 42 7 0 6 18 25 19 12 42-7 1-21-16-13-37-16-19-2 6 5-36-16-55-18 12-12-3 1-22-29-46-9 0-2 10-33 3-5 13-14 7-29 29-19 7-4 55-24 24-9-9-31-71-9-54-21 5-13-12 4-4-3-3-19-11-10-15-49 3-41-6-9-14-18 6-32-14-14-22-21 1 8 23 14 10 6 19 2-12 6 2 2 18 22-1 24-23 4 22 19 6 11 13-20 21-1 13-24 17-29 8-2 8-35 16-52 14-9-26 0-16-35-45-6-24-10-6-24-38-5 0 3-14-10 19-15-23 33 60-2 8 14 11 6 34 9 6 9 21 40 35-6 7 19 13 65-16-1 14-33 64-74 68-11 21-4 18 6 3-2 17 13 23 3 39-13 20-21 9-26 22 8 39-30 20 3 5-7 26-40 40-24 11-32 0-30 9-12-7-5-15 3-9-30-46-9-50-25-40 0-23 18-38 1-13-18-57-31-39 10-42-4-6-9-11-26 5-16-20-24 2-39 14-26-5-29 9-15-5-34-25-24-36-18-13-1-14-9-11 11-14 4-20-9-38 26-44 48-36-2-13 5-14 24-15 10-17 37 6 37-14 80-8 7 2 0 5 9-2-5 5 3 7-6 19 49 15 5 9 34 11 10-7 0-12 14-6 74 19 21-7 10 7 18-1 8-5 14-31 2-21-15-1-22 7-8-5-20 5-21-6-13-15 5-8-6-5 11-9 15-1 4-7 19 1 24-9 17 0 31 11 21-1 13-10-2-6-48-26 15-10-5-4 14-7-41 10 0 6 15 2-2 4-24 7-6-2 2-4-10-3 11-6-3-2-26-5-11 16-8 1-11 23 11 15-12 1-12 8-3-6-12-1-12 2 7 6-5 1-13-3 14 26-9-2 3 5-6 1 4 9-7 0-8-4-6-15-17-20 1-14-35-18-11-16-9 3-1-8-8-1-8 3 3 13 25 21 8 0 0 5 26 13-2 4-14-6-5 6 8 4-1 5-10 9-4 1 4-11-7-10-33-17-16-12-3-10-13-5-24 13-34 0-1 12-22 9-11 17 4 6-22 20-23 0-10 8-11-10-24 0 1-14-7-4 7-21-6-22 14-7 61 3 5-6 2-20-18-16-15-4-1-7 30 1-3-12 9 5 23-8 3-8 22-7 9-15 34-4 7-5-7-15 4-16 21-6-3 8 6 4-12 10 2 9 10 6 16-5 16 7 35-11 21 5 16-8-2-16 5-6 9-4 8 8 8 0 3-14-10-2-1-6 47-3 11-5-10-5-52 7-16-9 2-10-4-9 4-6 39-19-15-9-17 3-10 7 2 6-36 17-7 14 17 12-9 11-11 3-9 26-12-1-6 8-12 0-25-41-20 12-14 2-13-5-7-34 55-25 43-33 44-20 38-4 15-8 37-2 31 7-13 3 11 6 10-3 44 8 46 16 0 7-27 8-52-6 16 7 1 15 21 6-5-10 7-3 24 6 8-3-6-7 23-10 18 4 6-7-8-6 5-6-7-6 28 3 5 6-12 1 0 6 7 3 74-22 8 1-10 6 53-7 11 6 12-6-11-6 6-4 79 18 7-5-23-9 4-4-6-11 18-9 7-9 34 0 2 6-10 8 10 10-2 14 11 6-24 21 11 1 27-16-6-5 4-7-11-1-2-5 8-10-13-8 18-7-2-7 10 5-4 10 11 1-5-7 17-4 39 5-9-8-1-10 63-3-8-6 12-6 136-13 12-9 24-4 17 3-14 3Z",
  "M491-413l13 10-8 1-7 14 3 12 16 7 30-1 1-20-8-3 3-7-7 0 2-9 18-1-10-11-8 2-1 8-3-17-12-3-10-15 10 1 0-7 17-1 0-16-18-1-21 6-24 18Z",
  "M-1102-777l-33 0 36-3Z",
  "M247-779l-40 2 7-2-6-4 21-2Z",
  "M-1097-786l-28 2 10-4Z",
  "M-958-781l-23 0-5-8 30 5Z",
  "M-1001-783l4 4-55-5 10-3-13-6Z",
  "M1051-783l-57 4 27-14 33 6Z",
  "M183-797l32 7-25 4-19 18-12 0-21-6 9-3-35-12-8-8 66-4Z",
  "M254-804l20 3-44 7-56-9Z",
  "M511-805l-35 5-11-2 6-4-23 0 67-1Z",
  "M999-789l-49-1-38-13 47-10 43 15Z",
  "M-870-797l12 4-50 11-21-1-11-5 9-6-19 0-17-8 24-8-4-2 23-1 46 10Z",
  "M-685-831l67 5-59 11 22 0-57 17-57 5 14 1-7 2 8 5-44 13 19 4-27 6-89-3-1-5 18-2-5-7 33 4-30-9 29-9-18-10 51-2-58 0-40-14 61-8 23 4 8-6 31-2Z",
  "M-271-835l63 8-111 5 98 5-11 5 74-7 36 6-78 11 23 1-20 13 0 12 12 6-32 4 19 5 2 9-11 0 13 9-22 1 12 4-4 3-28 2 13 11-25-1 27 8 3 8-17 2-20-9 3 6-12 6 41 1-54 16-41 4-24 14-56 12-14 20-16 8 4 8-10 18-49-8-33-27-7-16-14-9 4-7-7-4 10-12 15-3 6-12-26 6-12-3 3-12 30 2-44-11 11-9-39-29-27-6-72 0-29-9 46-4-65-6 1-4 75-10 4-4-27-3 58-12-5-5 55-4 42 3 26-5 59 7-24-5 1-4 82-9Z"
].join("");
