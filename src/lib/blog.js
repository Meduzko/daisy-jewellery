import 'server-only';
import fs from 'fs';
import path from 'path';
import { unstable_cache } from 'next/cache';
import { getDb } from './db';
import { buildBlocks, kyivDate, LEGACY_ARTICLE_ART, parseStaticArticle, pickRelated } from './blogPost';
import { getSiteUrl, localizeSegment } from '../helpers/seo';
import { productImageUrl } from './catalog/images';

// Blog data. Articles are edited in Directus (blog_posts / blog_post_translations / blog_blocks,
// db/migrations/20261203000001_blog_blocks.js) and read here directly from PostgreSQL, like the
// catalog. The legacy files in src/content/<lang>/ are still served until they are imported into
// Directus (scripts/import-blog-to-directus.mjs); a Directus post with the same slug wins.
//
// Everything is cached under the `blog` tag (purged by POST /api/catalog/revalidate, which the
// Directus Flow «Оновити кеш сайту» calls after every edit) or after 900 s. Product data in articles
// is NOT stored with the post: blocks keep product ids / codes, and the pages load the live product
// through the catalog cache (src/lib/catalog), so prices and availability are always current.

export const BLOG_CACHE_TAG = 'blog';
export const BLOG_REVALIDATE_SECONDS = 900;
const LOCALES = ['uk', 'ru'];

// ---------------------------------------------------------------- Directus posts

const assetsBase = () => `${(process.env.DIRECTUS_PUBLIC_URL || '').replace(/\/$/, '')}/assets/`;

/** Public URL of a Directus image: R2 (images.<domain>, optimized by next/image) or Directus /assets. */
function directusImage(fileId, r2Key) {
  if (r2Key) return productImageUrl(r2Key);
  return fileId && process.env.DIRECTUS_PUBLIC_URL ? assetsBase() + fileId : null;
}

const maxDate = (...values) =>
  values.filter(Boolean).map((v) => new Date(v)).reduce((a, b) => (b > a ? b : a), new Date(0)).toISOString();

async function queryCmsPosts({ includeDrafts = false, postIds = null } = {}) {
  if (!process.env.DATABASE_URL) return [];
  const db = getDb();
  const query = db('blog_posts as p')
    .join('blog_post_translations as t', 't.blog_post_id', 'p.id')
    .select(
      'p.id', 'p.status', 'p.topic', 'p.category_id', 'p.cover_image', 'p.cover_r2_key', 'p.cover_width', 'p.cover_height',
      'p.updated_at as post_updated_at', 't.id as translation_id', 't.locale', 't.title', 't.slug', 't.excerpt',
      't.seo_title', 't.seo_description', 't.cover_alt', 't.updated_at as translation_updated_at',
      db.raw('coalesce(p.published_at, p.created_at) AS published_at')
    );
  if (!includeDrafts) query.where('p.status', 'published');
  if (postIds) query.whereIn('p.id', postIds);
  const rows = await query;
  if (!rows.length) return [];

  const blockRows = await db('blog_blocks')
    .whereIn('blog_post_translation_id', rows.map((r) => r.translation_id))
    .orderByRaw('blog_post_translation_id, sort NULLS LAST, id')
    .select('blog_post_translation_id', 'type', 'body', 'image', 'alt', 'caption', 'size', 'product_id',
      'image_r2_key', 'image_width', 'image_height', 'updated_at');
  const blocksByTranslation = new Map();
  for (const b of blockRows) {
    if (!blocksByTranslation.has(b.blog_post_translation_id)) blocksByTranslation.set(b.blog_post_translation_id, []);
    blocksByTranslation.get(b.blog_post_translation_id).push(b);
  }

  const slugs = {};
  for (const r of rows) (slugs[r.id] ??= {})[r.locale] = r.slug;
  const siteUrl = getSiteUrl();

  return rows
    // like products: a Ukrainian text is required before a post goes live (drafts: preview only)
    .filter((r) => includeDrafts || slugs[r.id].uk)
    .map((r) => {
      const ownBlocks = blocksByTranslation.get(r.translation_id) || [];
      const content = buildBlocks(ownBlocks, {
        siteUrl,
        fallbackAlt: r.title,
        imageSrc: (b) => directusImage(b.image, b.image_r2_key),
      });
      const published = kyivDate(r.published_at);
      const coverSrc = directusImage(r.cover_image, r.cover_r2_key);
      return {
        source: 'cms',
        id: r.id,
        status: r.status,
        lang: r.locale,
        slug: r.slug,
        title: r.title,
        seoTitle: r.seo_title || r.title,
        description: r.seo_description || r.excerpt || '',
        excerpt: r.excerpt || r.seo_description || '',
        topic: r.topic || null,
        categoryId: r.category_id || null,
        cover: coverSrc ? { src: coverSrc, width: r.cover_width || null, height: r.cover_height || null, alt: r.cover_alt || r.title } : null,
        datePublished: published.iso,
        date: published.dmy,
        dateModified: maxDate(r.post_updated_at, r.translation_updated_at, ...ownBlocks.map((b) => b.updated_at), r.published_at),
        paths: { uk: slugs[r.id].uk ? `uk/blog/${slugs[r.id].uk}` : null, ru: slugs[r.id].ru ? `ru/blog/${slugs[r.id].ru}` : null },
        ...content,
      };
    });
}

