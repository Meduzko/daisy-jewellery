# Blog — Journal design + Directus

`/uk/blog`, `/ru/blog` and `/{lang}/blog/{slug}`: the «Journal» design (concept A), articles edited in
Directus, products in articles read live from the catalog.

```
db/migrations/20261203000001_blog_blocks.js  blog_blocks, blog_slug_redirects, topic / category / cover alt
db/directus/setup-db.sql                       grants, image triggers (R2 key + size of covers and photos)
db/directus/configure.mjs                      «Блог» form, block editor, Live Preview, Flow
src/lib/blog.js                                posts from PostgreSQL + legacy files, cache tag `blog`
src/lib/blogPost.js                            pure helpers: HTML cleanup, TOC, blocks, legacy parser, related
src/lib/blogProducts.js                        live product cards for blocks (catalog cache)
src/components/Blog/*                          listing + article UI (Blog.module.css)
src/app/[lang]/blog/…                          pages, metadata, JSON-LD
src/app/api/blog/preview/route.js              Directus Live Preview (draft mode)
scripts/import-blog-to-directus.mjs            moves src/content/*.html into Directus (same URLs)
```

## For editors (Directus → «Блог»)

**Create** — «+». Fill in:

| Field | What it does |
|---|---|
| Статус | «Чернетка» — only you see it (preview). «Опубліковано» — on the site within seconds. |
| Дата публікації | Set automatically on first publish; change it to back-date. |
| Рубрика | Topic chips on `/blog` and «Читайте також». |
| Категорія каталогу | «Більше в каталозі: …» button under the article; related articles. |
| Обкладинка | Horizontal photo ≥ 1600 px. Shown on the card, at the top of the article and when the link is shared. |
| Тексти (uk / ru) | One tab per language. Ukrainian is required; Russian is optional (without it there is no /ru page). |

Per language:

- **Заголовок (H1)** — the article title (the only H1 on the page).
- **Slug** — the URL: `/uk/blog/<slug>`. Latin, hyphens. After publishing avoid changing it; if you do,
  the old URL keeps working (permanent redirect).
- **Анонс** — 1–2 sentences for the article card.
- **Вміст статті** — the article, as blocks. «Створити нову» → choose the type:
  - **Текст** — paragraphs, **H2** (a section; appears in «Зміст»), **H3**, lists, quotes, links.
    Don't put H1 in the text — it becomes H2.
    **A link on its own line** (a paragraph that is only the link) becomes a **card with a photo**:
    a product page → product card with price and «Купити»; a category (`/uk/kabluchki`) → category photo
    and name; another article (`/uk/blog/…`) → its cover, title and анонс. A link inside a sentence stays
    a text link. If the page doesn't exist or isn't published, the link stays text.
  - **Фото** — upload a photo, write **Alt-текст** (what is in the photo — required), optional caption;
    *Широке* goes beyond the text column. *Товар на фото* (optional) adds the product card under it.
  - **Товар з каталогу** — pick a product (only active ones are listed). Name, photo, price and link come
    from the catalog, always current. One product = a card in the text; **several product blocks in a row
    = a grid**.
  Drag ☰ to reorder. The first paragraph becomes the larger lead with a drop cap.
- **Alt обкладинки**, **SEO title** (≈60 characters; empty = title), **SEO description** (140–160; empty = анонс).

**Preview** — 👁 in the top bar shows the article as the site will (drafts too), refreshed on save.

**Publish** — Статус «Опубліковано» → Зберегти. **Unpublish** — «Чернетка» (or the archive button).
**Delete** — 🗑; the URL returns 404.

Under the article the site adds by itself: «Прикраси зі статті» (all products of the article, with
«Купити»), «Читайте також» (same topic / category / products first), category links.

## SEO built in

- One H1; H2 sections with anchors (`#…`) and a table of contents; H3 below; product names are not headings.
- `<title>`/description from the SEO fields, canonical, hreflang uk/ru/x-default (only when both languages
  exist), Open Graph `article` (cover with size and alt, published / modified time, section), Twitter card.
- JSON-LD: `BlogPosting` (headline, description, image, datePublished, dateModified, articleSection,
  `mentions` = products of the article, author / publisher = the shop) and `BreadcrumbList`;
  the listing has `Blog` + its posts.
- Sitemap: every published post with its hreflang pair and real `lastModified`; purged on publish.
- Drafts are never in the listing / sitemap; the preview is `noindex`.
- Old URLs: legacy articles keep their URLs (the import uses the same slugs); a changed slug in Directus
  redirects (308, permanent — treated like 301); `/ru/blog/<uk slug>` → the Russian URL.
- Images: next/image (AVIF/WebP, srcset, lazy below the fold, cover `priority`), explicit sizes from the
  file (no layout shift). Photos uploaded to Directus are stored in R2 and served from `images.<domain>`.
- Internal links: products in the text and in «Прикраси зі статті», category button, related articles,
  breadcrumbs, catalog links on the listing.
- Pages are static (ISR) and revalidated on demand: the Flow «Оновити кеш сайту» calls
  `/api/catalog/revalidate` after any edit of a post, block or product.

## Deploy (production)

Order matters; the site keeps working at every step.

1. Backup: `pg_dump -Fc … > before-blog-$(date +%F).dump`.
2. `git pull && npm ci`
3. `NODE_ENV=production npm run db:migrate` (adds `blog_blocks`, `blog_slug_redirects`, new columns).
4. Re-run `db/directus/setup-db.sql` (grants + image triggers), as in `db/directus/production.md`.
5. `.env.local` on the server:
   ```
   BLOG_PREVIEW_SECRET=<random, e.g. openssl rand -hex 24>
   DIRECTUS_SITE_URL=https://daisy-jewellery.com.ua
   ```
   `compose.cms.yaml` now also sets `DB_EXCLUDE_TABLES` (+ `blog_slug_redirects`) and
   `CONTENT_SECURITY_POLICY_DIRECTIVES__FRAME_SRC` (preview pane) — recreate the container:
   `docker compose -f compose.cms.yaml -f compose.cms.prod.yaml --env-file .env.local up -d --wait directus`
6. `npm run cms:configure` (form, block editor, preview URL, Flow collections).
7. `npm run build && pm2 restart <app>`
8. `npm run blog:import -- --dry-run`, then `npm run blog:import` — the 5 legacy articles become Directus
   posts with the same URLs, covers and product blocks. Check them in Directus and on the site.
9. After the import is checked on production: delete `src/content/{uk,ru}/*.html` and `public/blog/`
   (the legacy articles and their photos — the imported posts use copies uploaded to Directus).
   Keep the blog pairs in `LOCALIZED_SEGMENTS` (src/helpers/seo.js): they still 301 `/ru/blog/<uk slug>`
   at the edge.

Directus Core limits: the blog uses the 24th of 25 collections — see «Licence» in `db/directus/README.md`.

## Notes

- `blog_blocks` is one typed table (not Directus M2A with a table per block type) because of the
  25-collection limit. Fields shown in the block form depend on «Тип блоку».
- Text HTML is sanitized on render (scripts, handlers, iframes removed) and normalised (h1 → h2,
  styles/classes dropped, site links relative, external links `noopener`).
- Product blocks of a product that is archived or deleted disappear from the article; the rest of the
  article is unaffected.
- Local development: Directus runs on localhost, so next/image is allowed to fetch private addresses
  only when `NODE_ENV !== 'production'` (`next.config.mjs`).
