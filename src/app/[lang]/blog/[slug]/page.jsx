import { draftMode } from 'next/headers';
import { notFound, permanentRedirect } from 'next/navigation';
import ArticleView from '../../../../components/Blog/ArticleView';
import { getBlogCopy } from '../../../../components/Blog/copy';
import { getPost, getPostRedirect, getRelatedPosts, listPosts } from '../../../../lib/blog';
import { attachProducts } from '../../../../lib/blogProducts';
import { getCachedCategories } from '../../../../lib/dataCache';
import { categoryHref } from '../../../../lib/catalog/categories';
import { buildAlternates, OG_LOCALE, SITE_NAME } from '../../../../helpers/seo';
import { getBlogPostingJsonLd, getLogoJsonLd, toJsonLdGraph } from '../../../../helpers/getJsonLd';

// Blog article (Journal design). Published posts are pre-rendered and revalidated through the `blog`
// cache tag (Directus Flow → /api/catalog/revalidate) or after 900 s; new slugs render on demand.
// Draft mode (Directus Live Preview, /api/blog/preview) renders drafts, uncached and noindex.
export const revalidate = 900;

export async function generateStaticParams() {
  const [uk, ru] = await Promise.all([listPosts('uk'), listPosts('ru')]);
  return [...uk, ...ru].map((p) => ({ lang: p.lang, slug: p.slug }));
}

async function load(params) {
  const lang = params?.lang === 'ru' ? 'ru' : 'uk';
  const { isEnabled: preview } = await draftMode();
  const post = params?.slug ? await getPost(params.slug, lang, { preview }) : null;
  return { lang, preview, post };
}

export async function generateMetadata(props) {
  const { lang, preview, post } = await load(await props.params);
  if (!post) return { title: `Blog | ${SITE_NAME}`, robots: { index: false, follow: true } };

  const alternates = buildAlternates(lang, { uk: post.paths.uk || post.paths.ru, ru: post.paths.ru });
  const title = `${post.seoTitle} | ${SITE_NAME}`;
  const image = post.cover
    ? [{ url: post.cover.src, ...(post.cover.width ? { width: post.cover.width, height: post.cover.height } : {}), alt: post.cover.alt }]
    : undefined;
  return {
    title,
    description: post.description,
    alternates,
    robots: preview || post.status !== 'published' ? { index: false, follow: false } : undefined,
    openGraph: {
      title,
      description: post.description,
      url: alternates.canonical,
      siteName: SITE_NAME,
      locale: OG_LOCALE[lang],
      alternateLocale: post.paths[lang === 'ru' ? 'uk' : 'ru'] ? [OG_LOCALE[lang === 'ru' ? 'uk' : 'ru']] : undefined,
      type: 'article',
      publishedTime: post.datePublished || undefined,
      modifiedTime: post.dateModified || undefined,
      section: post.topic ? getBlogCopy(lang).topics[post.topic] : undefined,
      ...(image ? { images: image } : {}),
    },
    twitter: { card: 'summary_large_image', title, description: post.description, ...(image ? { images: [image[0].url] } : {}) },
  };
}

export default async function BlogPostPage(props) {
  const params = await props.params;
  const { lang, preview, post } = await load(params);
  if (!post) {
    const target = await getPostRedirect(params.slug, lang);
    if (target) permanentRedirect(target);
    notFound();
  }

  const copy = getBlogCopy(lang);
  const [{ blocks, products }, related, categories] = await Promise.all([
    attachProducts(post, lang),
    getRelatedPosts(post),
    post.categoryId ? getCachedCategories().catch(() => []) : [],
  ]);
  const cat = categories.find((c) => c.id === post.categoryId && c.productCount > 0);
  const category = cat ? { label: cat[lang].name, href: categoryHref(cat, lang) } : null;

  const jsonLd = toJsonLdGraph([
    getLogoJsonLd(),
    ...getBlogPostingJsonLd({
      title: post.title,
      description: post.description,
      date: post.date,
      dateModified: post.source === 'cms' ? post.dateModified : undefined,
      image: post.cover?.src,
      path: post.paths[lang] || `${lang}/blog/${post.slug}`,
      lang,
      section: post.topic ? copy.topics[post.topic] : undefined,
      products: products.map((p) => ({ name: p.name, href: p.href })),
    }),
  ]);

  return (
    <>
      <ArticleView post={post} blocks={blocks} products={products} related={related} category={category} lang={lang} preview={preview} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
    </>
  );
}
