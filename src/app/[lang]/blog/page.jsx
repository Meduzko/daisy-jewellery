import BlogListing from '../../../components/Blog/BlogListing';
import { getBlogCopy } from '../../../components/Blog/copy';
import { listPosts } from '../../../lib/blog';
import { attachProducts, getProductCards, resolveCard } from '../../../lib/blogProducts';
import { getCachedCategories } from '../../../lib/dataCache';
import { navigationItems } from '../../../lib/catalog/categories';
import { getDefaultMetaData } from '../../../helpers';
import { absoluteUrl, SITE_NAME } from '../../../helpers/seo';
import { getBreadcrumbJsonLd, getLogoJsonLd, toJsonLdGraph } from '../../../helpers/getJsonLd';

// Blog listing (Journal design). Posts: Directus + legacy files (src/lib/blog.js), cached under the
// `blog` tag and purged by /api/catalog/revalidate after every CMS edit.
export const revalidate = 900;

export async function generateMetadata(props) {
  const params = await props.params;
  const lang = params?.lang === 'ru' ? 'ru' : 'uk';
  const copy = getBlogCopy(lang);
  return getDefaultMetaData({ pagePath: 'blog', title: `${copy.metaTitle} | ${SITE_NAME}`, description: copy.metaDescription, lang });
}

/** Products of the newest articles, in order of appearance (the «З журналу» band). */
async function editProducts(posts, lang) {
  const recent = posts.slice(0, 4);
  const refs = { ids: recent.flatMap((p) => p.productRefs.ids), codes: recent.flatMap((p) => [...p.productRefs.codes, ...(p.shopCodes || [])]) };
  const cards = await getProductCards(refs, lang);
  const seen = new Map();
  for (const post of recent) {
    for (const id of post.productRefs.ids) { const c = resolveCard({ id }, cards); if (c && !seen.has(c.code)) seen.set(c.code, c); }
    for (const code of [...post.productRefs.codes, ...(post.shopCodes || [])]) { const c = resolveCard({ code }, cards); if (c && !seen.has(c.code)) seen.set(c.code, c); }
  }
  return [...seen.values()];
}

export default async function BlogPage(props) {
  const params = await props.params;
  const lang = params?.lang === 'ru' ? 'ru' : 'uk';
  const copy = getBlogCopy(lang);
  const posts = await listPosts(lang);
  const [featuredProducts, edit, categories] = await Promise.all([
    posts[0] ? attachProducts(posts[0], lang).then((r) => r.products) : [],
    editProducts(posts, lang),
    getCachedCategories().catch(() => []),
  ]);

  const jsonLd = toJsonLdGraph([
    getLogoJsonLd(),
    {
      '@type': 'Blog',
      '@id': `${absoluteUrl(`${lang}/blog`)}#blog`,
      name: copy.h1,
      description: copy.metaDescription,
      url: absoluteUrl(`${lang}/blog`),
      inLanguage: lang === 'ru' ? 'ru-UA' : 'uk-UA',
      blogPost: posts.map((p) => ({
        '@type': 'BlogPosting',
        headline: p.title,
        url: absoluteUrl(p.paths[lang] || p.paths.uk),
        datePublished: p.datePublished,
        ...(p.cover ? { image: /^https?:/.test(p.cover.src) ? p.cover.src : absoluteUrl(p.cover.src) } : {}),
      })),
    },
    getBreadcrumbJsonLd([{ name: copy.home, path: lang }, { name: copy.blog, path: `${lang}/blog` }]),
  ]);

  return (
    <>
      <BlogListing
        posts={posts}
        featuredProducts={featuredProducts}
        editProducts={edit}
        categories={navigationItems(categories, lang).map((c) => ({ label: c.title, href: c.link }))}
        lang={lang}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
    </>
  );
}
