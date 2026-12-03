import Image from 'next/image';
import Link from 'next/link';
import ProductCard from '../Category/ProductCard';
import BlogImage from './BlogImage';
import PostCard from './PostCard';
import TopicFilter from './TopicFilter';
import { formatBlogDate, getBlogCopy } from './copy';
import styles from './Blog.module.css';

const TOPIC_ORDER = ['gifts', 'guides', 'care', 'trends'];

/**
 * /{lang}/blog — Journal listing: masthead (H1 + intro), topic filter, cover story, latest articles,
 * a band of products featured in the articles, older articles, catalog links.
 * @param {{ posts: object[], featuredProducts: object[], editProducts: object[], categories: {label,href}[], lang }} props
 */
export default function BlogListing({ posts, featuredProducts, editProducts, categories, lang }) {
  const copy = getBlogCopy(lang);
  const [featured, ...rest] = posts;
  const latest = rest.slice(0, 3);
  const older = rest.slice(3);
  const counts = posts.reduce((acc, p) => ({ ...acc, [p.topic]: (acc[p.topic] || 0) + 1 }), {});
  const topics = [
    { key: 'all', label: copy.topics.all, count: posts.length },
    ...TOPIC_ORDER.filter((t) => counts[t]).map((t) => ({ key: t, label: copy.topics[t], count: counts[t] })),
  ];
  const href = (post) => `/${post.paths[lang] || post.paths.uk}`;

  return (
    <div className={styles.page}>
      <header className={styles.masthead}>
        <nav aria-label="Breadcrumb" className={styles.crumbs}>
          <ol>
            <li><Link href={`/${lang}`}>{copy.home}</Link></li>
            <li><span aria-current="page">{copy.blog}</span></li>
          </ol>
        </nav>
        <p className={styles.eyebrow}>{copy.eyebrow}</p>
        <h1 className={styles.title}>
          {copy.h1}
          <span className={styles.titleAccent}>— {copy.h1Accent}</span>
        </h1>
        <p className={styles.intro}>{copy.intro}</p>
      </header>

      {!featured ? <p className={styles.empty}>{copy.empty}</p> : (
        <TopicFilter topics={topics.length > 2 ? topics : []} label={copy.filterLabel}>
          <section className={`${styles.featured} ${styles.hideWhenFiltered}`} aria-labelledby="featured-title">
            <Link href={href(featured)} className={styles.featuredMedia} tabIndex={-1} aria-hidden="true">
              {featured.cover ? (
                <BlogImage image={featured.cover} fill priority alt="" className={styles.cover} sizes="(min-width: 1024px) 58vw, 100vw" />
              ) : <span className={styles.placeholder}>D</span>}
            </Link>
            <div className={styles.featuredText}>
              <p className={styles.meta}>
                <span>{copy.featured}</span>
                {featured.topic ? <span>{copy.topics[featured.topic]}</span> : null}
              </p>
              <h2 id="featured-title" className={styles.featuredTitle}>
                <Link href={href(featured)}>{featured.title}</Link>
              </h2>
              {featured.excerpt ? <p className={styles.excerpt}>{featured.excerpt}</p> : null}
              <p className={styles.metaQuiet}>
                <time dateTime={featured.datePublished}>{formatBlogDate(featured.datePublished, lang)}</time> · {copy.minutes(featured.readingMinutes)}
              </p>
              <div className={styles.featuredFoot}>
                <Link href={href(featured)} className={styles.ulink}>{copy.read}</Link>
                {featuredProducts.length ? (
                  <span className={styles.thumbs}>
                    {featuredProducts.slice(0, 3).map((p) => (
                      <span key={p.code} className={styles.thumb}>{p.image ? <Image src={p.image} alt="" fill sizes="44px" /> : null}</span>
                    ))}
                    <span className={styles.thumbsLabel}>{copy.pieces(featuredProducts.length)}</span>
                  </span>
                ) : null}
              </div>
            </div>
          </section>

          {latest.length ? (
            <section className={styles.section} aria-labelledby="latest-title">
              <div className={styles.sectionHead}>
                <h2 id="latest-title" className={styles.h2}>{copy.latest}</h2>
              </div>
              <ul className={styles.grid}>
                {/* the featured post also appears here while a topic is selected */}
                <PostCard post={featured} lang={lang} headingTag="h3" className={styles.showWhenFiltered} />
                {latest.map((post) => <PostCard key={post.slug} post={post} lang={lang} headingTag="h3" />)}
              </ul>
            </section>
          ) : null}

          {editProducts.length >= 2 ? (
            <section className={`${styles.edit} ${styles.hideWhenFiltered}`} aria-labelledby="edit-title">
              <div className={styles.editHead}>
                <p className={styles.eyebrow}>{copy.editEyebrow}</p>
                <h2 id="edit-title" className={styles.h2}>{copy.editTitle}</h2>
                <p className={styles.editLead}>{copy.editLead}</p>
              </div>
              <div className={styles.editGrid} data-count={Math.min(editProducts.length, 4)} style={{ '--count': Math.min(editProducts.length, 4) }}>
                {editProducts.slice(0, 4).map((card) => (
                  <ProductCard key={card.code} card={card} lang={lang} showSizes={card.category === 'ring'} nameTag="h3" />
                ))}
              </div>
            </section>
          ) : null}

          {older.length ? (
            <section className={styles.section} aria-labelledby="more-title">
              <div className={styles.sectionHead}>
                <h2 id="more-title" className={styles.h2}>{copy.more}</h2>
              </div>
              <ul className={styles.rows}>
                {older.map((post) => <PostCard key={post.slug} post={post} lang={lang} headingTag="h3" />)}
              </ul>
            </section>
          ) : null}
        </TopicFilter>
      )}

      {categories.length ? (
        <nav className={styles.catalog} aria-label={copy.catalog}>
          <p className={styles.eyebrow}>{copy.catalog}</p>
          <ul>
            {categories.map((c) => <li key={c.href}><Link href={c.href}>{c.label}</Link></li>)}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
