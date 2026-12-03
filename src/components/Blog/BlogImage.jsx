import Image from 'next/image';

/**
 * A blog photo (cover or article image). With known pixel size: intrinsic width/height, so the page
 * never shifts while it loads; otherwise it fills its (sized) parent. R2 and /public images go
 * through next/image (AVIF/WebP, srcset); Directus /assets images too (remotePatterns, next.config).
 */
export default function BlogImage({ image, sizes, priority = false, fill = false, className, alt }) {
  if (!image?.src) return null;
  const text = alt ?? image.alt ?? '';
  if (fill || !image.width || !image.height) {
    return <Image src={image.src} alt={text} fill sizes={sizes} priority={priority} className={className} />;
  }
  return (
    <Image src={image.src} alt={text} width={image.width} height={image.height} sizes={sizes} priority={priority} className={className} />
  );
}
