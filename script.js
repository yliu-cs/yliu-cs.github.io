'use strict';

const $ = selector => document.querySelector(selector);
const root = document.documentElement;

async function readContent(name, folder) {
  let text;
  if (folder) {
    text = await folder.get(name).text();
  } else if (name in pageContent) {
    text = pageContent[name];
  } else {
    const response = await contentRequests.get(name);
    if (!response?.ok) throw new Error(response?.statusText || name);
    text = await response.text();
  }
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  return name.endsWith('.json') ? JSON.parse(text) : text;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(id) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#' + id);
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function link(text, href) {
  if (!/^https?:\/\/|^mailto:/i.test(href)) return document.createTextNode(text);
  const a = element('a', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function addLinks(container, links, definitions) {
  for (const [key, url] of Object.entries(links || {})) {
    const { label, icon: symbol } = definitions[key] || {};
    const a = link(label || key, url);
    if (!a.href) continue;
    if (key === 'googleScholar') a.className = 'scholar';
    else if (key === 'github') a.className = 'github';
    if (symbol) a.prepend(icon(symbol));
    container.append(a);
  }
}

// Parse only the Markdown used by the content files. Raw HTML remains text.
function inline(text) {
  const fragment = document.createDocumentFragment();
  const tokens = /\*\*(.+?)\*\*|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    const [token, bold, label, url] = match;
    fragment.append(text.slice(offset, match.index));
    if (bold) fragment.append(element('strong', bold));
    else fragment.append(link(label, url));
    offset = match.index + token.length;
  }
  fragment.append(text.slice(offset));
  return fragment;
}

function renderProfile(profile, ui) {
  const { name, title, affiliation, affiliationUrl, email, avatar, site = {} } = profile;
  root.lang = site.language || navigator.language;
  document.title = site.title || name;
  $('meta[name="description"]').content = site.description || '';
  $('meta[name="keywords"]').content = (site.keywords || []).join(', ');
  const canonical = site.url || new URL('.', location.href).href;
  $('link[rel="canonical"]').href = canonical;
  const metadata = {
    title: document.title, description: site.description, url: canonical,
    image: avatar && new URL(avatar, canonical).href, 'image:alt': name
  };
  for (const [key, value] of Object.entries(metadata)) {
    if (value) $('meta[property="og:' + key + '"]').content = value;
  }

  $('.mark').setAttribute('aria-label', name + ', ' + ui.labels.back);
  if (avatar) {
    $('.avatar').alt = name;
    // A new source URL must never inherit the previous portrait's thumbnails.
    if (ui.imageSources?.[avatar]) $('.avatar').srcset = ui.imageSources[avatar];
    $('.avatar').src = avatar;
  } else $('.portrait').hidden = true;
  $('h1').prepend(element('span', name, 'split-source'));
  $('.identity p').append(element('span', title, 'role'), element('br'), link(affiliation || '', affiliationUrl));
  $('.email').hidden = !email;
  if (email) {
    $('.email a').href = 'mailto:' + email;
    $('.email a').append(email);
  }
  addLinks($('.contacts'), profile.links, ui.links);
  showCitations(profile, ui);
  showGitHubStars(profile, ui);
  if (profile.wechat) enableWechat(profile.wechat, ui.labels);
  $('footer > span').textContent = '© ' + (site.copyrightYear || new Date().getFullYear()) + ' ' + name;
}

function interests(profile) {
  const list = Object.entries(profile.researchInterests || {}).map(([key, name]) => key + ' (' + name + ')');
  const fragment = document.createDocumentFragment();
  const format = new Intl.ListFormat(root.lang, { type: 'conjunction' });
  for (const { type, value } of format.formatToParts(list)) {
    fragment.append(type === 'element' ? element('strong', value, 'interest') : value);
  }
  return fragment;
}

function renderBiography(markdown, profile) {
  const text = markdown.replace(/\{\{(\w+)\}\}/g, (token, key) =>
    typeof profile[key] === 'string' ? profile[key] : token);
  for (const block of text.split(/\n\s*\n/)) {
    const callout = block.startsWith('> ');
    const p = element('p');
    const body = callout ? element('span') : p;
    if (callout) {
      p.className = 'opening';
      p.append(icon('announce'), body);
    }
    block.replace(/^> /, '').split('{{researchInterests}}').forEach((part, i) => {
      if (i) body.append(interests(profile));
      body.append(inline(part));
    });
    $('#about').append(p);
  }
}

function yearMonth(year, month) {
  return year + '.' + String(month).padStart(2, '0');
}

function timeTag(date) {
  const label = date.trim().replace(/(\d{4})\.(\d{1,2})/g, (_, year, month) => yearMonth(year, month))
    .replace(/\s+-\s+/g, ' – ');
  const tag = element('time', label);
  const start = label.match(/^\d{4}\.\d{2}/);
  if (start) tag.dateTime = start[0].replace('.', '-');
  return tag;
}

function listItems(markdown) {
  return markdown.split(/^[*-]\s+/m).slice(1).map(item => item.trim());
}

// News dates lead their entries. Award dates follow the description.
function renderTimeline(section, markdown) {
  const items = listItems(markdown).map(line => {
    const leading = line.match(/^(?:\*\*)?\[(\d{4}\.\d{1,2})\](?:\*\*)?\s*/);
    const trailing = line.match(/\s*·\s*(\d{4}\.\d{1,2})$/);
    const stamp = leading || trailing;
    const date = stamp ? timeTag(stamp[1]) : element('time');
    const description = element('span');
    description.append(inline(stamp ? line.replace(stamp[0], '') : line));
    const item = element('li');
    item.append(date, description);
    return { item, date: date.dateTime };
  });
  items.sort((a, b) => b.date.localeCompare(a.date));
  section.querySelector('ul').append(...items.map(entry => entry.item));
}

function renderHistory(list, text) {
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.trim().split('\n');
    const item = element('li');
    // An optional Markdown image belongs to this entry, even if it moves.
    const logo = lines[0].match(/^!\[[^\]]*\]\(([^)]+)\)\s*$/);
    if (logo) {
      lines.shift();
      const img = new Image(46, 46);
      img.className = 'org-logo';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove(), { once: true });
      img.src = 'content/' + logo[1];
      item.append(img);
    }
    const [summary, ...details] = lines;
    if (!summary) continue;
    const [heading, role, dates] = summary.split(/\s+·\s+/);
    if (dates) item.append(timeTag(dates));
    const title = element('h4');
    title.append(inline(heading));
    item.append(title);
    for (const line of [role, ...details]) {
      if (!line?.trim()) continue;
      const p = element('p');
      p.append(inline(line.trim()));
      item.append(p);
    }
    list.append(item);
  }
}

