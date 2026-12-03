import * as cheerio from 'cheerio';

// Pure helpers of the blog (src/lib/blog.js): no database, no server-only import — unit-tested in
// test/blog/blog-post.test.mjs.
//
// A post, whatever its source (Directus or a legacy file in src/content), becomes:
//   { …meta, blocks: Block[], toc: [{ id, text }], readingMinutes, productRefs: { ids, codes } }
//   Block = { type: 'html', html }
//         | { type: 'image', image: { src, width, height, alt }, caption, size: 'wide'|'column', product? }
//         | { type: 'products', items: [{ id? , code? }] }        (consecutive product blocks merged)
//         | { type: 'link', href, target: { kind: 'product'|'category'|'post', … }, fallbackHtml }
//                                                                (a site link alone on its line → card)

const pad = (n) => String(n).padStart(2, '0');

export const TOPICS = ['gifts', 'guides', 'care', 'trends'];

/** Date parts of an instant in Kyiv time → { iso: 'YYYY-MM-DD', dmy: 'DD.MM.YYYY' } */
export function kyivDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return { iso: null, dmy: '' };
  const [y, m, day] = d.toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' }).split('-');
  return { iso: `${y}-${m}-${day}`, dmy: `${pad(day)}.${pad(m)}.${y}` };
}

/** Removes scripts, event handlers and javascript: URLs from CMS rich text. */
export function sanitizeHtml(html) {
  const $ = cheerio.load(html || '', null, false);
  $('script, style, iframe, object, embed, form, link, meta, base').remove();
  $('*').each((_, el) => {
    for (const name of Object.keys(el.attribs || {})) {
      const value = el.attribs[name].replace(/[\s\u0000-\u001f]/g, '').toLowerCase();
      if (name.startsWith('on') || (['href', 'src', 'xlink:href', 'action', 'formaction'].includes(name)
        && /^(javascript|vbscript|data:text)/.test(value))) {
        $(el).removeAttr(name);
      }
    }
  });
  return $.html();
}

// Ukrainian / Russian → Latin, for heading anchors (#yak-vybraty-rozmir).
const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'e', ъ: '', "'": '', '’': '', 'ʼ': '',
};

export function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'section';
}

/**
 * Article HTML as the site renders it: sanitized, one H1 per page (h1 → h2), no inline styles or
 * editor classes, anchors on h2 (table of contents), site links made relative, external links
 * opened safely, lazy images, empty paragraphs dropped.
 * @param {string} html
 * @param {{ siteUrl?: string, usedIds?: Set<string> }} options  usedIds is shared across the blocks of one article
 * @returns {{ html: string, headings: { id: string, text: string }[], words: number }}
 */