// ---------------------------------------------------------------- legacy files (src/content)

const contentDir = (lang) => path.join(process.cwd(), 'src', 'content', lang);

/** { width, height } of an image in /public (read once with sharp). */
async function publicImageSize(src) {
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(path.join(process.cwd(), 'public', decodeURI(src))).metadata();
    return { width: meta.width, height: meta.height };
  } catch {
    return null;
  }
}

async function readStaticPosts() {
  const siteUrl = getSiteUrl();
  const posts = [];
  for (const lang of LOCALES) {
    if (!fs.existsSync(contentDir(lang))) continue;
    for (const file of fs.readdirSync(contentDir(lang)).filter((f) => f.endsWith('.html'))) {
      const slug = file.replace(/\.html$/, '');
      const html = fs.readFileSync(path.join(contentDir(lang), file), 'utf8');
      const localSrcs = [...new Set([...html.matchAll(/src="(\/[^"]+)"/g)].map((m) => m[1]))];
      const ukSlug = localizeSegment(slug, 'uk');
      const art = LEGACY_ARTICLE_ART[ukSlug] || {};
      const sizes = new Map(await Promise.all([...localSrcs, art.cover].filter(Boolean).map(async (s) => [s, await publicImageSize(s)])));
      const parsed = parseStaticArticle(html, { siteUrl, imageSize: (s) => sizes.get(s) || null });
      const [d, m, y] = parsed.meta.date.split('.');
      const iso = y ? `${y}-${m}-${d}` : null;
      const ruSlug = localizeSegment(slug, 'ru');
      const hasRu = fs.existsSync(path.join(contentDir('ru'), `${ruSlug}.html`));
      const coverSize = art.cover ? sizes.get(art.cover) : null;
      posts.push({
        source: 'static',
        id: `static:${ukSlug}`,
        status: 'published',
        lang,
        slug,
        title: parsed.meta.title,
        seoTitle: parsed.meta.seoTitle,
        description: parsed.meta.description,
        excerpt: parsed.meta.description,
        topic: art.topic || null,
        categoryId: null,
        cover: art.cover ? { src: art.cover, width: coverSize?.width || null, height: coverSize?.height || null, alt: parsed.meta.title } : null,
        datePublished: iso,
        date: parsed.meta.date,
        dateModified: iso ? `${iso}T00:00:00.000Z` : null,
        paths: { uk: `uk/blog/${ukSlug}`, ru: hasRu ? `ru/blog/${ruSlug}` : null },
        blocks: parsed.blocks,
        shopCodes: parsed.shopCodes,
        toc: parsed.toc,
        readingMinutes: parsed.readingMinutes,
        productRefs: parsed.productRefs,
      });
    }
  }
  return posts;
}

// ---------------------------------------------------------------- published posts (cached)

const byDateDesc = (a, b) => String(b.datePublished).localeCompare(String(a.datePublished)) || String(b.dateModified).localeCompare(String(a.dateModified));

async function loadPublished() {
  const [cms, files] = await Promise.all([queryCmsPosts(), readStaticPosts()]);
  // A Directus post replaces the legacy file of the same article (same uk or ru path).
  const taken = new Set(cms.flatMap((p) => [p.paths.uk, p.paths.ru]).filter(Boolean));
  const legacy = files.filter((p) => !taken.has(p.paths.uk) && !taken.has(p.paths.ru));
  const all = [...cms, ...legacy];
  return Object.fromEntries(LOCALES.map((lang) => [lang, all.filter((p) => p.lang === lang).sort(byDateDesc)]));
}

const getPublished = unstable_cache(loadPublished, ['blog', 'published-v2'], {
  revalidate: BLOG_REVALIDATE_SECONDS,
  tags: [BLOG_CACHE_TAG],
});

/** Published posts in `lang`, newest first. */
export async function listPosts(lang) {
  return (await getPublished())[lang === 'ru' ? 'ru' : 'uk'] || [];
}

/**
 * One post by its slug in `lang`, or null. `preview` (Directus Live Preview / draft mode) reads the
 * database directly, drafts included.
 */
export async function getPost(slug, lang, { preview = false } = {}) {
  const locale = lang === 'ru' ? 'ru' : 'uk';
  if (preview) {
    const drafts = (await queryCmsPosts({ includeDrafts: true })).filter((p) => p.lang === locale && p.slug === slug);
    if (drafts[0]) return drafts[0];
  }
  return (await listPosts(locale)).find((p) => p.slug === slug) ?? null;
}

/** Slug of a post for Live Preview: { lang, slug } of its uk (else ru) version, drafts included. */
export async function getPreviewTarget(postId, lang) {
  const posts = await queryCmsPosts({ includeDrafts: true, postIds: [Number(postId)] });
  const wanted = posts.find((p) => p.lang === lang) || posts.find((p) => p.lang === 'uk') || posts[0];
  return wanted ? { lang: wanted.lang, slug: wanted.slug } : null;
}

const getRedirects = unstable_cache(
  async () => {
    if (!process.env.DATABASE_URL) return [];
    return getDb()('blog_slug_redirects').select('blog_post_id', 'locale', 'old_slug');
  },
  ['blog', 'redirects'],
  { revalidate: BLOG_REVALIDATE_SECONDS, tags: [BLOG_CACHE_TAG] }
);

/**
 * Where an unknown /<lang>/blog/<slug> should 301 to, or null: an old slug of a post (changed in
 * Directus), or the other language's slug of a post (/ru/blog/<uk slug>).
 */
export async function getPostRedirect(slug, lang) {
  const locale = lang === 'ru' ? 'ru' : 'uk';
  const posts = await getPublished();
  const all = [...posts.uk, ...posts.ru];
  const pathOf = (post) => (post.paths[locale] || post.paths.uk);

  const old = (await getRedirects()).find((r) => r.old_slug === slug && r.locale === locale)
    || (await getRedirects()).find((r) => r.old_slug === slug);
  if (old) {
    const post = all.find((p) => p.source === 'cms' && p.id === old.blog_post_id);
    if (post) return `/${pathOf(post)}`;
  }
  const other = all.find((p) => p.slug === slug && p.lang !== locale);
  return other ? `/${pathOf(other)}` : null;
}

/** Related posts in the same language (topic, category, shared products, then newest). */
export async function getRelatedPosts(post, limit = 3) {
  return pickRelated(post, await listPosts(post.lang), limit);
}
