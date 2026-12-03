import Image from 'next/image';
import Link from 'next/link';
import { getBlogCopy } from './copy';
import styles from './Blog.module.css';

/**
 * A category or another article linked on its own line in the text: photo + title + short text,
 * the whole card is the link. (Product links use InlineProduct.)
 * @param {{ card: { kind: 'category'|'post', href, title, text?, image?, minutes? }, lang }} props
 */
export default function LinkCard({ card, lang }) {
  const copy = getBlogCopy(lang);
  return (
    <Link href={card.href} className={styles.linkCard}>
      <span className={styles.linkCardMedia}>
        {card.image ? <Image src={card.image} alt="" fill sizes="(min-width: 600px) 200px, 112px" className={styles.cover} /> : null}
      </span>
      <span className={styles.linkCardBody}>
        <span className={styles.eyebrow}>
          {card.kind === 'post' ? `${copy.blog} · ${copy.minutes(card.minutes)}` : copy.catalog}
        </span>
        <span className={styles.linkCardTitle}>{card.title}</span>
        {card.text ? <span className={styles.linkCardText}>{card.text}</span> : null}
        <span className={styles.linkCardCta}>{card.kind === 'post' ? copy.read : copy.toCategory} <span aria-hidden="true">→</span></span>
      </span>
    </Link>
  );
}
