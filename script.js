'use strict';

const $ = selector => document.querySelector(selector);
const root = document.documentElement;
const sources = {
  ui: 'interface.json',
  profile: 'profile.json',
  about: 'biography.md',
  news: 'news.md',
  publications: 'publications.json',
  experience: 'experience.md',
  awards: 'awards.md',
  services: 'services.md'
};

// Revalidate on each visit. Unchanged files can still use a cached response.
async function readContent(name, folder) {
  let text;
  if (folder) {
    text = await folder.get(name).text();
  } else {
    const response = await fetch('content/' + name, { cache: 'no-cache' });
    if (!response.ok) throw new Error(response.statusText);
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
  $('h1').prepend(name);
  $('.identity p').append(title || '', element('br'), link(affiliation || '', affiliationUrl));
  $('.email').hidden = !email;
  if (email) {
    $('.email a').href = 'mailto:' + email;
    $('.email a').append(email);
  }
  addLinks($('.contacts'), profile.links, ui.links);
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

function dateLabel(value) {
  return value.replace(/(\d{4})\.(\d{1,2})/g, (_, year, month) =>
    new Date(Date.UTC(year, month - 1)).toLocaleDateString(root.lang, {
      month: 'short', year: 'numeric', timeZone: 'UTC'
    })).replace(/\s+-\s+/g, ' – ');
}

function timeTag(date) {
  const tag = element('time', dateLabel(date));
  const match = date.match(/^(\d{4})\.(\d{1,2})/);
  if (match) tag.dateTime = match[1] + '-' + match[2].padStart(2, '0');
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
    const [summary, ...details] = block.trim().split('\n');
    const [heading, role, dates] = summary.split(/\s+·\s+/);
    const item = element('li');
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
    // Keep hyphenated terms intact without changing the searchable title.
    const title = element('h3');
    const parts = paper.title.trim().split(/(\S+-\S+)/);
    parts.forEach((part, i) => title.append(i % 2 ? element('span', part) : part));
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
    if (resources.childElementCount) row.append(resources);
    list.append(row);
  }
}

function enableControls(ui) {
  const labels = ui.labels;
  const theme = $('.theme');
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const compact = matchMedia('(max-width: 46rem)');

  let preference;
  try { preference = localStorage.getItem('theme'); } catch { /* Storage may be disabled. */ }
  function updateTheme() {
    const dark = preference === 'dark' || (preference !== 'light' && systemDark.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    theme.setAttribute('aria-label', dark ? labels.light : labels.dark);
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = dark ? '#121923' : '#ffffff';
    }
  }
  updateTheme();
  theme.hidden = false;
  systemDark.addEventListener('change', updateTheme);
  theme.addEventListener('click', () => {
    preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
    updateTheme();
    try { localStorage.setItem('theme', preference); } catch { /* Session only. */ }
  });

  // Keep the same anchors in the narrow menu and the desktop navigation.
  const menu = $('.menu');
  const nav = $('#navigation');
  nav.setAttribute('aria-label', labels.sections);
  for (const section of document.querySelectorAll('main section:not([hidden])')) {
    const item = element('a', ui.navigation[section.id] || section.querySelector('h2').textContent);
    item.href = '#' + section.id;
    nav.append(item);
  }
  const links = [...nav.querySelectorAll('a')];
  const sections = links.map(link => $(link.hash));
  const filterBar = $('.filters');

  // Keep a single ink stroke under the selection, including after a font or layout change.
  function alignIndicator(bar) {
    if (bar === nav && compact.matches) return;
    const active = bar.querySelector('[aria-current], [aria-pressed="true"]');
    if (!active) return;
    const line = bar.querySelector('.indicator');
    line.style.transform = 'translateX(' + active.offsetLeft + 'px) scaleX(' + active.offsetWidth + ')';
  }
  const barResize = new ResizeObserver(entries => {
    for (const entry of entries) alignIndicator(entry.target);
  });
  barResize.observe(nav);
  barResize.observe(filterBar);

  function setMenu(open) {
    menu.setAttribute('aria-expanded', open);
    menu.setAttribute('aria-label', open ? labels.closeMenu : labels.openMenu);
    menu.querySelector('path').setAttribute('d', open ? 'M5 5l14 14M19 5 5 19' : 'M3 8h18M3 16h18');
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
    return sketch;
  });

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
  let activeSketch;
  let pending = false;
  function syncSection() {
    pending = false;
    if (!links.length) return;
    const atEnd = window.scrollY + innerHeight >= root.scrollHeight - 2;
    const line = Math.max(narrow.matches ? 120 : 192, innerHeight * .23);
    // Several short sections can share the last scroll position. Keep the clicked anchor.
    const target = atEnd ? links.findIndex(link => link.hash === location.hash) : -1;
    let index;
    if (atEnd) {
      const visible = target >= 0 && sections[target].getBoundingClientRect().top >= nav.offsetHeight;
      index = visible ? target : links.length - 1;
    } else {
      index = Math.max(0, sections.findLastIndex(section => section.getBoundingClientRect().top <= line));
    }
    // Read the nearest ink colour without moving the illustrations.
    const sketch = sketches.findLast(item => item.isConnected &&
      (atEnd || item.getBoundingClientRect().top <= line + 30));
    if (!nativeProgress) {
      const fraction = Math.min(1, Math.max(0, scrollY / Math.max(1, root.scrollHeight - innerHeight)));
      progress.style.transform = 'translateX(' + (fraction - 1) * 100 + '%)';
    }
    if (activeSketch !== sketch) {
      activeSketch?.classList.remove('current');
      sketch?.classList.add('current');
      masthead.dataset.ink = sketch?.dataset.ink || '';
      activeSketch = sketch;
    }
    const current = nav.querySelector('[aria-current]');
    if (current === links[index]) return;
    current?.removeAttribute('aria-current');
    links[index].setAttribute('aria-current', 'location');
    alignIndicator(nav);
  }
  function scheduleSection() {
    if (!pending) requestAnimationFrame(syncSection);
    pending = true;
  }
  narrow.addEventListener('change', placeSketches);
  phone.addEventListener('change', placeSketches);
  window.addEventListener('scroll', scheduleSection, { passive: true });
  window.addEventListener('resize', scheduleSection);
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
  const updates = [...$('#updates').children];
  function showNews(all) {
    updates.slice(ui.newsLimit).forEach(item => { item.hidden = !all; });
    more.setAttribute('aria-expanded', all);
    more.querySelector('span').textContent = all ? labels.lessNews : labels.allNews.replace('{count}', updates.length);
    scheduleSection();
  }
  showNews(false);
  more.hidden = updates.length <= ui.newsLimit;
  more.addEventListener('click', () => showNews(more.getAttribute('aria-expanded') === 'false'));

  // Index the rendered entries once. Search and authorship filters compose.
  const papers = [...$('.papers').children].map(row => ({
    row,
    first: row.hasAttribute('data-first'),
    shared: row.querySelector('p').textContent.includes('*'),
    text: [row.querySelector('h3'), row.querySelector('p'), row.querySelector('.venue')]
      .map(el => el.textContent).join(' ').toLowerCase()
  }));
  const filters = [...filterBar.querySelectorAll('[data-filter]')];
  const find = $('.find');
  const searchBox = $('#lookup');
  const query = $('#lookup input');
  const result = $('.result');
  const url = new URL(location.href);
  let firstOnly = url.searchParams.get('author') === 'first';
  query.value = url.searchParams.get('q') || '';

  function applyFilters() {
    const terms = query.value.toLowerCase().trim().split(/\s+/);
    let count = 0;
    for (const paper of papers) {
      paper.row.hidden = (firstOnly && !paper.first) || !terms.every(term => paper.text.includes(term));
      if (!paper.row.hidden) count++;
    }
    placeSketches();
    $('.note').hidden = !papers.some(paper => !paper.row.hidden && paper.shared);
    result.textContent = !count ? labels.noResults
      : query.value.trim() || firstOnly ? (count === 1 ? labels.oneResult : labels.results).replace('{count}', count) : '';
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
    firstOnly = first;
    for (const button of filters) {
      button.setAttribute('aria-pressed', (button.dataset.filter === 'first') === firstOnly);
    }
    alignIndicator(filterBar);
    applyFilters();
  }
  filterBar.setAttribute('aria-label', labels.filter);
  find.setAttribute('aria-label', labels.search);
  query.setAttribute('aria-label', labels.searchHint);
  query.placeholder = labels.searchHint;
  filterBar.hidden = false;
  if (query.value) showSearch(true, true);
  selectFilter(firstOnly);
  filters.forEach(button => button.addEventListener('click', () => selectFilter(button.dataset.filter === 'first')));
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
  await Promise.all(Object.entries(sources).map(async ([key, name]) => {
    try {
      data[key] = await readContent(name, folder);
    } catch (error) {
      failed.push(name);
      console.error(name, error);
    }
  }));

  const { ui, profile } = data;
  if (!ui?.labels || !profile?.name) {
    showFailure(failed.length ? failed : [sources.ui, sources.profile], ui?.labels?.unavailable);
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
      failed.push(sources[section.id]);
      console.error(section.id, error);
    }
  }
  if (failed.length) showFailure(failed, ui.labels.unavailable);
  for (const node of document.querySelectorAll('header, main, footer, .skip')) node.hidden = false;
  enableControls(ui);
  // The browser may have tried to follow a fragment while the content was still hidden.
  const target = document.getElementById(location.hash.slice(1));
  if (target?.matches('section, main')) target.scrollIntoView({ behavior: 'instant' });
}

function start(folder) {
  loadPage(folder).catch(error => {
    console.error(error);
    showFailure([sources.ui, sources.profile]);
  });
}

if (location.protocol === 'file:') {
  // Browsers isolate file: URLs. Read only the selected local content, without uploading it.
  $('#status label').hidden = false;
  $('#status input').addEventListener('change', event => {
    const folder = new Map(Array.from(event.target.files, file => [file.name, file]));
    start(folder);
  });
} else {
  start();
}
