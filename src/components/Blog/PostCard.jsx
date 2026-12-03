import Link from 'next/link';
import BlogImage from './BlogImage';
import { formatBlogDate, getBlogCopy } from './copy';
import styles from './Blog.module.css';

/** Article card of the listing / «Читайте також». `headingTag`: h2 on the listing, h3 under an h2. */
export default function PostCard({ post, lang, headingTag: Heading = 'h2', showExcerpt = true, className = '' }) {
  const copy = getBlogCopy(lang);
  const href = `/${post.paths[lang] || post.paths.uk}`;
  return (
    <li className={`${styles.card} ${className}`} data-topic={post.topic || 'none'}>
      <Link href={href} className={styles.cardMedia} tabIndex={-1} aria-hidden="true">
        {post.cover ? (
          <BlogImage image={post.cover} fill alt="" className={styles.cover} sizes="(min-width: 1024px) 30vw, (min-width: 600px) 46vw, 100vw" />
        ) : <span className={styles.placeholder}>D</span>}
      </Link>
      <p className={styles.meta}>
        {post.topic ? <span>{copy.topics[post.topic]}</span> : null}
        <span>{copy.minutes(post.readingMinutes)}</span>
      </p>
      <Heading className={styles.cardTitle}>
        <Link href={href}>{post.title}</Link>
      </Heading>
      {showExcerpt && post.excerpt ? <p className={styles.cardExcerpt}>{post.excerpt}</p> : null}
      <time className={styles.metaQuiet} dateTime={post.datePublished}>{formatBlogDate(post.datePublished, lang)}</time>
    </li>
  );
}
