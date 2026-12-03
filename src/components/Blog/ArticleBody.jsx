import ProductCard from '../Category/ProductCard';
import BlogImage from './BlogImage';
import InlineProduct from './InlineProduct';
import LinkCard from './LinkCard';
import { getBlogCopy } from './copy';
import styles from './Blog.module.css';

/** Article blocks (src/lib/blogPost.js) with live product cards attached (src/lib/blogProducts.js). */
export default function ArticleBody({ blocks, toc, lang }) {
  const copy = getBlogCopy(lang);
  const items = [];
  blocks.forEach((block, index) => {
    items.push(<Block key={index} block={block} lang={lang} copy={copy} />);
    // table of contents right after the lead
    if (block.type === 'lead' && toc.length > 2) items.push(<Toc key="toc" toc={toc} copy={copy} />);
  });
  if (blocks[0]?.type !== 'lead' && toc.length > 2) items.unshift(<Toc key="toc" toc={toc} copy={copy} />);
  return <div className={styles.reading}>{items}</div>;
}

function Toc({ toc, copy }) {
  return (
    <details className={styles.toc}>
      <summary>{copy.toc} <span>{toc.length}</span></summary>
      <nav aria-label={copy.toc}>
        <ol>
          {toc.map((h) => <li key={h.id}><a href={`#${h.id}`}>{h.text}</a></li>)}
        </ol>
      </nav>
    </details>
  );
}

function Block({ block, lang, copy }) {
  switch (block.type) {
    case 'lead':
      return <div className={`${styles.prose} ${styles.lead}`} dangerouslySetInnerHTML={{ __html: block.html }} />;
    case 'html':
      return <div className={styles.prose} dangerouslySetInnerHTML={{ __html: block.html }} />;
    case 'image':
      return block.product ? (
        <figure className={styles.look}>
          <div className={styles.lookMedia}>
            <BlogImage image={block.image} fill className={styles.cover} sizes="(min-width: 1024px) 520px, 100vw" />
          </div>
          <figcaption className={styles.lookCaption}>
            {block.caption ? <span className={styles.figureCaption}>{block.caption}</span> : null}
            <InlineProduct card={block.product} lang={lang} eyebrow={copy.onPhoto} />
          </figcaption>
        </figure>
      ) : (
        <figure className={block.size === 'wide' ? styles.figureWide : styles.figure}>
          <BlogImage
            image={block.image}
            className={styles.figureImg}
            sizes={block.size === 'wide' ? '(min-width: 1024px) 960px, 100vw' : '(min-width: 760px) 680px, 100vw'}
          />
          {block.caption ? <figcaption className={styles.figureCaption}>{block.caption}</figcaption> : null}
        </figure>
      );
    case 'link':
      return block.card.kind === 'product'
        ? <InlineProduct card={block.card.product} lang={lang} boxed />
        : <LinkCard card={block.card} lang={lang} />;
    case 'products':
      return block.items.length === 1 ? (
        <InlineProduct card={block.items[0]} lang={lang} boxed />
      ) : (
        <div className={styles.articleGrid} data-count={block.items.length}>
          {block.items.map((card) => (
            <ProductCard key={card.code} card={card} lang={lang} showSizes={card.category === 'ring'} nameTag="p" />
          ))}
        </div>
      );
    default:
      return null;
  }
}