function renderGroups(section, markdown) {
  const history = section.id === 'experience';
  for (const group of markdown.split(/(?=^### )/m)) {
    if (!group.trim()) continue;
    const header = group.match(/^### (.+)$/m);
    if (header) {
      const title = element('h3', header[1].trim());
      if (history && section.querySelector('.history')) {
        const row = element('div', null, 'heading');
        row.append(title);
        section.append(row);
      } else section.append(title);
    }
    const body = group.replace(/^### .+$/m, '').trim();
    if (!body) continue;
    const list = element('ul');
    if (history) {
      list.className = 'history';
      renderHistory(list, body);
    } else {
      for (const entry of listItems(body)) {
        const item = element('li');
        item.append(inline(entry));
        const conference = item.querySelector('strong')?.textContent;
        if (conference) {
          for (const year of item.querySelectorAll('a')) {
            year.setAttribute('aria-label', conference + ' ' + year.textContent);
          }
        }
        list.append(item);
      }
    }
    section.append(list);
  }
}

function renderMarkdown(section, markdown) {
  const title = markdown.match(/^## (.+)$/m);
  if (title) section.querySelector('h2').textContent = title[1].trim();
  const body = markdown.replace(/^## .+$/m, '').trim();
  if (section.querySelector('ul')) renderTimeline(section, body);
  else renderGroups(section, body);
}

function renderPapers(publications, name, definitions) {
  const list = $('.papers');
  // The order in the source breaks ties within a year.
  for (const paper of publications.slice().sort((a, b) => b.year - a.year)) {
    const row = element('article');
    const venue = element('div', paper.venue, 'venue');
    venue.append(' ', element('time', paper.year));
    if (paper.note) venue.append(' ', element('em', paper.note));
    const title = element('h3');
    const primary = paper.links?.homepage || paper.links?.doi || paper.links?.paper || paper.links?.arxiv;
    title.append(link(paper.title.trim(), primary));
    const authors = element('p');
    // Keep each name, contribution mark and following comma on the same line.
    const names = paper.authors.split(/,\s+/);
    names.forEach((name, index) => {
      const author = element('span');
      author.append(inline(name));
      if (index < names.length - 1) author.append(',');
      if (index) authors.append(' ');
      authors.append(author);
    });
    const first = authors.textContent.split(',')[0].replace(/\*+$/, '').trim();
    row.toggleAttribute('data-first', paper.firstAuthor ?? first === name);
    row.append(venue, title, authors);
    const resources = element('div', null, 'resources');
    addLinks(resources, paper.links, definitions);
    for (const resource of resources.children) {
      resource.setAttribute('aria-label', resource.textContent + ' · ' + title.textContent);
    }
    if (resources.childElementCount) row.append(resources);
    list.append(row);
  }
}

// WeChat invitation links fit QR version 6-H (41 modules, 58 UTF-8 bytes).
// Encode only when opened. Level H leaves room for the small central mark.
function wechatMatrix(bytes) {
  const data = [0x40 | bytes.length >> 4];
  let prev = bytes.length;
  for (const byte of bytes) {
    data.push((prev & 15) << 4 | byte >> 4);
    prev = byte;
  }
  data.push((prev & 15) << 4);
  for (let i = 0; data.length < 60; i++) data.push(i % 2 ? 0x11 : 0xec);

  // Reed–Solomon in GF(256). Four blocks of 15 data and 28 check bytes.
  function product(a, b) {
    let result = 0;
    for (; b; b >>= 1) {
      if (b & 1) result ^= a;
      a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    }
    return result;
  }
  const generator = [1];
  for (let i = 0, root = 1; i < 28; i++, root = product(root, 2)) {
    generator.push(0);
    for (let j = generator.length - 1; j > 0; j--) generator[j] ^= product(generator[j - 1], root);
  }
  const stream = [];
  for (let block = 0; block < 4; block++) {
    const words = data.slice(15 * block, 15 * (block + 1));
    const parity = Array(28).fill(0);
    for (const byte of words) {
      const lead = parity.shift() ^ byte;
      parity.push(0);
      for (let i = 0; i < 28; i++) parity[i] ^= product(generator[i + 1], lead);
    }
    words.concat(parity).forEach((word, i) => { stream[4 * i + block] = word; });
  }

  const cells = Array.from({ length: 41 }, () => Array(41).fill(null));
  for (let i = 0; i < 41; i++) cells[6][i] = cells[i][6] = i % 2 === 0;
  // Reserve the three finders and separators. SVG draws the finders separately.
  for (const [x, y] of [[0, 0], [33, 0], [0, 33]]) {
    for (let i = y; i < y + 8; i++) cells[i].fill(false, x, x + 8);
  }
  for (let y = -2; y <= 2; y++) {
    for (let x = -2; x <= 2; x++) cells[y + 34][x + 34] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
  }
  // H, mask 4. Both copies of the format bits, followed by the fixed dark module.
  const format = 0x0762;
  for (let i = 0; i < 15; i++) {
    const y = i < 6 ? i : i < 8 ? i + 1 : i + 26;
    const x = i < 8 ? 40 - i : i === 8 ? 7 : 14 - i;
    cells[y][8] = cells[8][x] = Boolean((format >> i) & 1);
  }
  cells[33][8] = true;
  let index = 0, up = true;
  for (let right = 40; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let step = 0; step < 41; step++) {
      const y = up ? 40 - step : step;
      for (let x = right; x > right - 2; x--) {
        if (cells[y][x] !== null) continue;
        const bit = (stream[index >> 3] >> (7 - index % 8)) & 1;
        const mask = (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
        cells[y][x] = Boolean(bit) !== mask;
        index++;
      }
    }
    up = !up;
  }
  return cells;
}

function enableWechat(url, labels) {
  const bytes = new TextEncoder().encode(url);
  if (bytes.length > 58) {
    console.warn('WeChat link exceeds the QR code capacity.');
    return;
  }
  const dialog = $('#wechat-code');
  const button = element('button', labels.wechat, 'wechat');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', dialog.id);
  button.prepend(icon('wechat'));
  button.append(icon('scan'));
  $('.contacts').append(button);
  dialog.setAttribute('aria-label', labels.wechatCode);
  dialog.querySelector('button').setAttribute('aria-label', labels.closeWechat);
  const modules = dialog.querySelector('.modules');
  button.addEventListener('click', () => {
    if (!modules.hasAttribute('d')) {
      const dots = [];
      wechatMatrix(bytes).forEach((row, y) => row.forEach((dark, x) => {
        if (!dark || (Math.abs(x - 20) <= 4 && Math.abs(y - 20) <= 4)) return;
        dots.push('M' + (x + .15) + ' ' + (y + .15) + 'h.7v.7h-.7Z');
      }));
      modules.setAttribute('d', dots.join(''));
    }
    dialog.showModal();
  });
  dialog.addEventListener('click', () => dialog.close());
}

function browserId() {
  const key = 'homepage-visitor';
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const storage = window[name];
      const saved = storage.getItem(key);
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) return saved;
      const id = crypto.randomUUID();
      storage.setItem(key, id);
      return id;
    } catch { /* Try session storage if persistent storage is unavailable. */ }
  }
  return crypto.randomUUID();
}

function validViews(data) {
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      !Number.isSafeInteger(data.checkedAt) || data.checkedAt <= 0 ||
      data.checkedAt > Date.now() + 300000 || !Array.isArray(data.cities)) return false;
  const { today, total, todayUV, totalUV } = data;
  if (![today, total, todayUV, totalUV].every(n => Number.isSafeInteger(n) && n >= 0) ||
      today > total || todayUV > today || totalUV > total || todayUV > totalUV) return false;
  try {
    return viewDay(data, data.checkedAt) === data.date;
  } catch { return false; }
}

function viewDay(data, time = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: data.timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(time);
}

// Bind interactions once. Replacing a snapshot must not reset focus or close the popover.
function viewDisplay(config) {
  const traffic = $('.traffic');
  const button = $('.views');
  const card = $('#view-details');
  const pages = card.querySelector('.page-views');
  const figure = card.querySelector('figure');
  const caption = figure.querySelector('figcaption');
  const saved = element('time', null, 'view-saved');
  card.append(saved);
  $('.views-label').textContent = config.label;
  pages.firstElementChild.textContent = config.pages;
  pages.setAttribute('role', 'group');
  let map, loading, cities = [], visitors, pageViews, current, fromCache, rollover;

  // esbuild includes the module in script.js. Defer only the rendering work.
  async function loadMap() {
    if (map || loading) return;
    loading = true;
    try {
      const { createVisitorMap } = await import('./assets/visitor-map.js');
      map = createVisitorMap(figure.querySelector('svg'), caption, {
        mini: true, hint: config.mapHint, empty: config.mapEmpty
      });
      figure.hidden = false;
      map.set(cities);
    } catch {
      map = null;
      figure.hidden = true;
    } finally {
      loading = false;
    }
  }

  function label() {
    const parts = [visitors];
    if (fromCache) parts.push(saved.textContent);
    if (!card.hidden) {
      parts.push(pageViews);
      if (cities.length) parts.push(config.mapKeys);
    }
    button.setAttribute('aria-label', parts.join('. '));
  }

  function update(data, cached) {
    current = data;
    const today = viewDay(data) === data.date;
    fromCache = cached || !today;
    const format = n => n.toLocaleString(root.lang);
    const daily = today ? format(data.today) : '—';
    const dailyUV = today ? format(data.todayUV) : '—';
    const lifetime = format(data.total), lifetimeUV = format(data.totalUV);
    visitors = config.description.replace('{today}', dailyUV).replace('{total}', lifetimeUV);
    pageViews = config.pageDescription.replace('{today}', daily).replace('{total}', lifetime);
    button.querySelector('strong').textContent = dailyUV;
    button.querySelector('strong:last-child').textContent = lifetimeUV;
    pages.querySelector('strong').textContent = daily;
    pages.querySelector('strong:last-child').textContent = lifetime;
    pages.setAttribute('aria-label', pageViews);
    button.querySelector('use').setAttribute('href', fromCache ? '#clock' : '#eye');
    saved.hidden = !fromCache;
    if (fromCache) {
      saved.dateTime = new Date(data.checkedAt).toISOString();
      const when = new Intl.DateTimeFormat(root.lang, {
        timeZone: data.timeZone, month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', timeZoneName: 'short'
      }).format(data.checkedAt);
      saved.textContent = (config.saved || 'Saved {time}').replace('{time}', when);
    }
    cities = data.cities;
    if (map) map.set(cities);
    else caption.textContent = cities.length ? config.mapHint : config.mapEmpty;
    label();
    traffic.hidden = false;
    clearInterval(rollover);
    if (today) {
      rollover = setInterval(() => {
        if (viewDay(current) !== current.date) update(current, true);
      }, 60000);
    }
  }

  function show(open) {
    card.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      if (current && viewDay(current) !== current.date) update(current, true);
      loadMap();
    } else map?.clear();
    label();
  }
  traffic.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') show(true);
  });
  traffic.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !button.matches(':focus-visible')) show(false);
  });
  button.addEventListener('focus', () => {
    if (button.matches(':focus-visible')) show(true);
  });
  button.addEventListener('blur', () => show(false));
  button.addEventListener('click', event => {
    if (event.pointerType === 'mouse' || (event.detail && matchMedia('(hover: hover)').matches)) show(true);
    else show(card.hidden);
  });
  button.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    show(true);
    map?.step(event.key === 'ArrowRight' ? 1 : -1);
  });
  // Preserve the button's focus while inspecting a city on a touchscreen.
  card.addEventListener('pointerdown', event => event.preventDefault());
  document.addEventListener('pointerdown', event => {
    if (!card.hidden && !traffic.contains(event.target)) show(false);
  });
  document.addEventListener('keydown', event => {
    if (!card.hidden && event.key === 'Escape') show(false);
  });
  return update;
}

