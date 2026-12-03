import 'server-only';
import { getCatalogProductsByCodes, getCatalogProductsByIds } from './catalog';
import { toCardModel } from '../components/Category/cardModel';
import { CATEGORY_STATIC_IMAGES } from '../components/Home/Categories/Categories';
import { getCachedCategories } from './dataCache';
import { categoryHref } from './catalog/categories';
import { listPosts } from './blog';

// Live product data for blog articles: blocks store product ids (Directus) or codes (legacy files);
// name, photos, current price, badges and URL come from the catalog (cached under the catalog tags,
// purged when a product changes). Inactive / deleted products are simply absent.

/**
 * @param {{ ids?: number[], codes?: string[] }} refs
 * @param {'uk'|'ru'} lang
 * @returns {Promise<{ byId: Map<number, object>, byCode: Map<string, object> }>}  card models (Category/cardModel)
 */
export async function getProductCards(refs, lang) {
  const ids = [...new Set((refs.ids || []).map(Number))].sort((a, b) => a - b);
  const codes = [...new Set((refs.codes || []).map(String))].sort();
  const [byIdList, byCodeList] = await Promise.all([
    ids.length ? getCatalogProductsByIds(ids, lang).catch(() => []) : [],
    codes.length ? getCatalogProductsByCodes(codes, lang).catch(() => []) : [],
  ]);
  const card = (p) => ({ ...toCardModel(p, { lang }), category: p.category });
  const byId = new Map(byIdList.map((p) => [Number(p.id), card(p)]));
  const byCode = new Map(byCodeList.map((p) => [String(p.code), card(p)]));
  for (const c of byId.values()) byCode.set(String(c.code), c);
  return { byId, byCode };
}

/** A block product reference → its card, or null when the product is not on sale. */
export const resolveCard = (ref, cards) =>
  (ref?.id != null ? cards.byId.get(Number(ref.id)) : null) || (ref?.code != null ? cards.byCode.get(String(ref.code)) : null) || null;

/**
 * Post blocks with live product cards attached; product blocks whose products are all gone are
 * dropped, an image keeps its photo without the product. Also returns the article's products in
 * order of appearance (for «Прикраси зі статті»).
 */
export async function attachProducts(post, lang) {
  const refs = { ids: [...(post.productRefs?.ids || [])], codes: [...(post.productRefs?.codes || []), ...(post.shopCodes || [])] };
  const cards = await getProductCards(refs, lang);
  const seen = new Map();
  const remember = (c) => { if (c && !seen.has(c.code)) seen.set(c.code, c); return c; };

  const needsPages = post.blocks.some((b) => b.type === 'link' && b.target.kind !== 'product');
  const [categories, posts] = needsPages
    ? await Promise.all([getCachedCategories().catch(() => []), listPosts(lang)])
    : [[], []];

  const blocks = post.blocks
    .map((block) => {
      if (block.type === 'link') {
        const card = linkCard(block, { lang, cards, categories, posts, self: post });
        if (card?.kind === 'product') remember(card.product);
        // target not found (unpublished, unknown page): the paragraph stays a text link
        return card ? { ...block, card } : { type: 'html', html: block.fallbackHtml };
      }
      if (block.type === 'products') {
        const items = block.items.map((ref) => remember(resolveCard(ref, cards))).filter(Boolean);
        return items.length ? { ...block, items } : null;
      }
      if (block.type === 'image' && block.product) {
        return { ...block, product: remember(resolveCard(block.product, cards)) };
      }
      return block;
    })
    .filter(Boolean);
  for (const code of post.shopCodes || []) remember(resolveCard({ code }, cards));
  return { blocks, products: [...seen.values()] };
}

/** Card data of a standalone link (src/lib/blogPost.js splitStandaloneLinks), or null. */
function linkCard(block, { lang, cards, categories, posts, self }) {
  const { target } = block;
  if (target.kind === 'product') {
    const product = resolveCard({ code: target.code }, cards);
    return product ? { kind: 'product', product } : null;
  }
  if (target.kind === 'category') {
    const c = categories.find((cat) => cat.productCount > 0 && (cat.uk.slug === target.slug || cat.ru.slug === target.slug));
    if (!c) return null;
    const image = c.image || CATEGORY_STATIC_IMAGES[c.key]?.src || null;
    return { kind: 'category', href: categoryHref(c, lang), title: c[lang].name, text: c[lang].description || '', image };
  }
  if (target.kind === 'post') {
    const p = posts.find((x) => x.slug === target.slug || x.paths.uk === `uk/blog/${target.slug}` || x.paths.ru === `ru/blog/${target.slug}`);
    if (!p || p.slug === self.slug) return null;
    return { kind: 'post', href: `/${p.paths[lang] || p.paths.uk}`, title: p.title, text: p.excerpt, image: p.cover?.src || null, minutes: p.readingMinutes };
  }
  return null;
}
