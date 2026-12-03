import Image from 'next/image';
import Link from 'next/link';
import BuyButton from '../Gallery/BuyButton';
import { formatPrice, getCategoryCopy } from '../Category/copy';
import { getBlogCopy } from './copy';
import styles from './Blog.module.css';

/**
 * One product inside an article: photo, name, materials, live price, «Купити» (adds to the cart; rings
 * open the size picker first) and a link to the product page. `card` is a Category/cardModel card.
 */
export default function InlineProduct({ card, lang, boxed = false, eyebrow }) {
  const copy = getBlogCopy(lang);
  const currency = getCategoryCopy(lang).currency;
  return (
    <aside className={`${styles.inline} ${boxed ? styles.inlineBoxed : ''}`} aria-label={card.name}>
      <Link href={card.href} className={styles.inlineMedia} tabIndex={-1} aria-hidden="true">
        {card.image ? <Image src={card.image} alt="" fill sizes="140px" /> : null}
      </Link>
      <div className={styles.inlineBody}>
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <p className={styles.inlineTitle}><Link href={card.href}>{card.name}</Link></p>
        <p className={styles.inlineDescriptor}>{card.descriptor}</p>
        <p className={styles.inlinePrice}>
          {card.hasDiscount ? (
            <>
              <s>{`${formatPrice(card.originalPrice)} ${currency}`}</s>
              <span className={styles.inlineSale}>{`${formatPrice(card.price)} ${currency}`}</span>
            </>
          ) : `${formatPrice(card.price)} ${currency}`}
        </p>
        <div className={styles.inlineActions}>
          <BuyButton item={card.item} showSizes={card.category === 'ring'} lang={lang} variant="icon" className={styles.buy} ariaLabel={copy.addToBag(card.name)}>
            {copy.buy}
          </BuyButton>
          <Link href={card.href} className={styles.textLink}>{copy.view}</Link>
        </div>
      </div>
    </aside>
  );
}