function showViews(config, homepage) {
  // Only count the published homepage, including direct links to index.html.
  const page = location.origin + location.pathname.replace(/\/index\.html$/, '/');
  if (!config?.endpoint || page !== homepage) return;

  const display = viewDisplay(config);
  const key = 'homepage-views:' + config.endpoint;
  let snapshot = validViews(config.snapshot) ? config.snapshot : null;
  try {
    const cached = JSON.parse(localStorage.getItem(key));
    if (validViews(cached) && (!snapshot || cached.checkedAt > snapshot.checkedAt)) snapshot = cached;
  } catch { /* Storage may be unavailable or corrupt. */ }
  if (snapshot) display(snapshot, true);

  // One ID for this load, including retries after timeouts and offline periods.
  let body, started, timer, busy = false, done = false, deferred = false, retries = 0;
  const delays = [3000, 10000];
  function finish() {
    done = true;
    clearTimeout(timer);
    window.removeEventListener('online', online);
    document.removeEventListener('visibilitychange', visible);
  }

  async function attempt() {
    if (busy || done) return;
    if (document.hidden || navigator.onLine === false) {
      deferred = true;
      return;
    }
    deferred = false;
    busy = true;
    clearTimeout(timer);
    timer = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), retries ? 12000 : 8000);
    let backoff = 0;
    try {
      if (!started) {
        started = Date.now();
        body = browserId() + '.' + crypto.randomUUID();
      }
      // An old tab coming back online should only read, never re-submit an expired event.
      const post = body && Date.now() - started < 3600000;
      const response = await fetch(post ? config.endpoint : new URL('stats', new URL(config.endpoint, location.href)), {
        method: post ? 'POST' : 'GET', body: post ? body : undefined,
        credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true, signal: controller.signal
      });
      if (response.status === 429) backoff = 60000;
      else if (response.status === 200) {
        const data = await response.json();
        data.checkedAt ??= Date.now();
        if (validViews(data)) {
          display(data, false);
          finish();
          try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* Session only. */ }
          return;
        }
      } else if (response.status < 500 && response.status !== 408) {
        // A filtered visit or a rejected request must not be replayed.
        finish();
        return;
      }
    } catch { /* Keep the most recent usable data while the network recovers. */ }
    finally {
      clearTimeout(timeout);
      busy = false;
    }

    if (retries < delays.length) {
      timer = setTimeout(() => { timer = null; attempt(); }, Math.max(delays[retries++], backoff));
    }
  }
  function visible() {
    if (!document.hidden && deferred) attempt();
  }
  function online() {
    if (!busy && !done) {
      retries = 0;
      attempt();
    }
  }
  window.addEventListener('online', online);
  document.addEventListener('visibilitychange', visible);
  attempt();
}

function showMetric({ target, source, config, storageKey, initial, request, parse, format }) {
  if (!target || !config || !source) return;
  const badge = element('span', null, 'count');
  const total = element('strong');
  const unit = element('span');
  const status = icon('clock');
  badge.append(total, unit, status);
  badge.hidden = true;
  target.append(badge);
  // A pointer can open the tooltip without giving the link keyboard focus.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && target.matches(':hover, :focus-visible')) {
      target.classList.add('dismissed');
    }
  });
  const resetTooltip = () => target.classList.remove('dismissed');
  target.addEventListener('pointerenter', resetTooltip);
  target.addEventListener('focus', resetTooltip);

  let snapshot = initial;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && format(saved) && (!snapshot || Date.parse(saved.checkedAt) > Date.parse(snapshot.checkedAt))) {
      snapshot = saved;
    }
  } catch { /* Private browsing may disable storage. */ }

  function display(cached) {
    if (!snapshot) return;
    const formatted = format(snapshot);
    if (!formatted) return;
    const checked = new Date(snapshot.checkedAt);
    const date = yearMonth(checked.getFullYear(), checked.getMonth() + 1);
    const when = (cached ? config.saved : config.checked).replace('{date}', date);
    total.textContent = formatted.text;
    unit.textContent = formatted.singular ? config.one : config.other;
    target.setAttribute('aria-label', [source.label, total.textContent, unit.textContent, when].join(' '));
    status.toggleAttribute('hidden', !cached);
    badge.hidden = false;
  }
  display(true);

  // Keep the count off the initial rendering path. Pause when the profile leaves view.
  const interval = config.refreshSeconds * 1000;
  if (!Number.isFinite(interval) || interval <= 0 || !request) return;
  let nearby = false, busy = false, next = 0, timer;
  async function refresh() {
    clearTimeout(timer);
    if (!nearby || document.hidden || busy) return;
    const wait = next - Date.now();
    if (wait > 0) {
      timer = setTimeout(refresh, wait);
      return;
    }
    busy = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(request, {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
      });
      if (!response.ok) throw new Error();
      const parsed = parse(await response.json());
      if (!parsed) throw new Error();
      snapshot = { ...parsed, checkedAt: new Date().toISOString() };
      display(false);
      try { localStorage.setItem(storageKey, JSON.stringify(snapshot)); } catch { /* Session only. */ }
    } catch {
      display(true);
    } finally {
      clearTimeout(timeout);
      busy = false;
      next = Date.now() + interval;
      if (nearby && !document.hidden) timer = setTimeout(refresh, interval);
    }
  }
  document.addEventListener('visibilitychange', refresh);
  function observeTarget() {
    if (!('IntersectionObserver' in window)) {
      nearby = true;
      refresh();
      return;
    }
    new IntersectionObserver(([entry]) => {
      nearby = entry.isIntersecting;
      refresh();
    }).observe(target);
  }
  if ('requestIdleCallback' in window) requestIdleCallback(observeTarget, { timeout: 1500 });
  else setTimeout(observeTarget, 0);
}

function showCitations(profile, ui) {
  const url = profile.links?.googleScholar;
  const config = ui.citations;
  const source = ui.links?.googleScholar;
  if (!config || !source || typeof url !== 'string' || !url.startsWith('https://scholar.google.com/citations?')) return;
  const author = new URL(url);
  const user = author.searchParams.get('user');
  if (!user) return;

  // Only the public author ID is needed. The first metric is Citations / All.
  author.hash = '';
  author.search = new URLSearchParams({ user, hl: 'en' });
  let request = null;
  try {
    request = new URL(config.endpoint);
    request.search = new URLSearchParams({ url: author.href, query: config.query, label: config.metric });
  } catch { request = null; }
  const valid = data => data?.user === user && Number.isSafeInteger(data.citations) &&
    data.citations >= 0 && Number.isFinite(Date.parse(data.checkedAt));
  showMetric({
    target: $('.contacts .scholar'),
    source,
    config,
    storageKey: 'citations:' + user,
    initial: valid(profile.scholarSnapshot) ? profile.scholarSnapshot : null,
    request,
    parse(data) {
      const value = String(data.value ?? '').trim();
      const citations = Number(value.replaceAll(',', ''));
      if (data.isError || data.label !== config.metric || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value) ||
          !Number.isSafeInteger(citations)) return null;
      return { user, citations };
    },
    format(data) {
      if (!valid(data)) return null;
      return { text: data.citations.toLocaleString(root.lang), singular: data.citations === 1 };
    }
  });
}

function showGitHubStars(profile, ui) {
  const url = profile.links?.github;
  const config = ui.stars;
  const source = ui.links?.github;
  if (!config || !source || typeof url !== 'string') return;
  let github;
  try { github = new URL(url); } catch { return; }
  if (github.origin !== 'https://github.com') return;
  const segments = github.pathname.split('/').filter(Boolean);
  if (segments.length !== 1) return;
  const user = segments[0];
  if (!/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(user)) return;

  let request = null;
  try {
    request = new URL(config.endpoint.replace('{user}', encodeURIComponent(user)));
    request.search = new URLSearchParams({ label: config.metric });
  } catch { request = null; }
  const compact = /^\d+(?:\.\d+)?[kMGT]$/i;
  const sameUser = value => typeof value === 'string' && value.toLowerCase() === user.toLowerCase();
  const valid = data => sameUser(data?.user) && Number.isFinite(Date.parse(data.checkedAt)) && (
    (Number.isSafeInteger(data.stars) && data.stars >= 0) ||
    (typeof data.stars === 'string' && compact.test(data.stars))
  );
  showMetric({
    target: $('.contacts .github'),
    source,
    config,
    storageKey: 'stars:' + user.toLowerCase(),
    initial: valid(profile.githubSnapshot) ? profile.githubSnapshot : null,
    request,
    parse(data) {
      const value = String(data.value ?? '').trim();
      if (data.isError || data.color === 'red' || data.label !== config.metric) return null;
      if (/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) {
        const stars = Number(value.replaceAll(',', ''));
        return Number.isSafeInteger(stars) ? { user, stars } : null;
      }
      if (compact.test(value)) return { user, stars: value };
      return null;
    },
    format(data) {
      if (!valid(data)) return null;
      return {
        text: typeof data.stars === 'number' ? data.stars.toLocaleString(root.lang) : data.stars,
        singular: data.stars === 1
      };
    }
  });
}

// Use live text ranges so matching words keep their links, wrapping and font styles.
function highlightMatches(papers, terms) {
  if (!CSS.highlights || !window.Highlight) return;
  CSS.highlights.delete('matches');
  if (!terms.length) return;
  const matches = new Highlight();
  for (const { row, fields } of papers) {
    if (row.hidden) continue;
    for (const field of fields) {
      const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.data.toLowerCase();
        // Some Unicode case mappings expand a character, invalidating DOM offsets.
        if (text.length !== node.length) continue;
        for (const term of terms) {
          for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length)) {
            const range = new Range();
            range.setStart(node, i);
            range.setEnd(node, i + term.length);
            matches.add(range);
          }
        }
      }
    }
  }
  CSS.highlights.set('matches', matches);
}

