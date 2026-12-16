// Catalog queries (Knex + PostgreSQL). Pure data access: every function takes the
// Knex instance as its first argument, so it runs in Server Components (via
// ./index.js, which adds caching) and in plain Node tests.
//
// Storefront visibility rule (docs/database/architecture.md §5):
//   product.status = 'active', category active, price present.
// Texts come from product_i18n / category_i18n / attribute*_i18n, which fall back
// to the default locale (uk) when a translation or a single field is missing.

import { mapAttributes, mapCategory, mapProduct, mapVariant } from './mapper.js';
import { toCategoryDbCode, toCategoryKey } from './categories.js';
import { getArticleBase } from '../../helpers/productFamily.js';

export const LOCALES = ['uk', 'ru'];
export const DEFAULT_LOCALE = 'uk';
export const SORTS = ['default', 'newest', 'price_asc', 'price_desc', 'title'];
export const MAX_LIMIT = 100;

export const normalizeLocale = (locale) => (LOCALES.includes(locale) ? locale : DEFAULT_LOCALE);

const clampLimit = (limit, fallback = 16) => {
  const n = Number.parseInt(limit, 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, MAX_LIMIT);
};
const clampOffset = (offset) => {
  const n = Number.parseInt(offset, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const EFFECTIVE_PRICE = 'COALESCE(p.sale_price, p.price)';
// DNTrade listed cards by numeric code; keep that as the default order.
const CODE_ORDER = "CASE WHEN p.legacy_code ~ '^[0-9]+$' THEN p.legacy_code::bigint END";

/** Base query: visible products with localized texts, images and collection codes. */
function baseQuery(db, locale) {
  return db({ p: 'products' })
    .join({ c: 'categories' }, function joinCategory() {
      this.on('c.id', 'p.category_id').andOn(db.raw("c.status = 'published'"));
    })
    .join({ i: 'product_i18n' }, function joinI18n() {
      this.on('i.product_id', 'p.id').andOn('i.locale', db.raw('?', [locale]));
    })
    .where('p.status', 'active')
    .whereNotNull('p.price');
}

// [{ slug, value, color }] of one attribute of the row's product, texts in the row's locale.
const attributeJson = (db, code, alias) => db.raw(
  `COALESCE((SELECT json_agg(json_build_object('slug', av.slug, 'value', avi.value, 'color', av.swatch_color)
                ORDER BY av.sort_order, av.id)
                FROM product_attribute_values pav
                JOIN attribute_values av ON av.id = pav.attribute_value_id
                JOIN attributes a ON a.id = av.attribute_id AND a.code = ?
                JOIN attribute_value_i18n avi ON avi.attribute_value_id = av.id AND avi.locale = i.locale
                WHERE pav.product_id = p.id), '[]') AS ??`,
  [code, alias]
);

function selectProduct(db, qb) {
  return qb.select(
    'p.id', 'p.legacy_code', 'p.article', 'p.price', 'p.sale_price', 'p.avg_weight_g',
    'p.source_created_at', 'p.updated_at', 'c.code as category_code',
    db.raw('(SELECT json_object_agg(ci.locale, ci.url_prefix) FROM category_i18n ci WHERE ci.category_id = c.id) AS category_paths'),
    'i.locale', 'i.title', 'i.slug', 'i.short_description', 'i.description',
    'i.seo_title', 'i.seo_description', 'i.is_fallback',
    // R2 keys; mapper.js turns them into URLs
    db.raw(`ARRAY(SELECT pi.r2_key FROM product_images pi WHERE pi.product_id = p.id AND pi.r2_key IS NOT NULL
                  ORDER BY pi.sort_order, pi.id) AS image_keys`),
    // uk insertion / coating values: keywords for the card descriptor (cardModel.getDescriptor)
    db.raw(`ARRAY(SELECT t.value FROM product_attribute_values pav
                  JOIN attribute_values av ON av.id = pav.attribute_value_id
                  JOIN attributes a ON a.id = av.attribute_id AND a.code IN ('insertion', 'coating')
                  JOIN attribute_value_translations t ON t.attribute_value_id = av.id AND t.locale = 'uk'
                  WHERE pav.product_id = p.id ORDER BY a.sort_order, av.sort_order) AS spec_terms`),
    // insertion (with swatch colour) / coating values in the page locale: variant swatches
    // (productFamily.getVariantFacet), which also need them for sibling cards
    attributeJson(db, 'insertion', 'insertions'),
    attributeJson(db, 'coating', 'coatings'),
    attributeJson(db, 'insertion_color', 'insertion_colors'),
    db.raw(`ARRAY(SELECT co.code FROM collection_products cp
                  JOIN collections co ON co.id = cp.collection_id AND co.is_active
                  WHERE cp.product_id = p.id ORDER BY co.sort_order, co.id) AS collection_codes`)
  );
}

/**
 * Filters shared by listing, counting and search.
 * @param {object} f
 * @param {string} [f.category]     storefront key ('ring') or DB code ('rings')
 * @param {string[]} [f.categories] narrow to products of any of these categories (keys or codes)
 * @param {string} [f.collection]   collections.code ('popular', 'new', …)
 * @param {Record<string,string[]>} [f.attributes]  { insertion: ['onyx'] } (attribute code → value slugs)
 * @param {number} [f.priceMin] / [f.priceMax]  on the effective (sale) price
 * @param {boolean} [f.inStock]     at least one variant with stock NULL (untracked) or > 0
 * @param {number[]} [f.sizes]      at least one in-stock variant of one of these sizes
 * @param {string} [f.q]            search text (every word must match title, uk title, insertion, clasp, article or code)
 * @param {string[]} [f.codes]      restrict to these product codes
 * @param {number} [f.excludeId]
 */
function applyFilters(db, qb, f = {}) {
  // Listing of a category: its own products, or — when it shows a collection (categories.collection_id,
  // migration 20261119000004) — that collection's products, which keep their own category and URLs.
  const inCategories = (keys) =>
    qb.whereExists(
      db.select(1).from({ fc: 'categories' })
        .whereIn('fc.code', keys.map((k) => toCategoryDbCode(k) || '__none__'))
        .where(function ownOrCollection() {
          this.where(function own() { this.whereNull('fc.collection_id').whereRaw('fc.id = p.category_id'); })
            .orWhereExists(
              db.select(1).from({ fcp: 'collection_products' })
                .join({ fco: 'collections' }, 'fco.id', 'fcp.collection_id')
                .whereRaw('fcp.collection_id = fc.collection_id AND fcp.product_id = p.id')
                .where('fco.is_active', true)
            );
        })
    );
  if (f.category) inCategories([f.category]);
  // «Категорія» filter: any of the selected categories (OR), within the page scope above (AND)
  if (f.categories?.length) inCategories(f.categories);
  // The product's own category (product pages, sitemap): never a collection shown by another category.
  if (f.ownCategory) qb.where('c.code', toCategoryDbCode(f.ownCategory) || '__none__');
  if (f.collection) {
    qb.whereExists(
      db.select(1).from({ cp: 'collection_products' })
        .join({ co: 'collections' }, 'co.id', 'cp.collection_id')
        .whereRaw('cp.product_id = p.id').andWhere('co.code', f.collection).andWhere('co.is_active', true)
    );
  }
  for (const [attribute, slugs] of Object.entries(f.attributes || {})) {
    const values = [].concat(slugs || []).map(String).filter(Boolean);
    if (!values.length) continue;
    qb.whereExists(
      db.select(1).from({ pav: 'product_attribute_values' })
        .join({ av: 'attribute_values' }, 'av.id', 'pav.attribute_value_id')
        .join({ a: 'attributes' }, 'a.id', 'av.attribute_id')
        .whereRaw('pav.product_id = p.id').andWhere('a.code', attribute).whereIn('av.slug', values)
    );
  }
  if (f.priceMin != null && Number.isFinite(Number(f.priceMin))) qb.whereRaw(`${EFFECTIVE_PRICE} >= ?`, [Number(f.priceMin)]);
  if (f.priceMax != null && Number.isFinite(Number(f.priceMax))) qb.whereRaw(`${EFFECTIVE_PRICE} <= ?`, [Number(f.priceMax)]);
  if (f.inStock) {
    qb.whereExists(
      db.select(1).from({ v: 'product_variants' })
        .whereRaw('v.product_id = p.id AND (v.stock_qty IS NULL OR v.stock_qty > 0)')
    );
  }
  const sizes = [].concat(f.sizes || []).map(Number).filter(Number.isFinite);
  if (sizes.length) {
    qb.whereExists(
      db.select(1).from({ v: 'product_variants' })
        .whereRaw('v.product_id = p.id AND (v.stock_qty IS NULL OR v.stock_qty > 0)')
        .whereIn('v.size', sizes)
    );
  }
  if (f.codes) qb.whereIn('p.legacy_code', f.codes.map(String));
  if (f.ids) qb.whereIn('p.id', f.ids.map(Number).filter(Number.isInteger));
  if (f.excludeId) qb.whereNot('p.id', f.excludeId);

  const words = String(f.q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  for (const word of words) {
    const like = `%${escapeLike(word)}%`;
    qb.where(function matchWord() {
      this.whereRaw('i.title ILIKE ?', [like])
        .orWhereExists(
          db.select(1).from({ dt: 'product_translations' })
            .join({ dl: 'locales' }, function onDefault() { this.on('dl.code', 'dt.locale').andOn(db.raw('dl.is_default')); })
            .whereRaw('dt.product_id = p.id AND dt.title ILIKE ?', [like])
        )
        // insertion / clasp names (any locale), so quick links like «Без вставок» / «англійськ» work
        .orWhereExists(
          db.select(1).from({ qpav: 'product_attribute_values' })
            .join({ qav: 'attribute_values' }, 'qav.id', 'qpav.attribute_value_id')
            .join({ qa: 'attributes' }, 'qa.id', 'qav.attribute_id')
            .join({ qt: 'attribute_value_translations' }, 'qt.attribute_value_id', 'qav.id')
            .whereRaw("qpav.product_id = p.id AND qa.code IN ('insertion', 'clasp') AND qt.value ILIKE ?", [like])
        )
        .orWhereRaw('p.article ILIKE ?', [like])
        .orWhere('p.legacy_code', word);
    });
  }
  return qb;
}

function applySort(db, qb, sort) {
  switch (sort) {
    case 'newest':
      return qb.orderByRaw('COALESCE(p.source_created_at, p.created_at) DESC, p.id DESC');
    case 'price_asc':
      return qb.orderByRaw(`${EFFECTIVE_PRICE} ASC, ${CODE_ORDER} ASC NULLS LAST, p.id`);
    case 'price_desc':
      return qb.orderByRaw(`${EFFECTIVE_PRICE} DESC, ${CODE_ORDER} ASC NULLS LAST, p.id`);
    case 'title':
      return qb.orderByRaw('i.title ASC, p.id');
    default:
      return qb.orderByRaw(`${CODE_ORDER} ASC NULLS LAST, p.id`);
  }
}

/**
 * Paginated product listing (category, collection, search, filters, sort).
 * @returns {Promise<{ products: object[], total: number, hasMore: boolean, limit: number, offset: number }>}
 */
export async function listProducts(db, options = {}) {
  const locale = normalizeLocale(options.locale);
  const limit = clampLimit(options.limit);
  const offset = clampOffset(options.offset);
  const sort = SORTS.includes(options.sort) ? options.sort : 'default';

  const filtered = () => applyFilters(db, baseQuery(db, locale), options);
  const [{ total }] = await filtered().count({ total: '*' });
  const rows = await applySort(db, selectProduct(db, filtered()), sort).limit(limit).offset(offset);

  const count = Number(total);
  return {
    products: rows.map((r) => mapProduct(r)),
    total: count,
    hasMore: offset + rows.length < count,
    limit,
    offset,
  };
}

/** Every visible product of a category (or all), default order. */
export async function listAllProducts(db, { category, locale, sort } = {}) {
  const qb = applySort(db, selectProduct(db, applyFilters(db, baseQuery(db, normalizeLocale(locale)), { category })), sort);
  const rows = await qb;
  return rows.map((r) => mapProduct(r));
}

export async function countProducts(db, filters = {}) {
  const [{ total }] = await applyFilters(db, baseQuery(db, normalizeLocale(filters.locale)), filters).count({ total: '*' });
  return Number(total);
}

/**
 * One product by its public code (the number in current URLs), optionally
 * restricted to a category so /kabluchki/…/<earring code> stays a 404.
 */
export async function getProductByCode(db, { code, category, locale, withVariants = true } = {}) {
  const value = String(code ?? '').trim();
  if (!/^[0-9A-Za-z-]{1,40}$/.test(value)) return null;
  const qb = applyFilters(db, baseQuery(db, normalizeLocale(locale)), { ownCategory: category });
  const row = await selectProduct(db, qb.where('p.legacy_code', value)).first();
  if (!row) return null;
  const product = mapProduct(row);
  if (withVariants) product.variants = await getVariants(db, row.id);
  product.attributes = await getProductAttributes(db, { productId: row.id, locale: row.locale });
  return product;
}

/**
 * Specification attributes of one product (insertion, insertion_color, metal, coating,
 * clasp, …) with texts in `locale` (uk fallback): [{ code, name, values: [{ slug, value }] }],
 * attributes and values in their sort order.
 */
export async function getProductAttributes(db, { productId, locale } = {}) {
  const loc = normalizeLocale(locale);
  const rows = await db({ pav: 'product_attribute_values' })
    .join({ av: 'attribute_values' }, 'av.id', 'pav.attribute_value_id')
    .join({ a: 'attributes' }, 'a.id', 'av.attribute_id')
    .join({ ai: 'attribute_i18n' }, function onAi() { this.on('ai.attribute_id', 'a.id').andOn('ai.locale', db.raw('?', [loc])); })
    .join({ avi: 'attribute_value_i18n' }, function onAvi() { this.on('avi.attribute_value_id', 'av.id').andOn('avi.locale', db.raw('?', [loc])); })
    .where('pav.product_id', productId)
    .orderBy([{ column: 'a.sort_order' }, { column: 'a.id' }, { column: 'av.sort_order' }, { column: 'avi.value' }])
    .select('a.code', 'ai.name', 'av.slug', 'avi.value');
  return mapAttributes(rows);
}

/** Products by codes, returned in the order of `codes` (missing ones skipped). */
export async function getProductsByCodes(db, { codes = [], locale } = {}) {
  const list = codes.map((c) => String(c)).filter(Boolean);
  if (!list.length) return [];
  const rows = await selectProduct(db, applyFilters(db, baseQuery(db, normalizeLocale(locale)), { codes: list }));
  const byCode = new Map(rows.map((r) => [String(r.legacy_code), mapProduct(r)]));
  return list.map((c) => byCode.get(c)).filter(Boolean);
}

/** Active products by id (blog product blocks), in the order of `ids` (missing / inactive ones skipped). */
export async function getProductsByIds(db, { ids = [], locale } = {}) {
  const list = [...new Set(ids.map(Number).filter(Number.isInteger))];
  if (!list.length) return [];
  const rows = await selectProduct(db, applyFilters(db, baseQuery(db, normalizeLocale(locale)), { ids: list }));
  const byId = new Map(rows.map((r) => [Number(r.id), mapProduct(r)]));
  return list.map((id) => byId.get(id)).filter(Boolean);
}

export async function getVariants(db, productId) {
  const rows = await db('product_variants')
    .select('id', 'size', 'size_label', 'weight_g', 'price', 'stock_qty')
    .where('product_id', productId)
    .orderByRaw('size NULLS FIRST, id');
  return rows.map(mapVariant);
}

/**
 * Sizes offered for a product, matching the DNTrade-era behaviour: every sized
 * variant (ring piece) of the products in the same category that share the article
 * (SKU). Sold-out pieces are included by default, as on the DNTrade storefront
 * (sizes can be ordered); pass `inStockOnly` to list only pieces in stock.
 * @returns {Promise<number[]>} sorted, unique
 */
export async function getSizesByArticle(db, { article, category = 'ring', inStockOnly = false } = {}) {
  const value = String(article ?? '').trim();
  if (!value) return [];
  const rows = await db({ v: 'product_variants' })
    .distinct('v.size')
    .join({ p: 'products' }, 'p.id', 'v.product_id')
    .join({ c: 'categories' }, 'c.id', 'p.category_id')
    .where('c.code', toCategoryDbCode(category) || '__none__')
    .where('p.status', 'active')
    .whereRaw('lower(btrim(p.article)) = lower(?)', [value])
    .whereNotNull('v.size')
    .modify((qb) => { if (inStockOnly) qb.whereRaw('(v.stock_qty IS NULL OR v.stock_qty > 0)'); })
    .orderBy('v.size');
  return rows.map((r) => Number(r.size));
}

/**
 * Related products: same category, ranked by shared collections + attribute
 * values, then by closeness of the code (neighbouring models).
 */
export async function getRelatedProducts(db, { productId, locale, limit = 8 } = {}) {
  const base = await db('products').select('id', 'category_id', 'legacy_code').where('id', productId).first();
  if (!base) return [];
  const qb = baseQuery(db, normalizeLocale(locale))
    .where('p.category_id', base.category_id)
    .whereNot('p.id', base.id);
  const rows = await selectProduct(db, qb)
    .select(db.raw(
      `((SELECT count(*) FROM collection_products a JOIN collection_products b
           ON b.collection_id = a.collection_id AND b.product_id = ? WHERE a.product_id = p.id)
      + (SELECT count(*) FROM product_attribute_values a JOIN product_attribute_values b
           ON b.attribute_value_id = a.attribute_value_id AND b.product_id = ? WHERE a.product_id = p.id)) AS score`,
      [base.id, base.id]
    ))
    .orderBy('score', 'desc')
    .orderByRaw(
      `abs(COALESCE(${CODE_ORDER}, 0) - ?) ASC, p.id`,
      [/^\d+$/.test(base.legacy_code || '') ? Number(base.legacy_code) : 0]
    )
    .limit(clampLimit(limit, 8));
  return rows.map((r) => mapProduct(r));
}

/**
 * Other cards of the same model: visible products in ANY category whose article
 * has the same base (see src/helpers/productFamily.js), default order. The product
 * page shows those of the same category as variant swatches and those of other
 * categories as the matching set.
 */
export async function getProductFamily(db, { productId, locale, limit = 24 } = {}) {
  const base = await db('products').select('id', 'article').where('id', productId).first();
  const articleBase = getArticleBase(base?.article);
  if (!articleBase) return [];
  const qb = baseQuery(db, normalizeLocale(locale))
    .whereNot('p.id', base.id)
    .whereRaw('lower(btrim(p.article)) LIKE ?', [`${escapeLike(articleBase)}%`]);
  const rows = await applySort(db, selectProduct(db, qb), 'default').limit(clampLimit(limit, 24) * 2);
  return rows
    .filter((r) => getArticleBase(r.article) === articleBase)
    .slice(0, clampLimit(limit, 24))
    .map((r) => mapProduct(r));
}

/** Filter options for a listing: attribute values with counts, price range, sizes. */
export async function getFacets(db, { category, collection, locale } = {}) {
  const loc = normalizeLocale(locale);
  const scope = () => applyFilters(db, baseQuery(db, loc), { category, collection });

  const [price] = await scope().select(
    db.raw(`min(${EFFECTIVE_PRICE}) AS min`), db.raw(`max(${EFFECTIVE_PRICE}) AS max`)
  );
  const attributeRows = await scope()
    .join({ pav: 'product_attribute_values' }, 'pav.product_id', 'p.id')
    .join({ av: 'attribute_values' }, 'av.id', 'pav.attribute_value_id')
    .join({ a: 'attributes' }, 'a.id', 'av.attribute_id')
    .join({ ai: 'attribute_i18n' }, function onAi() { this.on('ai.attribute_id', 'a.id').andOn('ai.locale', db.raw('?', [loc])); })
    .join({ avi: 'attribute_value_i18n' }, function onAvi() { this.on('avi.attribute_value_id', 'av.id').andOn('avi.locale', db.raw('?', [loc])); })
    .where('a.is_filterable', true)
    .groupBy('a.code', 'a.sort_order', 'ai.name', 'av.slug', 'av.sort_order', 'avi.value')
    .select('a.code', 'ai.name', 'av.slug', 'avi.value', db.raw('count(DISTINCT p.id)::int AS count'))
    .orderBy([{ column: 'a.sort_order' }, { column: 'av.sort_order' }, { column: 'avi.value' }]);
  const sizeRows = await scope()
    .join({ v: 'product_variants' }, 'v.product_id', 'p.id')
    .whereNotNull('v.size')
    .whereRaw('(v.stock_qty IS NULL OR v.stock_qty > 0)')
    .distinct('v.size')
    .orderBy('v.size');
  // products' own categories (one row per product in scope): «Категорія» options of collection-backed pages
  const categoryRows = await scope()
    .groupBy('c.id', 'c.code', 'c.sort_order')
    .select('c.code', db.raw('count(*)::int AS count'))
    .orderBy([{ column: 'c.sort_order' }, { column: 'c.id' }]);

  const attributes = [];
  for (const r of attributeRows) {
    let a = attributes.find((x) => x.code === r.code);
    if (!a) attributes.push((a = { code: r.code, name: r.name, values: [] }));
    a.values.push({ slug: r.slug, value: r.value, count: r.count });
  }
  return {
    price: { min: price?.min == null ? null : Number(price.min), max: price?.max == null ? null : Number(price.max) },
    attributes,
    sizes: sizeRows.map((r) => Number(r.size)),
    categories: categoryRows.map((r) => ({ key: toCategoryKey(r.code), count: r.count })),
  };
}

/**
 * Published categories with their uk and ru texts (uk fallback), in display order.
 * Drafts are left out, so every storefront lookup treats them as missing (404).
 * @returns {Promise<object[]>} see mapper.mapCategory
 */
export async function listCategories(db) {
  const rows = await db({ c: 'categories' })
    .join({ ci: 'category_i18n' }, 'ci.category_id', 'c.id')
    .where('c.status', 'published')
    .whereIn('ci.locale', LOCALES)
    .orderBy([{ column: 'c.sort_order' }, { column: 'c.id' }])
    .select('c.id', 'c.code', 'c.parent_id', 'c.sort_order', 'c.image_r2_key', 'c.show_in_navigation',
      'c.show_on_homepage', 'c.collection_id', 'c.updated_at', 'ci.locale', 'ci.name', 'ci.h1', 'ci.slug', 'ci.url_prefix',
      'ci.description', 'ci.seo_bottom_text', 'ci.seo_title', 'ci.seo_description', 'ci.is_fallback',
      // products its page lists (same rules as baseQuery + applyFilters): an empty category's page is 404,
      // so it is not linked
      db.raw(`(SELECT count(*) FROM products p
                 JOIN categories pc ON pc.id = p.category_id AND pc.status = 'published'
                WHERE p.status = 'active' AND p.price IS NOT NULL
                  AND CASE WHEN c.collection_id IS NULL THEN p.category_id = c.id
                      ELSE EXISTS (SELECT 1 FROM collection_products cp
                                     JOIN collections co ON co.id = cp.collection_id AND co.is_active
                                    WHERE cp.collection_id = c.collection_id AND cp.product_id = p.id) END
              )::int AS product_count`));
  const byId = new Map();
  for (const row of rows) byId.set(row.id, [...(byId.get(row.id) || []), row]);
  return [...byId.values()].map(mapCategory);
}

/**
 * Server-side cart total (UAH): effective price (sale price when discounted) of each visible
 * product × quantity, summed in kopecks. null when an item is unknown/hidden or has a bad quantity.
 * @param {{ code: string|number, quantity: number }[]} items
 */
export async function quoteCart(db, items = []) {
  const codes = [...new Set(items.map((i) => String(i?.code ?? '').trim()))];
  if (!codes.length || codes.some((c) => !c)) return null;
  const rows = await baseQuery(db, DEFAULT_LOCALE).whereIn('p.legacy_code', codes)
    .select('p.legacy_code', db.raw(`${EFFECTIVE_PRICE} AS price`));
  const kopecks = new Map(rows.map((r) => [String(r.legacy_code), Math.round(Number(r.price) * 100)]));
  let total = 0;
  for (const item of items) {
    const price = kopecks.get(String(item.code).trim());
    const quantity = Number(item.quantity);
    if (price == null || !Number.isInteger(quantity) || quantity < 1) return null;
    total += price * quantity;
  }
  return total / 100;
}

/**
 * Codes of cart items that need a size (their product offers sizes, as on the
 * product page) but carry none of them. Empty array = every item is fine.
 */
export async function findItemsMissingSize(db, items = []) {
  const missing = [];
  for (const item of items) {
    const code = String(item?.code ?? '').trim();
    const row = await db({ p: 'products' })
      .join({ c: 'categories' }, 'c.id', 'p.category_id')
      .where('p.legacy_code', code)
      .first('p.article', 'c.code as category_code');
    if (!row) continue; // unknown products are rejected by quoteCart
    const sizes = await getSizesByArticle(db, { article: row.article, category: toCategoryKey(row.category_code) });
    if (sizes.length && !sizes.includes(Number(item.size))) missing.push(code);
  }
  return missing;
}

/** Lightweight refs for sitemap / generateStaticParams. */
export async function listProductRefs(db, { category } = {}) {
  // product_i18n has a row per locale for every product; the ru row tells whether a
  // real Russian translation exists (is_fallback = only the Ukrainian text).
  const rows = await applyFilters(db, baseQuery(db, 'ru'), { ownCategory: category })
    .select('p.legacy_code', 'c.code as category_code', 'p.updated_at', 'i.is_fallback')
    .orderByRaw(`${CODE_ORDER} ASC NULLS LAST, p.id`);
  return rows.map((r) => ({
    code: String(r.legacy_code),
    category: mapProduct({ category_code: r.category_code }).category,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at,
    hasRu: !r.is_fallback,
  }));
}
