import { appendFile, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { snapshot, chooseSnapshot } from './snapshot.mjs';

process.chdir(new URL('..', import.meta.url).pathname);
const ui = JSON.parse(await readFile('content/interface.json', 'utf8'));
const profile = JSON.parse(await readFile('content/profile.json', 'utf8'));
const site = new URL(profile.site.url);
const api = new URL('stats', ui.views.endpoint);
const published = new URL('content/visitor-snapshot.json', site);
published.searchParams.set('check', Date.now());

async function getSnapshot(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(12000), redirect: 'error',
        headers: { 'cache-control': 'no-cache', 'user-agent': 'YliuHomepage/1.0 (snapshot)' }
      });
      if (response.status === 404) return null;
      if (response.ok) {
        const data = await response.json();
        // The pre-upgrade Worker does not timestamp its read-only response.
        if (url === api) data.checkedAt ??= Date.now();
        const safe = snapshot(data);
        if (safe) return safe;
      }
    } catch { /* Retry a transient failure without logging visitor data. */ }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, (attempt + 1) * 1000));
  }
  console.warn('Could not read a valid snapshot from ' + url.hostname);
  return null;
}

const [current, previous] = await Promise.all([getSnapshot(api), getSnapshot(published)]);
const { selected, changed } = chooseSnapshot(current, previous);
const publish = process.env.GITHUB_EVENT_NAME !== 'schedule' || changed;
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'publish=' + publish + '\n');
if (!publish) {
  console.log('No newer data. Keeping the current Pages deployment.');
} else {
  // Copy only public content. No Worker, preview fixtures, credentials or test files.
  await mkdir('_site', { recursive: true });
  await cp('assets', '_site/assets', { recursive: true });
  await cp('content', '_site/content', { recursive: true });
  await copyFile('index.html', '_site/index.html');
  await copyFile('style.css', '_site/style.css');
  await writeFile('_site/content/visitor-snapshot.json', JSON.stringify(selected) + '\n');
  // interface.json already participates in the page render. No second fetch for the fallback.
  ui.views.snapshot = selected;
  await writeFile('_site/content/interface.json', JSON.stringify(ui) + '\n');
  const bundle = await build({
    entryPoints: ['script.js'], outfile: '_site/script.js', format: 'iife', platform: 'browser',
    target: 'es2020', bundle: true, splitting: false, metafile: true, charset: 'utf8',
    minifyWhitespace: true, minifySyntax: true
  });
  const js = bundle.metafile.outputs['_site/script.js'];
  if (js.imports.length || !js.inputs['assets/visitor-map.js']) throw new Error('Expected a self-contained map.');
  console.log('Pages ready. Visitor data as of ' + new Date(selected.checkedAt).toISOString());
}
