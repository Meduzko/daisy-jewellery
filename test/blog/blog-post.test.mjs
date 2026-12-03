import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBlocks, kyivDate, parseStaticArticle, pickRelated, prepareArticleHtml, sanitizeHtml, slugifyHeading, splitLead,
} from '../../src/lib/blogPost.js';

test('sanitizeHtml keeps article markup and strips script vectors', () => {
  const html = sanitizeHtml(
    '<h2>Розмір</h2><p onclick="x()">Текст <a href="JavaScript:alert(1)">a</a> <a href="/uk/kabluchki">ok</a></p>'
    + '<script>alert(1)</script><img src="https://cms.example/assets/1" onerror="x()"><iframe src="//evil"></iframe>'
  );
  assert.equal(html, '<h2>Розмір</h2><p>Текст <a>a</a> <a href="/uk/kabluchki">ok</a></p><img src="https://cms.example/assets/1">');
});

test('kyivDate converts an instant to the Kyiv calendar day', () => {
  assert.deepEqual(kyivDate('2026-11-12T23:30:00Z'), { iso: '2026-11-13', dmy: '13.11.2026' });
});

test('slugifyHeading transliterates Ukrainian and Russian headings', () => {
  assert.equal(slugifyHeading('Як визначити розмір каблучки?'), 'iak-vyznachyty-rozmir-kabluchky');
  assert.equal(slugifyHeading('Щоб подарунок — їй'), 'shchob-podarunok-ii');
  assert.equal(slugifyHeading('Как узнать размер'), 'kak-uznat-razmer');
});

