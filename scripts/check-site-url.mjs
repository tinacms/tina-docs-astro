// Reads a build made with SITE_URL set and checks canonical, hreflang, og:image
// and sitemap URLs use that origin. Usage: node scripts/check-site-url.mjs <distDir> <origin>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dist, origin] = process.argv.slice(2);
if (!(dist && origin)) throw new Error('usage: <distDir> <origin>');

// The fixture page that sets its own canonicalUrl / absolute ogImage.
const OWN_CANONICAL = 'https://canonical.example.test/docs/guides/search';
const ABSOLUTE_OG = 'https://cdn.example.test/favicon.svg';
const RELATIVE_OG = `${origin}/favicon.svg`;

const htmlFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? htmlFiles(join(dir, e.name))
      : e.name.endsWith('.html')
        ? [join(dir, e.name)]
        : []
  );

const problems = [];
const seen = { own: false, absoluteOg: false, relativeOg: false };
let checked = 0;

for (const file of htmlFiles(dist)) {
  const html = readFileSync(file, 'utf8');
  if (html.includes('http-equiv="refresh"')) continue; // redirect stubs
  const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
  if (!canonical) continue; // the 404 page carries none by design
  checked++;
  const og = html.match(/<meta property="og:image" content="([^"]*)"/)?.[1];
  if (canonical === OWN_CANONICAL) seen.own = true;
  else if (!canonical.startsWith(`${origin}/docs`))
    problems.push(`${file}: canonical ${canonical}`);
  if (og === ABSOLUTE_OG) seen.absoluteOg = true;
  else if (og === RELATIVE_OG) seen.relativeOg = true;
  else if (og) problems.push(`${file}: og:image ${og}`);
  for (const [, lang, href] of html.matchAll(
    /<link rel="alternate" hreflang="([^"]*)" href="([^"]*)"/g
  ))
    if (!href.startsWith(`${origin}/docs`))
      problems.push(`${file}: hreflang ${lang} ${href}`);
  if (/localhost/.test(canonical) || (og && /localhost/.test(og)))
    problems.push(`${file}: localhost leaked`);
}

const sitemap = readFileSync(join(dist, 'sitemap-0.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
if (locs.length === 0) problems.push('sitemap has no <loc>');
for (const loc of locs)
  if (!loc.startsWith(`${origin}/`)) problems.push(`sitemap loc ${loc}`);

for (const [name, ok] of Object.entries(seen))
  if (!ok) problems.push(`never saw ${name}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`ok: ${checked} pages with canonical, ${locs.length} sitemap urls`);
