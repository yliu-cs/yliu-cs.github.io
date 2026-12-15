// Local-only demo. Run with node _analytics/preview.mjs. No Cloudflare credentials or production data.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { database } from './local-db.mjs';
import { counts, csv, localDay, report, reportRange } from './counts.js';
import { geography, geographyCsv } from './geography.js';

const host = '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const base = 'http://' + host + ':' + port;
const zone = 'Asia/Shanghai';
const today = localDay(Date.now(), zone);
const read = path => readFileSync(new URL('..' + path, import.meta.url));
const places = [
  ['CN','Hangzhou',30,120,24], ['CN','Beijing',40,116.5,12], ['CN','Shanghai',31,121.5,8],
  ['CN','Shenzhen',22.5,114,5], ['CN','Chengdu',30.5,104,4], ['JP','Tokyo',35.5,139.5,6],
  ['SG','Singapore',1.5,104,6], ['IN','Bengaluru',13,77.5,2], ['KR','Seoul',37.5,127,2],
  ['US','San Francisco',38,-122.5,11], ['US','Seattle',47.5,-122.5,3], ['CA','Toronto',43.5,-79.5,3],
  ['US','Boston',42.5,-71,5], ['US','Austin',30.5,-97.5,2], ['GB','London',51.5,0,6],
  ['CH','Zurich',47.5,8.5,4], ['FR','Paris',49,2.5,3], ['DE','Berlin',52.5,13.5,2],
  ['AU','Sydney',-34,151,2], ['BR','São Paulo',-23.5,-46.5,1], ['EG','Cairo',30,31,.6],
  ['ZA','Cape Town',-34,18.5,.6], ['SE','Stockholm',59.5,18,.8], ['CL','Santiago',-33.5,-70.5,.2],
  ['KE','Nairobi',-1.5,37,.03]
];

// Build a consistent sample for both views, with repeating visitors and a few unmapped visits.
function seed(db) {
  let state = 312;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  const pool = places.flatMap((p,i) => Array(Math.round(100*p[4])).fill(i+1));
  const place = db.prepare("INSERT INTO homepage_places VALUES(?,?,'',?,?,?,0,0)");
  const daily = db.prepare('INSERT INTO homepage_counts VALUES(?,?,?)');
  const seen = db.prepare('INSERT INTO homepage_seen VALUES(?,?,0)');
  const first = db.prepare('INSERT INTO homepage_place_first VALUES(?,?,?)');
  const views = db.prepare('INSERT INTO homepage_place_views VALUES(?,?,?) ON CONFLICT(day,place) DO UPDATE SET views=views+excluded.views');
  const totals = db.prepare('UPDATE homepage_places SET visitors=visitors+?,views=views+? WHERE id=?');
  db.exec('BEGIN');
  places.forEach(([cc,city,lat,lon],i) => place.run(i+1,cc,city,lat,lon));
  let pv = 0;
  const users = [];
  for (let i=119; i>=0; i--) {
    const day = new Date(Date.parse(today)-86400000*i).toISOString().slice(0,10);
    const uv = i === 0 ? 52 : Math.round(34 + 11*Math.cos(i*.6) + 22*random() + (i===12?72:0));
    const active = new Set();
    let hits = 0;
    while (active.size < uv) {
      const returning = users.length && random() < .25;
      const id = returning ? Math.floor(random()*users.length) : users.length;
      if (active.has(id)) continue;
      active.add(id);
      if (!returning) users.push(random()<.04 ? null : pool[Math.floor(random()*pool.length)]);
      const n = i===0 ? (active.size<=34?2:1) : 1+Math.floor(random()*2.5);
      hits += n;
      seen.run(day,String(id));
      if (!users[id]) continue;
      first.run(day,String(id),users[id]);
      views.run(day,users[id],n);
      totals.run(returning?0:1,n,users[id]);
    }
    daily.run(day,hits,uv);
    pv += hits;
  }
  daily.run('all',pv,users.length);
  db.exec('COMMIT');
}
const db = database(seed);
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json',
  '.md':'text/plain', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2', '.ico':'image/x-icon' };

const banner = '<a href="/admin" style="position:fixed;left:9px;top:calc(var(--bar) + 8px);z-index:1;background:var(--wash);color:var(--blue);padding:5px 10px;border:1px solid var(--rule);border-radius:20px;font:12px system-ui">Demo data · Dashboard ↗</a>';
const inspect = `<script>
const marker = document.querySelector('.traffic');
const ready = new MutationObserver(() => {
  if (marker.hidden) return;
  ready.disconnect();
  requestAnimationFrame(() => {
    if (location.hash === '#visitors' || location.hash === '#footer') {
      window.scrollTo({ top:document.documentElement.scrollHeight, behavior:'instant' });
      if (location.hash === '#visitors') marker.querySelector('button').click();
    }
  });
});
ready.observe(marker, { attributes:true, attributeFilter:['hidden'] });
</script>`;

createServer(async (req, res) => {
  const send = (data, type = 'application/json', status = 200) => {
    res.writeHead(status, {'Content-Type':type, 'Cache-Control':'no-store'});
    res.end(Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data));
  };
  if (req.headers.host !== host + ':' + port) return send('', 'text/plain', 403);
  try {
    const {pathname, searchParams} = new URL(req.url, base);
    if (pathname === '/demo/visit') {
      const data = await counts(db,today,Date.now());
      return send({ ...data, date:today, timeZone:zone });
    }
    if (pathname === '/admin') {
      const html = read('/_analytics/dashboard.html').toString()
        .replace('/* VISITOR_MAP */', () => read('/assets/visitor-map.js').toString())
        .replace(/<form action="\/admin\/logout".*?<\/form>/, '<a class="button" href="/#visitors">Demo data · Homepage ↗</a>');
      return send(html,'text/html; charset=utf-8');
    }
    if (['/admin/report','/admin/export.csv','/admin/geography','/admin/geography.csv'].includes(pathname)) {
      const geo = pathname.includes('geography');
      const range = geo && searchParams.get('scope') === 'all' ? {all:true} : reportRange(today,searchParams);
      if (!range) return send({},'application/json',400);
      const data = geo ? await geography(db,range) : await report(db,today,zone,searchParams);
      if (!pathname.endsWith('.csv')) return send(data);
      res.setHeader('Content-Disposition','attachment; filename="demo-'+(geo?'cities':'views')+'.csv"');
      return send(geo?geographyCsv(data):csv(data),'text/csv; charset=utf-8');
    }
    if (pathname === '/content/profile.json') {
      const profile = JSON.parse(read(pathname));
      profile.site.url = base + '/';
      profile.site.title += ' · Demo data';
      return send(profile);
    }
    if (pathname === '/content/interface.json') {
      const ui = JSON.parse(read(pathname));
      ui.views.endpoint = '/demo/visit';
      ui.stars.refreshSeconds = ui.citations.refreshSeconds = 0;
      return send(ui);
    }
    if (pathname === '/' || pathname === '/index.html') {
      return send(read('/index.html').toString().replace('</body>', banner + inspect + '</body>'), 'text/html; charset=utf-8');
    }
    if ((/^\/(assets|content)\//.test(pathname) || ['/script.js','/style.css'].includes(pathname)) && types[extname(pathname)]) {
      return send(read(pathname),types[extname(pathname)]);
    }
    send('', 'text/plain',404);
  } catch (e) {
    console.error(e.message);
    send('', 'text/plain',500);
  }
}).listen(port,host,()=>console.log('Demo only',base+'/#visitors',base+'/admin'));
