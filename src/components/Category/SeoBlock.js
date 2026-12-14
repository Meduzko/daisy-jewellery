import { getCategoryCopy } from './copy';
import styles from './CategoryPage.module.css';

/**
 * SEO copy at the end of the page. lead / more are sanitized HTML from splitSeoText; the rest sits in
 * a native <details>, so it is in the HTML and toggles without client JS.
 */
export default function SeoBlock({ lang, title, lead, more }) {
  const copy = getCategoryCopy(lang);

  return (
    <section className={styles.seo} aria-labelledby="seo-title">
      <h2 id="seo-title" className={styles.seoTitle}>{title}</h2>
      <div className={styles.seoText}>
        <div dangerouslySetInnerHTML={{ __html: lead }} />
        {more ? (
          <details className={styles.seoMore}>
            <summary className={styles.textButton}>
              <span className={styles.seoOpen}>{copy.readMore}</span>
              <span className={styles.seoClose}>{copy.readLess}</span>
            </summary>
            <div dangerouslySetInnerHTML={{ __html: more }} />
          </details>
        ) : null}
      </div>
    </section>
  );
}
