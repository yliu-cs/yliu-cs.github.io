import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderHomepage } from './homepage.mjs';

const template = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const read = name => readFile(new URL('../content/' + name, import.meta.url), 'utf8');

test('published homepage carries the source content and profile metadata', async () => {
  const html = await renderHomepage(template, read);
  const { files, data } = JSON.parse(html.match(/id="page-content">([\s\S]*?)<\/script>/)[1]);
  assert.equal(files.services, 'services.md');
  for (const name of Object.values(files)) assert.equal(data[name], await read(name));
  const { site } = JSON.parse(data[files.profile]);
  assert.ok(html.includes(`<title>${site.title}</title>`));
  assert.ok(html.includes(`<link rel="canonical" href="${site.url}">`));
  assert.ok(html.includes(`property="og:url" content="${site.url}"`));
});

test('keep HTML delimiters and replacement tokens in content inert', async () => {
  const text = '</script><script>alert("$&")</script>';
  const html = await renderHomepage(template, async name => {
    if (name !== 'profile.json') return read(name);
    const profile = JSON.parse(await read(name));
    profile.site.title = text;
    return JSON.stringify(profile);
  });
  assert.ok(!html.includes(text));
  assert.ok(html.includes('&lt;/script>&lt;script>alert(&quot;$&amp;&quot;)&lt;/script>'));
  const { data } = JSON.parse(html.match(/id="page-content">([\s\S]*?)<\/script>/)[1]);
  assert.equal(JSON.parse(data['profile.json']).site.title, text);
});
