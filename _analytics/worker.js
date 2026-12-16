import { counts, report, reportRange, csv, localDay } from './counts.js';
import { cityFromEdge, geography, geographyCsv } from './geography.js';
import mapScript from '../assets/visitor-map.js';
import dashboard from './dashboard.html';
import login from './login.html';

const SITE = 'https://yliu-cs.github.io';
const ADMIN = 'https://stats.yliu-cs.fun';
const BROWSER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AUTOMATION = /bot\b|crawler|spider|slurp|preview|headless|lighthouse|monitoring|facebookexternalhit|curl\/|wget\/|python-requests|httpclient|go-http-client|uptimerobot|phantomjs|puppeteer|pagespeed|prerender|scanner|scrapy|selenium|playwright/i;
const SESSION = '__Host-traffic';
const SESSION_SECONDS = 8 * 3600;
const encode = value => new TextEncoder().encode(value);

async function sign(key, message) {
  const hmac = await crypto.subtle.importKey('raw', encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', hmac, encode(message));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

function equal(a, b) {
  const x = encode(a), y = encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}

const headers = {
  'cache-control': 'private, no-store',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow'
};

function page(template, status = 200, error = '') {
  const nonce = crypto.randomUUID();
  return new Response(template.replaceAll('NONCE_VALUE', nonce).replace('LOGIN_ERROR', error), {
    status, headers: {
      ...headers, 'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
    }
  });
}

function sessionCookie(value, seconds) {
  return new Response(null, { status: 303, headers: {
    ...headers, location: '/admin',
    'set-cookie': `${SESSION}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`
  } });
}

async function authorized(request, key, now) {
  const token = (request.headers.get('cookie') || '').split(/;\s*/).find(part => part.startsWith(SESSION + '='));
  if (!token) return false;
  const [expires, mac] = token.slice(SESSION.length + 1).split('.');
  return /^\d{13}$/.test(expires) && Number(expires) > now && !!mac &&
    equal(mac, await sign(key, 'session:' + expires));
}

// Read at most the expected size, including on requests without Content-Length.
async function bodyText(request, max) {
  if (!request.body || Number(request.headers.get('content-length')) > max) return '';
  const stream = request.body.getReader();
  const bytes = new Uint8Array(max);
  let size = 0;
  while (true) {
    const { done, value } = await stream.read();
    if (done) return new TextDecoder().decode(bytes.subarray(0, size));
    if (size + value.length > max) {
      await stream.cancel();
      return '';
    }
    bytes.set(value, size);
    size += value.length;
  }
}

async function admin(request, env, url, time, ip) {
  const path = url.pathname;
  const key = env.ADMIN_KEY;
  if (url.origin !== ADMIN || !key || key.length < 32) return new Response(null, { status: 404, headers });
  if (request.method === 'POST') {
    if (request.headers.get('origin') !== ADMIN) return new Response(null, { status: 403, headers });
    if (path === '/admin/logout') return sessionCookie('', 0);
    if (path !== '/admin/login') return new Response(null, { status: 404, headers });
    if (!(await env.ATTEMPTS.limit({ key: ip })).success) return page(login, 429, 'Too many attempts. Try again in a minute.');
    const supplied = new URLSearchParams(await bodyText(request, 512)).get('password') || '';
    if (!equal(supplied, key)) return page(login, 401, 'Incorrect password. Try again.');
    const expiry = time.now + SESSION_SECONDS * 1000;
    return sessionCookie(expiry + '.' + await sign(key, 'session:' + expiry), SESSION_SECONDS);
  }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers });
  const loggedIn = await authorized(request, key, time.now);
  if (path === '/admin' || path === '/admin/') {
    return page(loggedIn ? dashboard.replace('/* VISITOR_MAP */', () => mapScript) : login);
  }
  if (!loggedIn) return new Response(null, { status: 401, headers });
  if (path === '/admin/geography' || path === '/admin/geography.csv') {
    const range = url.searchParams.get('scope') === 'all' ? { all: true } : reportRange(time.day, url.searchParams);
    if (!range) return new Response(null, { status: 400, headers });
    const data = await geography(env.DB, range);
    if (path === '/admin/geography') return Response.json(data, { headers });
    const span = range.all ? 'all' : range.from + '-' + range.to;
    return new Response(geographyCsv(data), { headers: { ...headers,
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="yliu-cities-${span}.csv"`
    } });
  }
  if (path !== '/admin/report' && path !== '/admin/export.csv') return new Response(null, { status: 404, headers });
  const data = await report(env.DB, time.day, time.zone, url.searchParams);
  if (!data) return Response.json({ error: 'Choose 1–366 days ending no later than today.' }, { status: 400, headers });
  if (path === '/admin/report') return Response.json(data, { headers });
  return new Response(csv(data), { headers: { ...headers,
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="yliu-${data.from}-${data.to}-${data.unit}.csv"`
  } });
}

async function publicApi(request, env, path, time, ip) {
  const origin = request.headers.get('origin');
  const cors = { ...headers, 'access-control-allow-origin': SITE, vary: 'Origin' };
  const fail = status => new Response(null, { status, headers: cors });
  const visit = path === '/visit';
  if (!visit && path !== '/' && path !== '/stats') return fail(404);
  if ((origin && origin !== SITE) || (visit && origin !== SITE)) return fail(403);
  const method = visit ? 'POST' : 'GET';
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors,
      'access-control-allow-methods': method + ', OPTIONS', 'access-control-allow-headers': 'Content-Type'
    } });
  }
  if (request.method !== method) return fail(405);
  if (!ip) return fail(403);
  if (!(await env.REQUESTS.limit({ key: ip })).success) return fail(429);

  let tag, receipt;
  if (visit) {
    const ua = request.headers.get('user-agent');
    const purpose = request.headers.get('sec-purpose') || request.headers.get('purpose') || '';
    const dest = request.headers.get('sec-fetch-dest');
    const bot = request.cf?.botManagement;
    if (!ua || AUTOMATION.test(ua) || /prefetch|prerender/i.test(purpose) || (dest && dest !== 'empty') ||
        bot?.verifiedBot || bot?.score === 1) return fail(204);
    if (!/^text\/plain(?:;|$)/i.test(request.headers.get('content-type') || '')) return fail(415);
    // Older cached pages still send the single browser UUID.
    const [id, visitId] = (await bodyText(request, 73)).split('.');
    if (!BROWSER_ID.test(id) || (visitId !== undefined && !BROWSER_ID.test(visitId))) return fail(400);
    if (!env.VISITOR_KEY) return fail(503);
    tag = (await sign(env.VISITOR_KEY, 'browser:' + id.toLowerCase())).slice(0, 32);
    if (visitId) receipt = (await sign(env.VISITOR_KEY, 'visit:' + tag + ':' + visitId.toLowerCase())).slice(0, 32);
  }
  const data = await counts(env.DB, time.day, time.now, tag, tag && cityFromEdge(request.cf), receipt);
  return Response.json({ date: time.day, timeZone: time.zone, checkedAt: time.now, ...data }, { headers: cors });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const ip = request.headers.get('CF-Connecting-IP');
    const zone = env.TIME_ZONE || 'Asia/Shanghai';
    const now = Date.now();
    try {
      const time = { now, zone, day: localDay(now, zone) };
      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        return await admin(request, env, url, time, ip);
      }
      return await publicApi(request, env, url.pathname, time, ip);
    } catch (error) {
      console.error('Traffic service unavailable', error.name);
      return new Response(null, { status: 503, headers });
    }
  }
};