// Inspired by the moving refraction in Bilal Abdullah Gürşen's Glass Tabs
// (https://leibox.pantoria.cn/docs/animations/liquid-glass-tabs).
function navigationInk(nav, reduceMotion, compact) {
  const line = nav.querySelector('.indicator');
  const spark = nav.querySelector('.ink-spark');
  const words = [...nav.querySelectorAll('a span')];
  let left = 0, right = 0, frame = 0;

  function draw(start, end, thickness = 1) {
    left = start;
    right = end;
    line.style.transform = 'translateX(' + left + 'px) scale(' + (right - left) + ', ' + thickness + ')';
  }
  function stop() {
    cancelAnimationFrame(frame);
    nav.classList.remove('writing');
    for (const word of words) {
      word.style.removeProperty('transform');
      word.style.removeProperty('--tint');
    }
  }
  function ease(t) {
    const p = Math.min(1, Math.max(0, t));
    return p * p * (3 - 2 * p);
  }
  function pointTo(link, animate = false) {
    stop();
    if (compact.matches || !link) return;
    const x = link.offsetLeft, end = x + link.offsetWidth;
    const from = left, to = right;
    const distance = (x + end - from - to) / 2;
    const length = Math.abs(distance);
    if (!animate || reduceMotion.matches || !right || length < 1) return draw(x, end);

    // Move whole words inside fixed link hit areas. Measure once before the first frame.
    const labels = words.map(word => {
      const anchor = word.parentElement;
      const half = anchor.offsetWidth / 2;
      return { word, center: anchor.offsetLeft + half, radius: half + 52 };
    });
    const direction = Math.sign(distance);
    const duration = Math.min(560, 335 + length * .45);
    // The leading tip departs first. Limit the tail length even on a full-bar jump.
    const lag = Math.min(.23, 36 / length);
    const start = performance.now();
    nav.classList.add('writing');
    function write(now) {
      const t = Math.max(0, (now - start) / duration);
      if (t >= 1) {
        stop();
        draw(x, end);
        return;
      }
      const lead = ease(t / .8);
      const tail = ease((t - lag) / (.92 - lag));
      const recoil = direction * Math.min(4, length * .04) * Math.sin(Math.PI * ease((t - .67) / .33));
      const strength = Math.sin(Math.PI * t);
      draw(from + (x - from) * (direction > 0 ? tail : lead) + recoil,
        to + (end - to) * (direction > 0 ? lead : tail) + recoil, 1 - .38 * strength);
      const tip = (direction > 0 ? right : left) - 6;
      spark.style.transform = 'translateX(' + tip + 'px) scale(' + strength + ') rotate(' + (t * 180 * direction) + 'deg)';
      const focus = (left + right) / 2;
      for (const { word, center, radius } of labels) {
        const delta = center - focus;
        const gain = strength * ease(1 - Math.abs(delta) / radius);
        word.style.transform = gain
          ? 'translate(' + delta * gain * .09 + 'px,' + -2 * gain + 'px) scale(' + (1 + .12 * gain) + ')'
          : '';
        word.style.setProperty('--tint', gain * 80 + '%');
      }
      frame = requestAnimationFrame(write);
    }
    write(start);
  }
  const reset = () => pointTo(nav.querySelector('[aria-current]'));
  new ResizeObserver(reset).observe(nav);
  reduceMotion.addEventListener('change', reset);
  return pointTo;
}

// Canvas UI Particle Scroll via LeiBox. A foreground screen of paper and ink
// opens as its slot enters the viewport. The illustrations stay untouched.
function grainCurtains(sketches) {
  if (!CSS.supports('mask-image', 'linear-gradient(black, transparent)')) return () => {};
  const screens = sketches.map(sketch => sketch.querySelector('.grain-curtain'));
  const clamp = x => Math.max(0, Math.min(1, x));
  const bend = x => .1 * (x - .5) + .036 * Math.sin(8 * x + .6);
  let seeds;

  // Build a shared stippled edge once, from noise alone. Between its solid and
  // clear ends the mask travels 1.5 slot heights, the same distance as the ink.
  function prepare() {
    const tile = document.createElement('canvas');
    const width = tile.width = 256;
    const height = tile.height = width * 2.5;
    const ctx = tile.getContext('2d');
    if (!ctx) return false;
    const pixels = ctx.createImageData(width, height);
    for (let x = 0; x < width; x++) {
      const center = height / 2 + bend(x / width) * width;
      for (let y = 0; y < height; y++) {
        const density = clamp(.5 + (y - center) / (width * .28));
        if (!density) continue;
        const grain = density === 1 || density > Math.random() ? 1 : 0;
        pixels.data[(y * width + x) * 4 + 3] = 255 * (grain * .78 + density * .22);
      }
    }
    ctx.putImageData(pixels, 0, 0);
    const edge = 'url(' + tile.toDataURL() + ')';
    for (const screen of screens) screen.style.setProperty('--grain-edge', edge);
    seeds = Array.from({ length: 1540 }, (_, i) => {
      const x = .06 + .44 * (Math.random() + Math.random());
      return {
        x, y: Math.random(), bias: bend(x),
        drift: (Math.random() - .4) * .37,
        fall: .04 + Math.random() * .34,
        ink: i % 9 === 0 ? 2 : i % 4 === 0 ? 1 : 0
      };
    });
    return true;
  }

  return (box, index, headerBottom, remaining) => {
    const screen = screens[index];
    const upper = box.bottom - headerBottom;
    const lower = innerHeight - box.top;
    const fromTop = upper < lower;
    const visible = Math.min(upper, lower);
    // A print already inside an edge at the scroll limit never crosses it.
    const crosses = fromTop ? box.top - remaining < headerBottom : box.bottom + scrollY > innerHeight;
    // Leave a clear zone between the two edges, even with the compact menu open.
    const band = Math.min(innerHeight, upper + lower) * .42;
    const available = visible + (fromTop ? scrollY : remaining) - 16;
    const travel = Math.min(Math.max(box.height * 1.4, 160), band, available);
    if (!crosses || visible <= 0 || visible >= travel) {
      if (!screen.hidden) screen.hidden = true;
      return;
    }
    if (!seeds && !prepare()) return;
    const progress = visible / travel;
    const front = 1.5 * progress - .25;
    const paths = ['', '', ''];
    for (const seed of seeds) {
      const distance = seed.y - front;
      if (distance < -.075 || distance > .32) continue;
      const loose = clamp((distance + .075) / .395);
      const x = seed.x + seed.drift * loose + .035 * Math.sin(6 * loose + seed.y * 12) * loose;
      const y = seed.y + seed.bias + seed.fall * loose * loose;
      const layer = loose > .7 || distance < -.02 ? 0 : seed.ink;
      paths[layer] += 'M' + Math.round(1000 * x) + ' ' + Math.round(1000 * y) + 'h.1';
    }
    screen.classList.toggle('from-top', fromTop);
    if (index === 0) screen.style.setProperty('--paper-start', -(box.top + scrollY) + 'px');
    screen.style.setProperty('--shutter', (1 - progress) * 100 + '%');
    const layers = screen.firstElementChild.children;
    paths.forEach((d, i) => layers[i].setAttribute('d', d));
    if (screen.hidden) screen.hidden = false;
  };
}

// Liquid Call CTA motion reference: https://leibox.pantoria.cn/docs/animations/liquid-call-cta
function inkDrop(button, reduceMotion) {
  const water = button.querySelector('.more-water');
  const drop = water.querySelector('.more-drop');
  let hovering = false, recoil;
  function reset() {
    hovering = false;
    water.getAnimations?.({ subtree: true }).forEach(animation => animation.cancel());
    water.classList.remove('pulling');
    drop.style.opacity = 0;
  }
  function pull(event) {
    const direct = event.type === 'click';
    if (reduceMotion.matches || !drop.animate || (!direct && event.pointerType === 'touch')) return;
    const rect = water.getBoundingClientRect();
    const r = rect.height / 2;
    // Taps and keyboard activations have no exit trajectory. Lift a drop above the chevron.
    const x = direct ? rect.width - r * 1.25 : event.clientX - rect.left;
    const y = direct ? 0 : event.clientY - rect.top;
    // Project onto the capsule's centre line, including its two semicircular ends.
    const base = Math.max(r, Math.min(x, rect.width - r));
    const dx = x - base, dy = y - r;
    const d = Math.hypot(dx, dy);
    const scale = r / Math.max(r, d);
    const px = base + dx * scale, py = r + dy * scale;
    water.style.setProperty('--x', px + 'px');
    water.style.setProperty('--y', py + 'px');
    hovering = event.type === 'pointermove';
    water.classList.toggle('pulling', hovering || direct);
    if (hovering) {
      drop.style.transform = 'translate(' + px + 'px,' + py + 'px)';
      drop.style.opacity = Math.min(1, Math.max(0, d / r - .44) * 2);
      return;
    }
    // Let an outgoing bead finish independently, even if the pointer comes straight back.
    drop.style.opacity = 0;
    drop.style.removeProperty('transform');
    const bead = drop.cloneNode();
    water.append(bead);
    const at = (distance, size) =>
      'translate(' + (px + dx * distance / (d || 1)) + 'px,' +
        (py + dy * distance / (d || 1)) + 'px) scale(' + size + ')';
    // The meniscus filter already attenuates small drops. Fade only at the
    // very end so it doesn't erase the bead halfway through its flight.
    const flight = bead.animate([
      { transform: at(0, 1), opacity: 1 },
      { transform: at(8, .93), offset: .22 },
      { transform: at(16, .76), offset: .47 },
      { transform: at(21, .47), opacity: 1, offset: .86 },
      { transform: at(21.5, .36), opacity: 0 }
    ], { duration: 340, easing: 'linear', fill: 'both' });
    flight.onfinish = flight.oncancel = () => bead.remove();
    if (recoil?.playState === 'running') return;
    recoil = water.animate([
      { transform: 'none' }, { transform: 'scale(1.022, .96)' },
      { transform: 'scale(.993, 1.018)' }, { transform: 'none' }
    ], { duration: 350, easing: 'ease-out' });
    recoil.onfinish = () => {
      if (!hovering) water.classList.remove('pulling');
    };
  }
  button.addEventListener('pointermove', pull);
  button.addEventListener('pointerleave', pull);
  button.addEventListener('click', event => {
    if (!event.detail || event.pointerType === 'touch') pull(event);
  });
  button.addEventListener('pointercancel', reset);
  reduceMotion.addEventListener('change', reset);
}

