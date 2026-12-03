import Link from 'next/link';
import ProductCard from '../Category/ProductCard';
import ArticleBody from './ArticleBody';
import BlogImage from './BlogImage';
import PostCard from './PostCard';
import { formatBlogDate, getBlogCopy } from './copy';
import styles from './Blog.module.css';

/**
 * /{lang}/blog/{slug} — Journal article: breadcrumbs, H1, byline, cover, article blocks with
 * products, «Більше в каталозі», «Прикраси зі статті», «Читайте також».
 * @param {{ post: object, blocks: object[], products: object[], related: object[], category?: {label,href}, lang, preview?: boolean }} props
 */
export default function ArticleView({ post, blocks, products, related, category, lang, preview = false }) {
  const copy = getBlogCopy(lang);
  const modified = post.dateModified?.slice(0, 10);
  const showUpdated = post.source === 'cms' && modified && post.datePublished && modified > post.datePublished;

  return (
    <article className={styles.page}>
      {preview ? (
        <div className={styles.previewBar} role="status">
          <span>{copy.preview}</span>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a route handler, needs a full request */}
          <a href="/api/blog/preview?exit=1">{copy.previewExit}</a>
        </div>
      ) : null}

      <header className={styles.articleHead}>
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <ol>
            <li><Link href={`/${lang}`}>{copy.home}</Link></li>
            <li><Link href={`/${lang}/blog`}>{copy.blog}</Link></li>
            <li><span aria-current="page">{post.title}</span></li>
          </ol>
        </nav>
        {post.topic ? (
          <p className={styles.meta}><span>{copy.topics[post.topic]}</span></p>
        ) : null}
        <h1 className={styles.articleTitle}>{post.title}</h1>
        <p className={styles.byline}>
          {copy.by} · <time dateTime={post.datePublished}>{formatBlogDate(post.datePublished, lang)}</time>
          {' · '}{copy.minutes(post.readingMinutes)}
          {showUpdated ? <> · {copy.updated} <time dateTime={post.dateModified}>{formatBlogDate(modified, lang)}</time></> : null}
        </p>
      </header>

      {post.cover ? (
        <figure className={styles.hero}>
          <BlogImage image={post.cover} fill priority className={styles.cover} sizes="(min-width: 1856px) 1792px, 100vw" />
        </figure>
      ) : null}

      <ArticleBody blocks={blocks} toc={post.toc} lang={lang} />

      {category ? (
        <div className={styles.categoryCta}>
          <Link href={category.href} className={styles.btn}>{copy.shopCategory(category.label)}</Link>
        </div>
      ) : null}

      {products.length ? (
        <section className={styles.edit} aria-labelledby="shop-story">
          <div className={styles.editHead}>
            <p className={styles.eyebrow}>Shop the story</p>
            <h2 id="shop-story" className={styles.h2}>{copy.shopStory}</h2>
            <p className={styles.editLead}>{copy.shopStoryLead}</p>
          </div>
          <div className={styles.editGrid} data-count={Math.min(products.length, 8)} style={{ '--count': Math.min(products.length, 8) }}>
            {products.slice(0, 8).map((card) => (
              <ProductCard key={card.code} card={card} lang={lang} showSizes={card.category === 'ring'} nameTag="h3" />
            ))}
          </div>
        </section>
      ) : null}

      {related.length ? (
        <section className={styles.section} aria-labelledby="related">
          <div className={styles.sectionHead}>
            <h2 id="related" className={styles.h2}>{copy.related}</h2>
            <Link href={`/${lang}/blog`} className={styles.ulink}>{copy.allArticles}</Link>
          </div>
          <ul className={styles.grid}>
            {related.map((p) => <PostCard key={p.slug} post={p} lang={lang} headingTag="h3" showExcerpt={false} />)}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
