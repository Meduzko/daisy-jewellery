import { timingSafeEqual } from 'node:crypto';
import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import { getPreviewTarget } from '../../../../lib/blog';

// Directus «Live Preview» of a blog post (collection blog_posts → preview_url, db/directus/configure.mjs):
//   GET /api/blog/preview?id=<post id>&secret=<BLOG_PREVIEW_SECRET>[&lang=ru]
// turns on Next.js draft mode (cookie) and opens the post: drafts render uncached, noindex, with a
// «Попередній перегляд» bar. GET /api/blog/preview?exit=1 turns it off.
// Disabled (404) unless BLOG_PREVIEW_SECRET is set.

export const dynamic = 'force-dynamic';

function sameSecret(given, secret) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request) {
  const url = new URL(request.url);
  const draft = await draftMode();

  if (url.searchParams.has('exit')) {
    draft.disable();
    redirect('/uk/blog');
  }

  const secret = process.env.BLOG_PREVIEW_SECRET;
  if (!secret) return Response.json({ message: 'Not found' }, { status: 404 });
  if (!sameSecret(url.searchParams.get('secret'), secret)) return Response.json({ message: 'Unauthorized' }, { status: 401 });

  const lang = url.searchParams.get('lang') === 'ru' ? 'ru' : 'uk';
  const target = await getPreviewTarget(url.searchParams.get('id'), lang);
  if (!target) return Response.json({ message: 'Post not found (save it first)' }, { status: 404 });

  draft.enable();
  redirect(`/${target.lang}/blog/${target.slug}`);
}
