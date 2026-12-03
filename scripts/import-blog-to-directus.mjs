#!/usr/bin/env node
// Moves the legacy blog articles (src/content/{uk,ru}/*.html) into Directus, keeping their URLs:
// one blog post per article with its uk + ru texts, the same slugs, publication date, SEO title /
// description, a cover photo, and the text split into blocks — text, photos (uploaded to the «blog»
// folder) and product blocks that point at the catalog by product id (no copied names or prices).
//
//   npm run blog:import -- --dry-run     # show what would be created, change nothing
//   npm run blog:import                  # create the posts (published)
//
// Directus must be running (DIRECTUS_URL, DIRECTUS_ADMIN_EMAIL / _PASSWORD from .env.local).
// Idempotent: an article whose uk slug already exists in Directus is skipped. Once imported, the
// site serves the Directus version (a Directus post replaces the file with the same URL), and the
// HTML files in src/content can be deleted. See docs/blog/README.md.

import fs from 'node:fs';
import path from 'node:path';
import { LEGACY_ARTICLE_ART, parseStaticArticle } from '../src/lib/blogPost.js';
import { localizeSegment } from '../src/helpers/seo.js';

for (const file of ['.env.local', '.env']) {
  try { process.loadEnvFile(file); } catch { /* missing */ }
}
const DRY = process.argv.includes('--dry-run');
const URL = (process.env.DIRECTUS_URL || 'http://localhost:8055').replace(/\/$/, '');
const SITE = process.env.SITE_DOMAIN || 'https://daisy-jewellery.com.ua';
const { DIRECTUS_ADMIN_EMAIL: EMAIL, DIRECTUS_ADMIN_PASSWORD: PASSWORD } = process.env;
if (!EMAIL || !PASSWORD) throw new Error('DIRECTUS_ADMIN_EMAIL / DIRECTUS_ADMIN_PASSWORD are not set');