// LeiBox Pixel Toggle (Zsolt Kacso). Both glyphs share a single SVG path.
function pixelSwitch(button, reduceMotion, choose) {
  const thumb = button.querySelector('.pixel-thumb');
  const path = thumb.querySelector('path');
  const moon = [], sun = [];
  for (let y = -7; y <= 7; y++) {
    for (let x = -7; x <= 7; x++) {
      const a = Math.abs(x), b = Math.abs(y);
      const crescent = Math.hypot(x + 1, y - 1) <= 6.2 && Math.hypot(x - 1.6, y + 1.6) > 5.4;
      if (crescent || Math.abs(x - 5) + Math.abs(y + 5) <= 1) moon.push([x, y]);
      const ray = (!a && b > 4) || (!b && a > 4) || (a === b && a >= 4 && a <= 5);
      if (ray || Math.hypot(x, y) <= 3.5) sun.push([x, y]);
    }
  }

  let position, frame, drag, dragged;
  function draw(day) {
    if (position === day) return;
    position = day;
    button.style.setProperty('--day', day);
    const spread = Math.sin(day * Math.PI);
    let pixels = '';
    for (let i = 0; i < Math.max(moon.length, sun.length); i++) {
      const [x, y] = moon[i] || sun[i];
      const [u, v] = sun[i] || moon[i];
      const size = (moon[i] && sun[i] ? 1 : moon[i] ? 1 - day : day) * (1 - spread * .28);
      if (size < .08) continue;
      const offset = 8.5 - size / 2;
      const left = offset + x + (u - x) * day + Math.cos(i * 2.4) * spread * 3;
      const top = offset + y + (v - y) * day + Math.sin(i * 2.4) * spread * 3;
      const side = +size.toFixed(2);
      pixels += 'M' + (+left.toFixed(2)) + ' ' + (+top.toFixed(2)) + 'h' + side + 'v' + side + 'h-' + side + 'Z';
    }
    path.setAttribute('d', pixels);
  }

  function slide(day, animate) {
    cancelAnimationFrame(frame);
    if (!animate || reduceMotion.matches || day === position) return draw(day);
    const from = position;
    const duration = 170 + 270 * Math.abs(day - from);
    const start = performance.now();
    const move = now => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      // Short acceleration, then the scattered pixels settle gently into the new glyph.
      draw(from + (day - from) * (1 - (1 - t) ** 3 * (1 + 2 * t)));
      if (t < 1) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
  }

  function start(event) {
    if (!event.isPrimary || event.button !== 0) return;
    dragged = false;
    drag = { id: event.pointerId, x: event.clientX, start: position, width: thumb.offsetWidth };
    button.setPointerCapture(event.pointerId);
  }
  button.addEventListener('pointerdown', start);
  button.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dx = event.clientX - drag.x;
    if (!dragged && Math.abs(dx) < 4) return;
    dragged = true;
    cancelAnimationFrame(frame);
    draw(Math.max(0, Math.min(1, drag.start + dx / drag.width)));
  });
  button.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    if (dragged) choose(position >= .5);
  });
  button.addEventListener('lostpointercapture', () => {
    if (drag) slide(Number(root.dataset.theme === 'light'), true);
    drag = null;
  });
  button.addEventListener('click', event => {
    if (!dragged || !event.detail) choose(root.dataset.theme === 'dark');
    dragged = false;
  });
  reduceMotion.addEventListener('change', () => slide(Number(root.dataset.theme === 'light'), false));
  return { slide, start };
}

function enableBackToTop(label, reduceMotion) {
  const ghost = $('.companion');
  ghost.setAttribute('aria-label', label);
  // Leave the flame off the initial request path. Its CSS also respects reduced motion.
  window.addEventListener('scroll', () => ghost.classList.add('primed'), { passive: true, once: true });

  // Scroll back to the top at a constant speed (px/s) from any depth, keeping
  // a brief minimum burn on short hops so the ignition animation isn't clipped.
  const speed = 3500;
  const minBurn = 550;
  const stopKeys = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
  let frame = 0, coolTimer = 0, startY = 0, started = 0, expected = null;

  function stopListeners() {
    window.removeEventListener('wheel', interrupt);
    window.removeEventListener('touchstart', interrupt);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('hashchange', interrupt);
  }
  function extinguish() {
    clearTimeout(coolTimer);
    coolTimer = 0;
    ghost.classList.remove('returning');
  }
  function finish(immediate = false) {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      expected = null;
      stopListeners();
    }
    if (immediate) return extinguish();
    const remaining = minBurn - (performance.now() - started);
    if (remaining > 0) {
      clearTimeout(coolTimer);
      coolTimer = setTimeout(extinguish, remaining);
    } else {
      extinguish();
    }
  }
  function interrupt() { finish(true); }
  function onPointerDown(event) {
    if (!ghost.contains(event.target)) interrupt();
  }
  function onKeyDown(event) {
    if (stopKeys.has(event.key)) interrupt();
  }
  function step(now) {
    // Stop if the reader drags the scrollbar or another jump moves the page elsewhere.
    if (expected != null && (scrollY > expected + 12 || Math.abs(scrollY - expected) > 48)) return interrupt();
    const next = Math.max(0, startY - (Math.max(0, now - started) * speed) / 1000);
    window.scrollTo({ top: next, behavior: 'instant' });
    expected = scrollY;
    if (next <= 0 || scrollY <= 0) return finish(false);
    frame = requestAnimationFrame(step);
  }

  ghost.addEventListener('click', event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (reduceMotion.matches) return;
    event.preventDefault();
    if (scrollY <= 1 || frame) return;
    clearTimeout(coolTimer);
    coolTimer = 0;
    window.scrollTo({ top: scrollY, behavior: 'instant' });
    startY = scrollY;
    expected = null;
    started = performance.now();
    ghost.classList.add('primed', 'returning');
    window.addEventListener('wheel', interrupt, { passive: true });
    window.addEventListener('touchstart', interrupt, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', interrupt);
    frame = requestAnimationFrame(step);
  });
  reduceMotion.addEventListener('change', interrupt);
}

// Keep the source selectable and position the temporary glyphs at the font's
// actual advances. In particular the italic headings and "Ya" need kerning.
function splitText(source, delay) {
  const text = source.firstChild;
  const heading = source.parentElement;
  const name = heading.matches('h1');
  if (!text || source.getClientRects().length !== 1) return;
  const layer = element('span', null, 'split-letters');
  layer.setAttribute('aria-hidden', 'true');
  const letters = [];
  let beat = 0;
  for (const { segment, index } of new Intl.Segmenter().segment(text.data)) {
    if (!segment.trim()) {
      beat += .65; // a short pause between given name and surname
      continue;
    }
    const range = new Range();
    range.setStart(text, index);
    range.setEnd(text, index + segment.length);
    const letter = element('span');
    letter.dataset.letter = segment;
    layer.append(letter);
    letters.push({ letter, range, beat });
    beat++;
  }
  if (!letters.length) return;
  const step = Math.min(name ? 43 : 32, 330 / beat);
  for (const item of letters) item.letter.style.animationDelay = delay + step * item.beat + 'ms';

  // Reposition only if the web font replaces the fallback during the entrance.
  function align() {
    if (source.getClientRects().length !== 1) return finish();
    const left = heading.getBoundingClientRect().left;
    const positions = letters.map(({ range }) => range.getBoundingClientRect().left - left);
    letters.forEach(({ letter }, i) => { letter.style.translate = positions[i] + 'px'; });
  }
  const layout = new ResizeObserver(align);
  function finish() {
    layout.disconnect();
    layer.remove();
  }
  layer.lastElementChild.addEventListener('animationend', finish);
  layer.lastElementChild.addEventListener('animationcancel', finish);
  align();
  source.before(layer);
  layout.observe(heading);
}