test('prepareArticleHtml: one H1 per page, anchors, clean links, no empty paragraphs', () => {
  const used = new Set(['rozmir']);
  const { html, headings, words } = prepareArticleHtml(
    '<h1 style="color:red">Розмір</h1><p class="x">&nbsp;</p><p>Див. <a href="https://daisy-jewellery.com.ua/uk/kabluchki" target="_blank">каблучки</a>'
    + ' і <a href="https://example.com">довідник</a></p><h2>Розмір</h2><h4>Деталі</h4>',
    { siteUrl: 'https://daisy-jewellery.com.ua', usedIds: used }
  );
  assert.deepEqual(headings, [{ id: 'rozmir-2', text: 'Розмір' }, { id: 'rozmir-3', text: 'Розмір' }]);
  assert.match(html, /^<h2 id="rozmir-2">Розмір<\/h2><p>Див\. <a href="\/uk\/kabluchki">каблучки<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.com" target="_blank" rel="noopener noreferrer">довідник<\/a>/);
  assert.match(html, /<h3>Деталі<\/h3>$/);
  assert.equal(words, 7);
});

test('buildBlocks merges consecutive products, keeps image + product, collects ids and toc', () => {
  const { blocks, toc, productRefs } = buildBlocks([
    { type: 'text', body: '<p>Вступ</p><h2>Каблучки</h2><p>Текст</p>' },
    { type: 'product', product_id: 7 },
    { type: 'product', product_id: 9 },
    { type: 'image', image: 'f1', image_r2_key: 'cms/f1.jpg', image_width: 1600, image_height: 1067, alt: '', caption: 'Фото', size: 'column', product_id: 7 },
    { type: 'image', image: null, alt: 'no file' },
    { type: 'product', product_id: null },
    { type: 'product', product_id: 3 },
  ], { imageSrc: (r) => (r.image_r2_key ? `https://img/${r.image_r2_key}` : null), fallbackAlt: 'Заголовок' });

  assert.deepEqual(blocks.map((b) => b.type), ['lead', 'html', 'products', 'image', 'products']);
  assert.equal(blocks[0].html, '<p>Вступ</p>');
  assert.deepEqual(blocks[2].items, [{ id: 7 }, { id: 9 }]);
  assert.deepEqual(blocks[3].image, { src: 'https://img/cms/f1.jpg', width: 1600, height: 1067, alt: 'Заголовок' });
  assert.equal(blocks[3].size, 'column');
  assert.deepEqual(blocks[3].product, { id: 7 });
  assert.deepEqual(toc, [{ id: 'kabluchky', text: 'Каблучки' }]);
  assert.deepEqual(productRefs.ids.sort(), [3, 7, 9]);
});

test('splitLead takes only the first opening paragraph', () => {
  assert.deepEqual(splitLead([{ type: 'html', html: '<p>A</p><p>B</p><h2>C</h2>' }]), [
    { type: 'lead', html: '<p>A</p>' }, { type: 'html', html: '<p>B</p><h2>C</h2>' },
  ]);
  const startsWithHeading = [{ type: 'html', html: '<h2>C</h2><p>A</p>' }];
  assert.deepEqual(splitLead(startsWithHeading), startsWithHeading);
});

test('parseStaticArticle reads a legacy file: meta, photos with products, packshots, promo cards', () => {
  const parsed = parseStaticArticle(`
    <span id="title">SEO title</span><span id="description">Опис</span><span id="date">19.01.2025</span>
    <main class="blog-container"><h1 class="blog-h1">Подарунок</h1>
      <section><p class="blog-content-p">Вступ</p></section>
      <section><h2>Каблучки</h2><p>Текст</p>
        <a href="/uk/kabluchki/kupyty-sribnu-kabluchku/4950"><img src="/blog/a.png" alt="Каблучка" class="blog-image-inside"></a>
        <a href="https://daisy-jewellery.com.ua/uk/kolye/kupyty-sribne-kolye/4830"><img src="https://cdn.dntrade.com.ua/x.jpg"></a>
      </section>
      <section class="blog-promo-section"><a href="/uk/braslety/kupyty-sribnyy-braslet/8211"><h2>Браслет</h2></a></section>
    </main>`, { imageSize: (src) => (src === '/blog/a.png' ? { width: 800, height: 1200 } : null) });

  assert.deepEqual(parsed.meta, { title: 'Подарунок', seoTitle: 'SEO title', description: 'Опис', date: '19.01.2025' });
  assert.deepEqual(parsed.blocks.map((b) => b.type), ['lead', 'html', 'image', 'products']);
  assert.deepEqual(parsed.blocks[2].image, { src: '/blog/a.png', width: 800, height: 1200, alt: 'Каблучка' });
  assert.deepEqual(parsed.blocks[2].product, { code: '4950' });
  assert.deepEqual(parsed.blocks[3].items, [{ code: '4830' }]);
  assert.deepEqual(parsed.shopCodes, ['8211']);
  assert.deepEqual(parsed.productRefs.codes.sort(), ['4830', '4950', '8211']);
});

test('pickRelated prefers same topic, category and shared products, then the newest', () => {
  const post = { slug: 'a', topic: 'gifts', categoryId: 1, productRefs: { ids: [5], codes: [] } };
  const posts = [
    post,
    { slug: 'new-other', topic: 'care', datePublished: '2026-12-01', productRefs: { ids: [], codes: [] } },
    { slug: 'gift', topic: 'gifts', datePublished: '2025-01-01', productRefs: { ids: [], codes: [] } },
    { slug: 'gift-ring-product', topic: 'gifts', categoryId: 1, datePublished: '2024-01-01', productRefs: { ids: [5], codes: [] } },
  ];
  assert.deepEqual(pickRelated(post, posts, 3).map((p) => p.slug), ['gift-ring-product', 'gift', 'new-other']);
});

test('standalone site links become link blocks; links inside sentences stay text', async () => {
  const { splitStandaloneLinks, classifyHref } = await import('../../src/lib/blogPost.js');
  assert.deepEqual(classifyHref('/uk/kabluchki/kupyty-sribnu-kabluchku/828'), { kind: 'product', lang: 'uk', code: '828' });
  assert.deepEqual(classifyHref('/ru/blog/kak-uznat-razmer-kolca/'), { kind: 'post', lang: 'ru', slug: 'kak-uznat-razmer-kolca' });
  assert.deepEqual(classifyHref('/uk/kabluchki?sort=new'), { kind: 'category', lang: 'uk', slug: 'kabluchki' });
  assert.equal(classifyHref('https://example.com/uk/x'), null);
  assert.equal(classifyHref('/uk/blog'), null);

  const blocks = splitStandaloneLinks(
    '<p>Текст з <a href="/uk/kabluchki">каблучками</a>.</p>'
    + '<p><a href="/uk/kabluchki/kupyty-sribnu-kabluchku/828">Каблучка Клевер</a></p>'
    + '<p> <strong><a href="/uk/blog/yak-vybraty">Як вибрати</a></strong> </p><h2 id="x">X</h2>'
  );
  assert.deepEqual(blocks.map((b) => b.type), ['html', 'link', 'link', 'html']);
  assert.equal(blocks[0].html, '<p>Текст з <a href="/uk/kabluchki">каблучками</a>.</p>');
  assert.deepEqual(blocks[1].target, { kind: 'product', lang: 'uk', code: '828' });
  assert.equal(blocks[2].target.kind, 'post');
  assert.equal(blocks[3].html, '<h2 id="x">X</h2>');
});

test('buildBlocks collects product codes of standalone product links', () => {
  const { blocks, productRefs } = buildBlocks([
    { type: 'text', body: '<p>Вступ</p><p><a href="https://daisy-jewellery.com.ua/uk/kabluchki/kupyty-sribnu-kabluchku/828">Каблучка</a></p>' },
  ], { imageSrc: () => null, siteUrl: 'https://daisy-jewellery.com.ua' });
  assert.deepEqual(blocks.map((b) => b.type), ['lead', 'link']);
  assert.deepEqual(productRefs.codes, ['828']);
});

test('a link on its own line after <br> (Shift+Enter) is standalone too', async () => {
  const { splitStandaloneLinks } = await import('../../src/lib/blogPost.js');
  const link = '<a href="/uk/serezhky/kupyty-serezhky-sribni/2464">Сережки</a>';
  const blocks = splitStandaloneLinks(`<p>Опис<br>ще рядок<br><br>${link}<br>Після</p><div>${link}</div>`);
  assert.deepEqual(blocks.map((b) => b.type), ['html', 'link', 'html', 'link']);
  assert.equal(blocks[0].html, '<p>Опис<br>ще рядок</p>');
  assert.equal(blocks[2].html, '<p>Після</p>');
  assert.equal(blocks[1].fallbackHtml, `<p>${link}</p>`);
});