let token;
async function api(method, url, body, { form } = {}) {
  const res = await fetch(URL + url, {
    method,
    headers: { ...(form ? {} : { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const json = res.status === 204 ? {} : await res.json();
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
  return json.data;
}
const get = (url) => api('GET', url);

const contentDir = (lang) => path.join(process.cwd(), 'src', 'content', lang);
const publicFile = (src) => path.join(process.cwd(), 'public', decodeURI(src));
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

token = (await api('POST', '/auth/login', { email: EMAIL, password: PASSWORD })).access_token;
const [folder] = await get('/folders?filter[name][_eq]=blog&limit=1');
if (!folder) throw new Error('Directus folder «blog» not found: run npm run cms:configure first');

// Photos from /public, uploaded once each (the same file is reused by the uk and ru texts).
const uploaded = new Map();
async function upload(src, title) {
  if (uploaded.has(src)) return uploaded.get(src);
  const file = publicFile(src);
  if (!fs.existsSync(file)) { console.warn(`  ! missing image ${src}`); return null; }
  if (DRY) { uploaded.set(src, `<upload ${src}>`); return uploaded.get(src); }
  const form = new FormData();
  form.append('folder', folder.id);
  form.append('title', title);
  form.append('file', new Blob([fs.readFileSync(file)], { type: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }), path.basename(file));
  const data = await api('POST', '/files', undefined, { form });
  uploaded.set(src, data.id);
  return data.id;
}

const productIds = new Map(); // code → id (active products only)
async function loadProducts(codes) {
  const missing = codes.filter((c) => !productIds.has(c));
  if (!missing.length) return;
  const rows = await get(`/items/products?filter[legacy_code][_in]=${encodeURIComponent(missing.join(','))}&filter[status][_eq]=active&fields=id,legacy_code&limit=-1`);
  for (const r of rows) productIds.set(String(r.legacy_code), r.id);
}

/** Parsed article → blog_blocks rows (consecutive text merged into one text block). */
async function toBlocks(parsed, title) {
  const rows = [];
  const text = [];
  const flushText = () => { if (text.length) rows.push({ type: 'text', body: text.join('\n') }); text.length = 0; };
  const product = (code) => productIds.get(String(code)) ?? null;
  const usedProducts = new Set();

  for (const block of parsed.blocks) {
    if (block.type === 'lead' || block.type === 'html') { text.push(block.html); continue; }
    flushText();
    if (block.type === 'image') {
      const image = await upload(block.image.src, block.image.alt || title);
      if (!image) continue;
      const productId = block.product?.code ? product(block.product.code) : null;
      if (productId) usedProducts.add(productId);
      rows.push({ type: 'image', image, alt: block.image.alt || title, size: 'wide', product_id: productId });
    } else if (block.type === 'products') {
      for (const item of block.items) {
        const id = product(item.code);
        if (id) { rows.push({ type: 'product', product_id: id }); usedProducts.add(id); }
        else console.warn(`  ! product ${item.code} is not active in the catalog — skipped`);
      }
    }
  }
  flushText();
  // The old closing promo cards: their products (when not already in the text) as a grid at the end.
  for (const code of parsed.shopCodes) {
    const id = product(code);
    if (id && !usedProducts.has(id)) { rows.push({ type: 'product', product_id: id }); usedProducts.add(id); }
  }
  return rows.map((row, i) => ({ ...row, sort: i + 1 }));
}

// The article was last changed when it was written: the import itself is not an update (dateModified).
const withDate = (rows, date) => (date ? rows.map((r) => ({ ...r, updated_at: date })) : rows);

const categories = await get('/items/categories?fields=id,code&limit=-1');
const ukFiles = fs.readdirSync(contentDir('uk')).filter((f) => f.endsWith('.html'));
let created = 0;

for (const file of ukFiles) {
  const ukSlug = file.replace(/\.html$/, '');
  const ruSlug = localizeSegment(ukSlug, 'ru');
  const exists = await get(`/items/blog_post_translations?filter[slug][_eq]=${ukSlug}&filter[locale][_eq]=uk&fields=id&limit=1`);
  if (exists.length) { console.log(`= ${ukSlug} — already in Directus, skipped`); continue; }

  const versions = [['uk', ukSlug]];
  if (fs.existsSync(path.join(contentDir('ru'), `${ruSlug}.html`))) versions.push(['ru', ruSlug]);
  const parsed = Object.fromEntries(versions.map(([lang, slug]) => [lang,
    parseStaticArticle(fs.readFileSync(path.join(contentDir(lang), `${slug}.html`), 'utf8'), { siteUrl: SITE })]));
  await loadProducts([...new Set(Object.values(parsed).flatMap((p) => [...p.productRefs.codes, ...p.shopCodes]))]);

  const art = LEGACY_ARTICLE_ART[ukSlug] || {};
  const ukMeta = parsed.uk.meta;
  const [d, m, y] = ukMeta.date.split('.');
  const publishedAt = y ? `${y}-${m}-${d}T09:00:00+02:00` : null;
  const translations = [];
  for (const [lang, slug] of versions) {
    const p = parsed[lang];
    translations.push({
      locale: lang,
      title: p.meta.title,
      slug,
      excerpt: p.meta.description || null,
      seo_title: p.meta.seoTitle !== p.meta.title ? p.meta.seoTitle : null,
      seo_description: p.meta.description || null,
      cover_alt: p.meta.title,
      blocks: withDate(await toBlocks(p, p.meta.title), publishedAt),
      ...(publishedAt ? { updated_at: publishedAt } : {}),
    });
  }
  const post = {
    status: 'published',
    published_at: publishedAt,
    ...(publishedAt ? { updated_at: publishedAt } : {}),
    topic: art.topic || null,
    category_id: art.category ? categories.find((c) => c.code === art.category)?.id ?? null : null,
    cover_image: art.cover ? await upload(art.cover, ukMeta.title) : null,
    translations,
  };

  const summary = translations.map((t) => `${t.locale}: ${t.blocks.length} blocks (${t.blocks.filter((b) => b.type === 'product').length} products)`).join(', ');
  if (DRY) { console.log(`+ ${ukSlug} (${versions.map(([, s]) => s).join(' / ')}) — ${summary}`); continue; }
  const saved = await api('POST', '/items/blog_posts?fields=id', post);
  created += 1;
  console.log(`+ ${ukSlug} → post ${saved.id} — ${summary}`);
}

console.log(DRY ? 'Dry run: nothing was changed.' : `Imported ${created} article(s). The site now serves them from Directus; src/content/*.html can be deleted.`);