function textEntrances(reduceMotion) {
  const pending = new Map();
  const active = new Set();
  const ease = 'cubic-bezier(.2,.76,.28,1)';
  const lift = { opacity: .72, transform: 'translateY(3px)' };
  const focus = { opacity: .66, filter: 'blur(.085em)' };
  const underline = { backgroundSize: '0% 100%' };

  // Leave the resting colours and metrics to the stylesheet, including hover,
  // search and dark mode. Keep a handle only while an entrance is in progress.
  function play(node, frames, duration, delay, easing = ease) {
    if (!node) return;
    const move = node.animate(Array.isArray(frames) ? frames : [frames, {}], {
      duration, delay, fill: 'backwards', easing
    });
    active.add(move);
    move.onfinish = move.oncancel = () => active.delete(move);
  }
  function finish(container) {
    for (const move of active) {
      if (!container || container.contains(move.effect.target)) move.cancel();
    }
  }

  function reveal(node, delay) {
    const find = selector => node.querySelector(selector);
    if (node.matches('.identity')) {
      node.classList.add('signing');
      if (Intl.Segmenter) splitText(find('.split-source'), 0);
      play(find('.role'), focus, 420, 115);
      play(find('a'), { opacity: .68 }, 340, 190);
    } else if (node.matches('h2')) {
      node.classList.remove('at-edge');
      const label = find('.split-source');
      if (label) return splitText(label, delay);
      const ink = { opacity: .26, filter: 'blur(.16em)', color: 'var(--accent)' };
      [...node.children].forEach((word, i) => play(word, ink, 465, delay + Math.min(i, 3) * 55));
    } else if (node.matches('#about p')) {
      const terms = node.querySelectorAll('.interest');
      if (!terms.length) return play(node, { opacity: .82, transform: 'translateY(2px)' }, 350, delay);
      // The three coloured annotations follow the text, even across a line break.
      terms.forEach((term, i) => play(term, { ...underline, opacity: .73 }, 470, delay + 80 * i));
    } else if (node.matches('#updates li, #awards li')) {
      // Run a short brush stroke through the key phrase, leaving the rule still.
      // Extra rows already have their own movement when the news expands.
      if (!node.classList.contains('extra')) {
        play(find('time'), { opacity: .7, transform: 'translateX(-3px)' }, 310, delay);
        play(find('span'), { opacity: .77 }, 340, delay + 30);
      }
      const key = find('strong');
      if (key) {
        play(key, [
          { ...underline, backgroundPosition: '0% 50%', easing: 'ease-out' },
          { backgroundSize: '100% 100%', backgroundPosition: '0% 50%', color: 'var(--entry-ink)', offset: .44 },
          { backgroundSize: '100% 100%', backgroundPosition: '100% 50%', offset: .57, easing: 'ease-in-out' },
          { ...underline, backgroundPosition: '100% 50%' }
        ], 510, delay + 45, 'linear');
      } else {
        play(find('a'), { backgroundSize: '0% .37em' }, 380, delay + 45);
      }
    } else if (node.matches('article')) {
      // Filters and live search own the paper layout during interaction.
      const title = find('h3');
      if (title.getAnimations().length || $('#lookup input').value.trim()) return;
      play(find('.venue'), { opacity: .68, color: 'var(--accent)' }, 300, delay);
      play(title, lift, 375, delay + 32);
      play(find('p strong'), underline, 435, delay + 94);
    } else if (node.matches('.history li')) {
      play(find('h4'), lift, 360, delay);
      play(find('p'), { opacity: .72, color: 'var(--blue)' }, 350, delay + 50);
    } else if (node.matches('#services li')) {
      play(find('strong'), [{ opacity: .7 }, { color: 'var(--accent)', offset: .4 }, {}], 365, delay);
    } else if (node.matches('footer > span')) {
      play(node, lift, 350, delay);
    } else {
      play(node, focus, 365, delay);
    }
  }

  // Schedule in the same frame as the margin art. Batch geometry reads first.
  function update(headerBottom, travel) {
    if (!pending.size) return;
    const bottom = innerHeight;
    const clipped = [];
    function visible(node) {
      const box = node.getBoundingClientRect();
      // During an anchor jump, animate only content in the landing viewport.
      if (box.bottom <= headerBottom + travel || box.top >= bottom + travel) return false;
      const height = Math.min(box.bottom, bottom) - Math.max(box.top, headerBottom);
      if (height <= 0) return false;
      if (node.matches('h2') && height < Math.min(22, box.height * .65)) {
        clipped.push(node);
        return false;
      }
      return true;
    }
    const batches = [];
    for (const [section, group] of pending) {
      if (!visible(section)) continue;
      const batch = [...group.entries].filter(visible);
      if (!batch.length) continue;
      for (const entry of batch) group.entries.delete(entry);
      if (!group.entries.size) pending.delete(section);
      batches.push({ group, batch });
    }
    for (const title of clipped) title.classList.add('at-edge');
    // Keep rows in order across frames. Compress the intervals on dense lists
    // instead of starting the last few awards at the same instant.
    const now = performance.now();
    let lead = 0;
    for (const { group, batch } of batches) {
      const hasTitle = batch[0].matches('h2');
      let delay = hasTitle ? lead : Math.max(lead, group.next - now);
      const rows = batch.length - Number(hasTitle);
      const space = 330 - delay - (hasTitle ? 80 : 0);
      const step = Math.min(group.step, space / Math.max(1, rows));
      for (const entry of batch) {
        reveal(entry, delay);
        delay += entry.matches('h2') ? 80 : step;
      }
      group.next = now + delay;
      if (hasTitle) lead = Math.min(lead + 74, 148);
    }
  }

  const enabled = !reduceMotion.matches && root.animate;
  function track(section, selector, step = 0) {
    if (!enabled) return;
    pending.set(section, { entries: new Set(section.querySelectorAll(selector)), next: 0, step });
  }
  track($('.profile'), '.identity');
  for (const section of document.querySelectorAll('main section:not([hidden])')) {
    const title = section.querySelector('h2');
    if (section.matches('#news, #awards') && Intl.Segmenter && title.textContent) {
      title.replaceChildren(element('span', title.textContent, 'split-source'));
    } else {
      title.replaceChildren(...title.textContent.split(/(\s+)/).map(part =>
        part.trim() ? element('span', part, part === '&' ? 'ampersand' : '') : part));
    }
    const step = section.matches('#news, #awards, #services') ? 29 : 48;
    track(section, 'h2, #about p, #updates li, article, #experience h3, .history li, #awards li, #services h3, #services li', step);
  }
  track($('footer'), ':scope > span');
  reduceMotion.addEventListener('change', () => {
    pending.clear();
    document.querySelectorAll('h2.at-edge').forEach(title => title.classList.remove('at-edge'));
    finish();
  }, { once: true });
  window.addEventListener('beforeprint', () => finish());
  $('main').addEventListener('focusin', event => {
    if (active.size) finish(event.target.closest('li, p, article') || event.target);
  });
  return { update, finish };
}

