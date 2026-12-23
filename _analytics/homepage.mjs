// Inline only the files used by the renderer. Keep both local previews and
// published pages on the same Markdown parser and the same content manifest.
export async function renderHomepage(template, readContent) {
  const block = /(<script type="application\/json" id="page-content">)([\s\S]*?)(<\/script>)/;
  const manifest = template.match(block);
  if (!manifest) throw new Error('Missing homepage content manifest.');
  const { files } = JSON.parse(manifest[2]);
  const data = Object.fromEntries(await Promise.all(Object.values(files).map(async name => {
    const text = await readContent(name);
    if (name.endsWith('.json')) JSON.parse(text);
    return [name, text];
  })));

  // Give crawlers and link previews the same metadata as renderProfile().
  const { name, avatar, site } = JSON.parse(data[files.profile]);
  const metadata = {
    description: site.description,
    keywords: site.keywords?.join(', '),
    'og:title': site.title || name,
    'og:description': site.description,
    'og:url': site.url,
    'og:image': avatar && new URL(avatar, site.url).href,
    'og:image:alt': name
  };
  const escape = value => (value || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  // Script elements are raw text, even when their type is application/json.
  const json = JSON.stringify({ files, data }).replaceAll('<', '\\u003c');
  return template
    .replace('<html>', () => `<html lang="${escape(site.language || 'en')}">`)
    .replace('<title></title>', () => `<title>${escape(site.title || name)}</title>`)
    .replace('<link rel="canonical">', () => `<link rel="canonical" href="${escape(site.url)}">`)
    .replace(/<meta (name|property)="([^"]+)">/g, (tag, attr, key) =>
      key in metadata ? `<meta ${attr}="${key}" content="${escape(metadata[key])}">` : tag)
    .replace(block, (_, start, body, end) => start + json + end);
}