export function prepareArticleHtml(html, { siteUrl = '', usedIds = new Set() } = {}) {
  const $ = cheerio.load(sanitizeHtml(html), null, false);
  $('h1').each((_, el) => { el.tagName = 'h2'; });
  $('h4, h5, h6').each((_, el) => { el.tagName = 'h3'; });
  $('[style]').removeAttr('style');
  $('[class]').removeAttr('class');
  $('font, span:not([lang])').each((_, el) => { $(el).replaceWith($(el).contents()); });
  $('p').each((_, el) => {
    const $p = $(el);
    if (!$p.text().replace(/ /g, ' ').trim() && !$p.find('img, br + *').length) $p.remove();
  });

  const site = siteUrl.replace(/\/$/, '');
  $('a[href]').each((_, el) => {
    const $a = $(el);
    let href = String($a.attr('href')).trim();
    if (site && href.startsWith(site)) href = href.slice(site.length) || '/';
    href = href.replace(/^https?:\/\/(www\.)?daisy-jewellery\.com\.ua/i, '') || '/';
    $a.attr('href', href);
    $a.removeAttr('target');
    if (/^https?:\/\//i.test(href)) $a.attr({ target: '_blank', rel: 'noopener noreferrer' });
  });
  $('img').each((_, el) => {
    $(el).attr({ loading: 'lazy', decoding: 'async' });
    if (!$(el).attr('alt')) $(el).attr('alt', '');
  });

  const headings = [];
  $('h2').each((_, el) => {
    const $h = $(el);
    const text = $h.text().replace(/\s+/g, ' ').trim();
    if (!text) { $h.remove(); return; }
    let id = $h.attr('id') && /^[a-z0-9-]+$/.test($h.attr('id')) ? $h.attr('id') : slugifyHeading(text);
    for (let n = 2; usedIds.has(id); n += 1) id = `${slugifyHeading(text)}-${n}`;
    usedIds.add(id);
    $h.attr('id', id);
    headings.push({ id, text });
  });

  // text nodes joined with spaces: element.text() would glue «…кінець</p><h2>Початок» into one word
  const textNodes = [];
  const walk = (nodes) => nodes.forEach((n) => { if (n.type === 'text') textNodes.push(n.data); else if (n.children) walk(n.children); });
  walk($.root().toArray()[0]?.children || []);
  const words = textNodes.join(' ').replace(/&nbsp;|\u00a0/g, ' ').split(/\s+/).filter(Boolean).length;
  return { html: $.html().trim(), headings, words };
}

export const readingMinutes = (words) => Math.max(1, Math.round(words / 200));

/**
 * What a site link points to: a product page (/uk/<category>/<prefix>/<code>), a blog article
 * (/uk/blog/<slug>) or a one-segment page that may be a category (/uk/kabluchki). null otherwise.
 */
export function classifyHref(href) {
  const path = String(href || '').split(/[?#]/)[0].replace(/\/+$/, '');
  let m = path.match(/^\/(uk|ru)\/blog\/([a-z0-9-]+)$/);
  if (m) return { kind: 'post', lang: m[1], slug: m[2] };
  m = path.match(/^\/(uk|ru)\/[a-z0-9-]+\/[a-z0-9-]+\/([0-9A-Za-z-]+)$/);
  if (m) return { kind: 'product', lang: m[1], code: m[2] };
  m = path.match(/^\/(uk|ru)\/([a-z0-9-]+)$/);
  if (m && m[2] !== 'blog') return { kind: 'category', lang: m[1], slug: m[2] };
  return null;
}

/**
 * A link that stands alone on its line (a paragraph, or a line between <br>s, containing nothing but
 * one site link) becomes a
 * «link» block, shown as a card with a photo: product, category or article. Links inside a sentence
 * stay text. `fallbackHtml` is the original paragraph, used when the target is not found.
 * @param {string} html  prepared article HTML (prepareArticleHtml)
 * @returns {object[]} html / link blocks in order
 */
export function splitStandaloneLinks(html) {
  const $ = cheerio.load(html, null, false);
  const blocks = [];
  let buffer = '';
  const flush = () => { if (buffer.trim()) blocks.push({ type: 'html', html: buffer.trim() }); buffer = ''; };

  /** The site link a line (list of nodes) consists of, or null. */
  const standalone = (nodes) => {
    const $line = $('<span></span>').append(nodes.map((n) => $(n).clone()));
    const links = $line.find('a[href]').add($line.children('a[href]'));
    if (links.length !== 1 || $line.find('img').length) return null;
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    if (!norm($line.text()) || norm($line.text()) !== norm(links.text())) return null;
    const target = classifyHref(links.attr('href'));
    return target ? { href: links.attr('href'), label: norm(links.text()), target, fallbackHtml: `<p>${$.html(nodes)}</p>` } : null;
  };

  /** A paragraph (or loose inline content) split at <br>: link-only lines become link blocks. */
  const splitLines = (nodes, wrap) => {
    const lines = [[]];
    for (const n of nodes) {
      if (n.type === 'tag' && n.name === 'br') lines.push([]);
      else lines[lines.length - 1].push(n);
    }
    const found = lines.map(standalone);
    if (!found.some(Boolean)) return false;
    let text = [];
    const flushText = () => {
      const parts = text.map((l) => $.html(l)).filter((h) => h.replace(/&nbsp;|\s/g, ''));
      if (parts.length) buffer += wrap(parts.join('<br>'));
      text = [];
    };
    lines.forEach((line, k) => {
      if (!found[k]) { text.push(line); return; }
      flushText();
      flush();
      blocks.push({ type: 'link', ...found[k] });
    });
    flushText();
    return true;
  };

  let loose = []; // text / inline nodes outside any block element
  const flushLoose = () => {
    if (loose.length && !splitLines(loose, (h) => `<p>${h}</p>`)) buffer += loose.map((n) => $.html(n)).join('');
    loose = [];
  };
  const BLOCK = new Set(['p', 'div', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'hr', 'table', 'figure', 'img']);

  for (const el of $.root().contents().toArray()) {
    if (el.type !== 'tag' || !BLOCK.has(el.name)) { loose.push(el); continue; }
    flushLoose();
    if ((el.name === 'p' || el.name === 'div') && splitLines($(el).contents().toArray(), (h) => `<${el.name}>${h}</${el.name}>`)) continue;
    buffer += $.html(el);
  }
  flushLoose();
  flush();
  return blocks;
}

/** Product codes of standalone product links (fetched with the article's products). */
const linkCodes = (blocks) => blocks.filter((b) => b.type === 'link' && b.target.kind === 'product').map((b) => b.target.code);

/**
 * Directus blocks (blog_blocks rows, in order) → render blocks. Consecutive product blocks become one
 * products block (1 product = card in the text, 2+ = grid).
 * @param {object[]} rows   { type, body, image, alt, caption, size, product_id, image_* }
 * @param {{ imageSrc: (row) => string|null, siteUrl?: string, fallbackAlt?: string }} options
 */
export function buildBlocks(rows, { imageSrc, siteUrl, fallbackAlt = '' } = {}) {
  const usedIds = new Set();
  const blocks = [];
  const toc = [];
  const ids = new Set();
  let words = 0;

  for (const row of rows) {
    if (row.type === 'text') {
      const prepared = prepareArticleHtml(row.body, { siteUrl, usedIds });
      if (!prepared.html) continue;
      words += prepared.words;
      toc.push(...prepared.headings);
      blocks.push(...splitStandaloneLinks(prepared.html));
    } else if (row.type === 'image') {
      const src = imageSrc(row);
      if (!src) continue;
      if (row.product_id) ids.add(Number(row.product_id));
      blocks.push({
        type: 'image',
        image: { src, width: row.image_width || null, height: row.image_height || null, alt: row.alt || fallbackAlt },
        caption: row.caption || '',
        size: row.size === 'column' ? 'column' : 'wide',
        product: row.product_id ? { id: Number(row.product_id) } : null,
      });
    } else if (row.type === 'product' && row.product_id) {
      ids.add(Number(row.product_id));
      const last = blocks[blocks.length - 1];
      if (last?.type === 'products') last.items.push({ id: Number(row.product_id) });
      else blocks.push({ type: 'products', items: [{ id: Number(row.product_id) }] });
    }
  }
  return { blocks: splitLead(blocks), toc, readingMinutes: readingMinutes(words), productRefs: { ids: [...ids], codes: linkCodes(blocks) } };
}

/**
 * The opening paragraphs (before the first h2) of the first text block become a «lead» block, shown
 * larger with a drop cap. Only the first paragraph; the rest stays body text.
 */
export function splitLead(blocks) {
  const [first, ...rest] = blocks;
  if (first?.type !== 'html') return blocks;
  const $ = cheerio.load(first.html, null, false);
  const top = $.root().children().toArray();
  const lead = [];
  for (const el of top) {
    if (el.tagName !== 'p' || lead.length === 1) break;
    lead.push(el);
  }
  if (!lead.length) return blocks;
  const leadHtml = lead.map((el) => $.html(el)).join('');
  lead.forEach((el) => $(el).remove());
  const remainder = $.html().trim();
  return [{ type: 'lead', html: leadHtml }, ...(remainder ? [{ type: 'html', html: remainder }] : []), ...rest];
}

// Cover photo (from /public) and topic of the legacy articles in src/content, which had none. Keyed by
// the Ukrainian slug; used by the site and by scripts/import-blog-to-directus.mjs.
export const LEGACY_ARTICLE_ART = {
  'podarunok-divchyni-na-14-lyutoho': { cover: '/home/hero/gift-desktop.webp', topic: 'gifts' },
  'podarunok-na-8-bereznya': { cover: '/blog/first-post-image.png', topic: 'gifts' },
  'shcho-podaruvaty-na-mykolaya': { cover: '/category/service-boxes.webp', topic: 'gifts' },
  'shcho-podaruvaty-na-novyi-rik': { cover: '/home/hero/collection-desktop.webp', topic: 'gifts' },
  'yak-vyznachyty-rozmir-kabluchky': { cover: '/home/category-rings.jpg', topic: 'guides', category: 'rings' },
};

const PRODUCT_HREF = /\/(kabluchki|koltsa|serezhky|sergi|kolye|braslety)\/[^/?#]+\/([0-9A-Za-z-]+)\/?(?:[?#].*)?$/;

/**
 * A legacy article file (src/content/<lang>/<slug>.html) → meta + render blocks. Photos linking to a
 * product become an image block with that product; product promo cards become a products block.
 * @param {string} fileHtml
 * @param {{ siteUrl?: string, imageSize?: (src) => { width, height } | null }} options
 */
export function parseStaticArticle(fileHtml, { siteUrl, imageSize = () => null } = {}) {
  const $ = cheerio.load(fileHtml || '');
  const title = $('h1').first().text().trim() || $('#title').text().trim();
  const meta = {
    title,
    seoTitle: $('#title').text().trim() || title,
    description: $('#description').text().trim(),
    date: $('#date').text().trim(),
  };

  const rows = [];
  const codes = new Set();
  const codeOf = (href) => String(href || '').match(PRODUCT_HREF)?.[2] || null;
  const promo = [];

  $('main > section, body > section').each((_, section) => {
    const $s = $(section);
    if ($s.hasClass('blog-promo-section')) {
      $s.find('a[href]').each((__, a) => {
        const code = codeOf($(a).attr('href'));
        if (code && !promo.includes(code)) promo.push(code);
      });
      return;
    }
    let buffer = '';
    const flush = () => { if (buffer.trim()) rows.push({ type: 'text', body: buffer }); buffer = ''; };
    $s.children().each((__, el) => {
      const $el = $(el);
      const img = el.tagName === 'img' ? $el : el.tagName === 'a' && $el.children().length === 1 ? $el.children('img') : null;
      if (img?.length) {
        flush();
        const src = img.attr('src') || '';
        const code = el.tagName === 'a' ? codeOf($el.attr('href')) : null;
        if (code) codes.add(code);
        rows.push({ type: 'image', src, alt: img.attr('alt') || '', code });
        return;
      }
      buffer += $.html(el);
    });
    flush();
  });

  const usedIds = new Set();
  const blocks = [];
  const toc = [];
  let words = 0;
  for (const row of rows) {
    if (row.type === 'text') {
      const prepared = prepareArticleHtml(row.body, { siteUrl, usedIds });
      if (!prepared.html) continue;
      words += prepared.words;
      toc.push(...prepared.headings);
      blocks.push(...splitStandaloneLinks(prepared.html));
    } else {
      const size = imageSize(row.src);
      // A packshot from the old CDN linked to a product: show the live product card instead.
      if (row.code && !row.src.startsWith('/')) {
        blocks.push({ type: 'products', items: [{ code: row.code }] });
        continue;
      }
      blocks.push({
        type: 'image',
        image: { src: row.src, width: size?.width || null, height: size?.height || null, alt: row.alt || title },
        caption: '',
        size: 'wide',
        product: row.code ? { code: row.code } : null,
      });
    }
  }
  promo.forEach((code) => codes.add(code));
  linkCodes(blocks).forEach((code) => codes.add(code));
  return {
    meta,
    blocks: splitLead(blocks),
    shopCodes: promo,
    toc,
    readingMinutes: readingMinutes(words),
    productRefs: { ids: [], codes: [...codes] },
  };
}

/**
 * Up to `limit` other posts: same topic, same category and shared products rank first, then the
 * newest. Never the post itself.
 */
export function pickRelated(post, posts, limit = 3) {
  const own = new Set([...(post.productRefs?.ids || []).map((id) => `i${id}`), ...(post.productRefs?.codes || []).map((c) => `c${c}`)]);
  return posts
    .filter((p) => p.slug !== post.slug)
    .map((p) => {
      let score = 0;
      if (post.topic && p.topic === post.topic) score += 2;
      if (post.categoryId && p.categoryId === post.categoryId) score += 2;
      for (const id of p.productRefs?.ids || []) if (own.has(`i${id}`)) score += 1;
      for (const code of p.productRefs?.codes || []) if (own.has(`c${code}`)) score += 1;
      return { p, score };
    })
    .sort((a, b) => b.score - a.score || String(b.p.datePublished).localeCompare(String(a.p.datePublished)))
    .slice(0, limit)
    .map(({ p }) => p);
}