function enableControls(ui) {
  const labels = ui.labels;
  const theme = $('.theme');
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const compact = matchMedia('(max-width: 46rem)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const textMotion = textEntrances(reduceMotion);
  enableBackToTop(labels.back, reduceMotion);

  let preference;
  try { preference = localStorage.getItem('theme'); } catch { /* Storage may be disabled. */ }
  let switching;
  const toggle = pixelSwitch(theme, reduceMotion, day => {
    const next = day ? 'light' : 'dark';
    // A short drag springs back without overriding the system preference.
    if (next === root.dataset.theme) return toggle.slide(Number(day), true);
    preference = next;
    updateTheme(true);
    try { localStorage.setItem('theme', preference); } catch { /* Session only. */ }
  });
  function interrupt(event) {
    switching?.skipTransition();
    // During a root snapshot some browsers hit only <html>. Restore the actual
    // switch's pointer capture so rapid taps and drags aren't swallowed.
    if (event.target === root && theme.contains(document.elementFromPoint(event.clientX, event.clientY))) {
      toggle.start(event);
    }
  }
  function updateTheme(animate = false) {
    const dark = preference === 'dark' || (preference !== 'light' && systemDark.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    theme.setAttribute('aria-label', dark ? labels.light : labels.dark);
    toggle.slide(dark ? 0 : 1, animate);
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = dark ? '#121923' : '#ffffff';
    }
    // Commit the control state immediately. A delayed snapshot always paints the latest choice.
    const paint = () => root.classList.toggle('dark', root.dataset.theme === 'dark');
    if (!animate || switching || reduceMotion.matches || !document.startViewTransition ||
        !CSS.supports('mask-image', 'radial-gradient(black, transparent)')) {
      switching?.skipTransition();
      paint();
      return;
    }
    // Center the light front on the switch in either header layout.
    const rect = theme.getBoundingClientRect();
    root.style.setProperty('--origin-x', rect.left + rect.width / 2 + 'px');
    root.style.setProperty('--origin-y', rect.top + rect.height / 2 + 'px');
    switching = document.startViewTransition(paint);
    document.addEventListener('pointerdown', interrupt, true);
    // Skipping before the snapshot is ready rejects ready, but still finishes the update.
    switching.ready.catch(() => {});
    switching.finished.then(() => {
      document.removeEventListener('pointerdown', interrupt, true);
      root.style.removeProperty('--origin-x');
      root.style.removeProperty('--origin-y');
      switching = null;
    });
  }
  updateTheme();
  theme.hidden = false;
  systemDark.addEventListener('change', () => updateTheme());

  const finePointer = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 55rem)');

  // Keep the same anchors in the narrow menu and the desktop navigation.
  const menu = $('.menu');
  const nav = $('#navigation');
  nav.setAttribute('aria-label', labels.sections);
  for (const section of document.querySelectorAll('main section:not([hidden])')) {
    const item = element('a');
    item.append(element('span', ui.navigation[section.id] || section.querySelector('h2').textContent));
    item.href = '#' + section.id;
    nav.append(item);
  }
  const links = [...nav.querySelectorAll('a')];
  const sections = links.map(link => $(link.hash));
  const pointTo = navigationInk(nav, reduceMotion, compact);
  const filterBar = $('.filters');

  function alignIndicator() {
    const active = filterBar.querySelector('[aria-pressed="true"]');
    if (!active) return;
    const line = filterBar.querySelector('.indicator');
    line.style.transform = 'translateX(' + active.offsetLeft + 'px) scaleX(' + active.offsetWidth + ')';
  }
  new ResizeObserver(alignIndicator).observe(filterBar);

  function setMenu(open) {
    menu.setAttribute('aria-expanded', open);
    menu.setAttribute('aria-label', open ? labels.closeMenu : labels.openMenu);
    if (open) links[0].focus({ preventScroll: true });
  }
  menu.setAttribute('aria-label', labels.openMenu);
  menu.hidden = false;
  menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
  compact.addEventListener('change', () => setMenu(false));
  document.addEventListener('click', event => {
    if (menu.getAttribute('aria-expanded') === 'true' && !menu.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });
  $('header').addEventListener('focusout', event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(false);
  });

  // Choose one order per page load, independent of filters and viewport changes.
  const prints = (ui.illustrations || []).slice();
  for (let i = prints.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [prints[i], prints[j]] = [prints[j], prints[i]];
  }

  const narrow = matchMedia('(max-width: 54.99rem)');
  const phone = matchMedia('(max-width: 36rem)');
  // Observe the strokes themselves. The longest ones extend well past the artwork.
  const inkObserver = 'IntersectionObserver' in window && new IntersectionObserver(entries => {
    for (const entry of entries) {
      entry.target.classList.toggle('drawing', entry.isIntersecting);
    }
  });
  const pattern = $('#marginalia').content.firstElementChild;
  const sketches = prints.map(({ image, ink }, index) => {
    const sketch = pattern.cloneNode(true);
    sketch.dataset.ink = ink;
    const img = new Image(320, 320);
    img.alt = '';
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.loading = index === 0 ? 'eager' : 'lazy';
    img.sizes = index === 0
      ? '(max-width: 31rem) 26vw, (max-width: 46rem) 112px, (max-width: 54.99rem) 144px, 192px'
      : '(max-width: 31rem) 74px, (max-width: 54.99rem) 88px, 180px';
    img.srcset = image + '-mini.webp 160w, ' + image + '-small.webp 320w';
    img.src = image + '-small.webp';
    sketch.append(img);
    if (inkObserver) {
      sketch.classList.add('observed');
      sketch.querySelectorAll('.thread').forEach(line => inkObserver.observe(line));
    }
    return sketch;
  });
  const revealPrint = grainCurtains(sketches);
  reduceMotion.addEventListener('change', scheduleSection);

  function placeSketches() {
    const rows = document.querySelectorAll('.papers article:not([hidden])');
    // Leave at least two papers between the last mark and the education heading.
    const after = count => rows.length >= count + 2 ? rows[count] : null;
    const publications = $('#publications .heading');
    const education = $('#experience .heading');
    // In two columns the margin starts below the contact links. In one column
    // the byline and footer provide the first and last spaces instead.
    const slots = narrow.matches
      ? [$('.profile'), phone.matches ? after(1) : publications, after(4), after(8), education,
         phone.matches ? $('#awards .heading') : $('#experience .history:last-child li:last-child'), $('footer')]
      : [publications, after(3), after(6), after(9), education,
         $('#experience .heading:has(h3)'), $('#services .heading')];
    sketches.forEach((sketch, i) => {
      const slot = slots[i];
      if (sketch.parentElement === slot) return;
      if (slot) slot.append(sketch);
      else sketch.remove();
    });
    scheduleSection();
  }

  const progress = $('.progress');
  const nativeProgress = CSS.supports('animation-timeline: scroll(root block)');
  const masthead = $('header');
  // The chapter marks share the reading line used by the active navigation item.
  const stops = links.map(link => {
    const dot = element('span', null, 'checkpoint');
    progress.before(dot);
    const preview = () => dot.classList.toggle('preview',
      link.matches(':focus-visible') || (finePointer.matches && link.matches(':hover')));
    for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) link.addEventListener(event, preview);
    return dot;
  });
  const readingLine = () => Math.max(narrow.matches ? 120 : 192, innerHeight * .23);
  function positionStops() {
    const travel = Math.max(1, root.scrollHeight - innerHeight);
    const line = readingLine();
    const fractions = sections.map(section => (section.getBoundingClientRect().top + scrollY - line) / travel);
    stops.forEach((dot, i) => {
      // The first and last positions already have the ends of the progress bar.
      dot.classList.toggle('endpoint', fractions[i] <= 0 || fractions[i] >= 1);
      dot.style.left = 'clamp(6px, ' + (100 * fractions[i]) + '%, 100% - 6px)';
    });
    scheduleSection();
  }
  let activeSketch;
  let activeIndex = -1;
  let atEnd = false;
  let pending = false;
  // A smooth anchor jump is one pen stroke, regardless of the chapters it crosses.
  let destination = -1, releaseTimer, landing = null;
  function releaseDestination() {
    if (landing === null) return;
    clearTimeout(releaseTimer);
    destination = -1;
    landing = null;
    scheduleSection();
  }
  masthead.addEventListener('click', event => {
    if (event.defaultPrevented || event.metaKey || event.altKey ||
        event.ctrlKey || event.shiftKey) return;
    const link = event.target.closest('a');
    if (!link) return;
    destination = links.indexOf(link);
    const section = sections[destination];
    landing = 0;
    if (section) {
      const inset = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
      const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
      landing = section.getBoundingClientRect().top + scrollY - inset - margin;
    }
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(releaseDestination, 1400);
    scheduleSection();
  });
  window.addEventListener('scrollend', releaseDestination);
  window.addEventListener('wheel', releaseDestination, { passive: true });
  window.addEventListener('touchstart', releaseDestination, { passive: true });
  const companion = $('.companion');
  companion.addEventListener('click', releaseDestination);
  function syncSection() {
    pending = false;
    if (!links.length) return;
    // A little travel in the reverse direction prevents trackpad bounce from
    // toggling the same underline, accent or end-of-page selection every frame.
    const buffer = 14;
    const remaining = root.scrollHeight - innerHeight - scrollY;
    atEnd = remaining <= (atEnd ? 20 : 2);
    const line = readingLine();
    // Several short sections can share the last scroll position. Keep the clicked anchor.
    const target = atEnd ? links.findIndex(link => link.hash === location.hash) : -1;
    let index;
    if (atEnd) {
      const visible = target >= 0 && sections[target].getBoundingClientRect().top >= nav.offsetHeight;
      index = visible ? target : links.length - 1;
    } else {
      index = Math.max(0, sections.findLastIndex((section, i) =>
        section.getBoundingClientRect().top <= line + (i === activeIndex ? buffer : 0)));
    }
    // Read the nearest ink colour without moving the illustrations.
    const boxes = sketches.map(item => item.isConnected && item.getBoundingClientRect());
    const sketch = sketches.findLast((item, i) => boxes[i] &&
      (atEnd || boxes[i].top <= line + 30 + (item === activeSketch ? buffer : 0)));
    if (!reduceMotion.matches) {
      const headerBottom = masthead.getBoundingClientRect().bottom;
      const end = companion.classList.contains('returning') ? 0 : landing;
      const travel = end === null ? 0 : Math.max(-scrollY, Math.min(remaining, end - scrollY));
      textMotion.update(headerBottom, travel);
      boxes.forEach((box, i) => { if (box) revealPrint(box, i, headerBottom, remaining); });
    }
    if (!nativeProgress) {
      const fraction = Math.min(1, Math.max(0, scrollY / Math.max(1, root.scrollHeight - innerHeight)));
      progress.style.transform = 'translateX(' + (fraction - 1) * 100 + '%)';
    }
    // Keep one ink colour through a long jump instead of flashing each in between.
    if (activeSketch !== sketch && (destination < 0 || destination === index)) {
      activeSketch?.classList.remove('current');
      sketch?.classList.add('current');
      masthead.dataset.ink = sketch?.dataset.ink || '';
      activeSketch = sketch;
    }
    if (destination >= 0) index = destination;
    if (activeIndex === index) return;
    const animate = activeIndex >= 0;
    links[activeIndex]?.removeAttribute('aria-current');
    activeIndex = index;
    links[index].setAttribute('aria-current', 'location');
    stops.forEach((dot, i) => dot.classList.toggle('passed', i <= index));
    pointTo(links[index], animate);
  }
  function scheduleSection() {
    if (!pending) requestAnimationFrame(syncSection);
    pending = true;
  }
  narrow.addEventListener('change', placeSketches);
  phone.addEventListener('change', placeSketches);
  const pageResize = new ResizeObserver(positionStops);
  pageResize.observe(document.body);
  pageResize.observe(masthead);
  window.addEventListener('scroll', () => {
    // A captured viewport is stale as soon as the reader moves.
    switching?.skipTransition();
    scheduleSection();
  }, { passive: true });
  window.addEventListener('resize', () => {
    switching?.skipTransition();
    positionStops();
  });
  window.addEventListener('pageshow', scheduleSection);
  window.addEventListener('hashchange', scheduleSection);

  const copy = $('.copy');
  const email = $('.email a');
  const feedback = $('.feedback');
  let resetCopy;
  copy.title = labels.copy;
  copy.setAttribute('aria-label', labels.copy);
  copy.hidden = !navigator.clipboard?.writeText;
  copy.addEventListener('click', async () => {
    clearTimeout(resetCopy);
    try {
      await navigator.clipboard.writeText(email.textContent.trim());
      copy.querySelector('use').setAttribute('href', '#check');
      feedback.textContent = labels.copied;
    } catch {
      const selection = window.getSelection();
      selection.selectAllChildren(email);
      feedback.textContent = labels.selected;
    }
    resetCopy = setTimeout(() => {
      feedback.textContent = '';
      copy.querySelector('use').setAttribute('href', '#copy');
    }, 2200);
  });

  const more = $('.more');
  const updates = $('#updates');
  const extra = [...updates.children].slice(ui.newsLimit);
  const [openLabel, closeLabel] = more.querySelectorAll('.more-label span');
  openLabel.textContent = labels.allNews.replace('{count}', updates.children.length);
  closeLabel.textContent = labels.lessNews;
  closeLabel.setAttribute('aria-hidden', 'true');
  extra.forEach((item, index) => {
    item.classList.add('extra');
    item.style.setProperty('--step', Math.min(index, 5));
    item.hidden = true;
    item.inert = true;
  });
  more.hidden = !extra.length;
  if (extra.length) inkDrop(more, reduceMotion);
  let reveal;
  function showNews(all) {
    // Measure before cancelling so a second click reverses from the current height.
    const animate = !reduceMotion.matches && updates.animate;
    const from = animate && updates.getBoundingClientRect().height;
    if (reveal) {
      reveal.onfinish = null;
      reveal.cancel();
      reveal = null;
    }
    more.setAttribute('aria-expanded', all);
    openLabel.setAttribute('aria-hidden', all);
    closeLabel.setAttribute('aria-hidden', !all);
    for (const item of extra) {
      if (all) item.hidden = false;
      item.inert = !all;
    }
    const finish = () => {
      if (!all) extra.forEach(item => { item.hidden = true; });
      updates.classList.remove('revealing');
      reveal = null;
      scheduleSection();
    };
    if (!animate || !extra.length) return finish();
    // Keep rows laid out while closing so their fade can reverse without a flash.
    const to = all ? updates.getBoundingClientRect().height : extra[0].offsetTop;
    if (Math.abs(from - to) <= 1) return finish();
    updates.classList.add('revealing');
    reveal = updates.animate({ height: [from + 'px', to + 'px'] }, {
      duration: all ? 360 : 250, easing: 'cubic-bezier(.22,.8,.22,1)'
    });
    reveal.onfinish = finish;
    scheduleSection();
  }
  more.addEventListener('click', () => showNews(more.getAttribute('aria-expanded') === 'false'));
  reduceMotion.addEventListener('change', () => {
    if (reduceMotion.matches) {
      reveal?.finish();
      switching?.skipTransition();
    }
  });

  // The light stays behind the type. Sample the active row at most once per frame.
  const list = $('.papers');
  let lightFrame;
  list.addEventListener('pointermove', event => {
    if (!finePointer.matches || reduceMotion.matches || event.pointerType === 'touch') return;
    cancelAnimationFrame(lightFrame);
    const row = event.target.closest('article');
    if (!row) return;
    lightFrame = requestAnimationFrame(() => {
      const rect = row.getBoundingClientRect();
      row.style.setProperty('--light-x', (event.clientX - rect.left) + 'px');
      row.style.setProperty('--light-y', (event.clientY - rect.top) + 'px');
    });
  });

  // Index the rendered entries once. Search and authorship filters compose.
  const papers = [...list.children].map(row => {
    const fields = [row.querySelector('h3'), row.querySelector('p'), row.querySelector('.venue')];
    return {
      row, fields,
      first: row.hasAttribute('data-first'),
      shared: fields[1].textContent.includes('*'),
      text: fields.map(el => el.textContent).join(' ').toLowerCase()
    };
  });
  const filters = [...filterBar.querySelectorAll('[data-filter]')];
  const find = $('.find');
  const searchBox = $('#lookup');
  const query = $('#lookup input');
  const result = $('.result');
  const status = result.querySelector('[role="status"]');
  const reset = result.querySelector('button');
  const url = new URL(location.href);
  let firstOnly = url.searchParams.get('author') === 'first';
  query.value = url.searchParams.get('q') || '';

  const shifts = new Set();
  function cancelShifts() {
    for (const move of shifts) move.cancel();
    shifts.clear();
  }
  reduceMotion.addEventListener('change', cancelShifts);

  // Follow surviving papers a short distance. Never translate the margin artwork.
  function settlePapers(before) {
    const visible = papers.filter(paper => !paper.row.hidden);
    const boxes = visible.map(({ row }) => row.getBoundingClientRect());
    let order = 0;
    visible.forEach(({ row }, i) => {
      const { top, bottom } = boxes[i];
      if (bottom < 0 || top > innerHeight) return;
      const distance = before.has(row) ? before.get(row) - top : 10;
      if (Math.abs(distance) < 1) return;
      const shift = Math.max(-16, Math.min(16, distance));
      const delay = Math.min(order++, 4) * 22;
      for (const child of row.children) {
        if (child.classList.contains('sketch')) continue;
        const move = child.animate([
          { transform: 'translateY(' + shift + 'px)', opacity: before.has(row) ? .7 : .25 },
          { transform: 'none', opacity: 1 }
        ], { duration: 260, delay, fill: 'backwards', easing: 'cubic-bezier(.22,.8,.22,1)' });
        shifts.add(move);
        move.onfinish = () => shifts.delete(move);
      }
    });
  }

  function applyFilters() {
    cancelShifts();
    textMotion.finish(list);
    const terms = [...new Set(query.value.toLowerCase().match(/\S+/g))];
    let all = 0, first = 0;
    for (const paper of papers) {
      const match = terms.every(term => paper.text.includes(term));
      if (match) {
        all++;
        if (paper.first) first++;
      }
      paper.row.hidden = !match || (firstOnly && !paper.first);
    }
    for (const button of filters) {
      button.querySelector('span').textContent = button.dataset.filter === 'first' ? first : all;
    }
    const count = firstOnly ? first : all;
    placeSketches();
    highlightMatches(papers, terms);
    $('.note').hidden = !papers.some(paper => !paper.row.hidden && paper.shared);
    result.hidden = !terms.length && !firstOnly && count > 0;
    reset.hidden = count > 0 || !papers.length;
    status.textContent = result.hidden ? '' : !count ? labels.noResults
      : (count === 1 ? labels.oneResult : labels.results).replace('{count}', count);
    const next = new URL(location.href);
    if (firstOnly) next.searchParams.set('author', 'first');
    else next.searchParams.delete('author');
    if (query.value.trim()) next.searchParams.set('q', query.value.trim());
    else next.searchParams.delete('q');
    if (location.protocol !== 'file:' && next.href !== location.href) history.replaceState(null, '', next);
  }

  function showSearch(open, restore = false) {
    searchBox.hidden = !open;
    scheduleSection();
    find.setAttribute('aria-expanded', open);
    find.setAttribute('aria-label', open ? labels.closeSearch : labels.search);
    if (restore) return;
    if (open) {
      query.focus({ preventScroll: true });
      // Leave space to read the first result when opening search near the viewport edge.
      const height = window.visualViewport?.height ?? innerHeight;
      if (height - searchBox.getBoundingClientRect().bottom < Math.min(260, height * .35)) {
        // An immediate paste can interrupt a smooth scroll before the input is in view.
        filterBar.closest('.heading').scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    } else {
      query.value = '';
      applyFilters();
      find.focus({ preventScroll: true });
    }
  }
  function selectFilter(first) {
    const changed = firstOnly !== first;
    const animate = changed && !reduceMotion.matches && list.animate;
    const before = animate && new Map(papers.filter(paper => !paper.row.hidden)
      .map(({ row }) => [row, row.getBoundingClientRect().top]));
    firstOnly = first;
    for (const button of filters) {
      button.setAttribute('aria-pressed', (button.dataset.filter === 'first') === firstOnly);
    }
    // The ResizeObserver handles the initial measurement after layout.
    if (changed) alignIndicator();
    applyFilters();
    if (animate) settlePapers(before);
  }
  filterBar.setAttribute('aria-label', labels.filter);
  find.setAttribute('aria-label', labels.search);
  query.setAttribute('aria-label', labels.search);
  query.placeholder = labels.searchHint;
  filterBar.hidden = false;
  for (const button of filters) button.append(' ', element('span'));
  if (query.value) showSearch(true, true);
  selectFilter(firstOnly);
  filters.forEach(button => button.addEventListener('click', () => selectFilter(button.dataset.filter === 'first')));
  reset.addEventListener('click', () => {
    query.value = '';
    selectFilter(false);
    (searchBox.hidden ? filters[0] : query).focus({ preventScroll: true });
  });
  find.addEventListener('click', () => showSearch(searchBox.hidden));
  query.addEventListener('input', applyFilters);
  query.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      showSearch(false);
    }
  });
}

function showFailure(files, message) {
  $('#status p span').textContent = message
    ? message.replace('{files}', files.join(', '))
    : files.join(', ');
  $('#status p').hidden = false;
}

async function loadPage(folder) {
  const data = {};
  const failed = [];
  await Promise.all(Object.entries(contentFiles).map(async ([key, name]) => {
    try {
      data[key] = await readContent(name, folder);
    } catch (error) {
      failed.push(name);
      console.error(name, error);
    }
  }));

  const { ui, profile } = data;
  if (!ui?.labels || !profile?.name) {
    showFailure(failed.length ? failed : [contentFiles.ui, contentFiles.profile], ui?.labels?.unavailable);
    return;
  }
  $('#status label').hidden = true;
  $('#status p').hidden = true;
  $('link[rel="icon"]').href = ui.favicon;
  $('.mark img').src = ui.logo;
  for (const node of document.querySelectorAll('[data-label]')) {
    node.textContent = ui.labels[node.dataset.label];
  }
  renderProfile(profile, ui);
  for (const section of document.querySelectorAll('main section')) {
    const input = data[section.id];
    if (!input) {
      section.hidden = true;
      continue;
    }
    try {
      if (section.id === 'about') renderBiography(input, profile);
      else if (section.id === 'publications') renderPapers(input.publications, profile.name, ui.links);
      else renderMarkdown(section, input);
    } catch (error) {
      section.hidden = true;
      failed.push(contentFiles[section.id]);
      console.error(section.id, error);
    }
  }
  if (failed.length) showFailure(failed, ui.labels.unavailable);
  for (const node of document.querySelectorAll('header, main, footer, .skip')) node.hidden = false;
  enableControls(ui);
  // The browser may have tried to follow a fragment while the content was still hidden.
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('section, main')) target.scrollIntoView({ behavior: 'instant' });
  showViews(ui.views, profile.site?.url);
}

function start(folder) {
  loadPage(folder).catch(error => {
    console.error(error);
    showFailure([contentFiles.ui, contentFiles.profile]);
  });
}

if (location.protocol === 'file:' && !pageContent[contentFiles.profile]) {
  // Browsers isolate file: URLs. Read only the selected local content, without uploading it.
  $('#status label').hidden = false;
  $('#status input').addEventListener('change', event => {
    const folder = new Map(Array.from(event.target.files, file => [file.name, file]));
    start(folder);
  });
} else {
  start();
}
