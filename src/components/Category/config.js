// Presentation extras of the category pages (approved design «Daisy Jewellery — Category Page
// Concept», 2026-11-10): service band, quick links, size guide, dictionary keys.
// Category data itself (names, slugs, H1, SEO, visibility, order) lives in PostgreSQL and is edited
// in Directus (src/lib/catalog/categories.js). Categories without an entry here get DEFAULT_EXTRAS.
//
// Quick links («Добірки») are curated title searches inside the category: their
// label and search stem (`q`) or insertion slug (`insertion`) live here, their image and visibility come from the
// catalog (first matching product, unless the link pins `image`; hidden when nothing matches).

const BLOG = {
  ringSize: { uk: 'yak-vyznachyty-rozmir-kabluchky', ru: 'kak-uznat-razmer-kolca' },
};

const blogHref = (post, lang) => `/${lang}/blog/${post[lang]}`;

export const QUICK = {
  clover: { q: 'клевер', uk: 'Клевер', ru: 'Клевер' },
  cz: { q: 'фіаніт', uk: 'З фіанітами', ru: 'С фианитами' },
  hearts: { q: 'серц', uk: 'Серця', ru: 'Сердца' },
  pearl: { q: 'перламутр', uk: 'Перламутр', ru: 'Перламутр' },
  gilded: { q: 'позолот', uk: 'Позолота', ru: 'Позолота' },
  minimal: { q: 'мінімаліст', uk: 'Мінімалізм', ru: 'Минимализм' },
  onyx: { q: 'онікс', uk: 'Онікс', ru: 'Оникс' },
  studs: { q: 'пусет', uk: 'Пусети', ru: 'Пусеты' },
  pendants: { q: 'підвіс', uk: 'Підвіски', ru: 'Подвески' },
  bismarck: { q: 'бісмарк', uk: 'Бісмарк', ru: 'Бисмарк' },
};

const giftService = {
  image: '/category/service-boxes.webp',
  imageAlt: {
    uk: 'Фірмові коробочки Daisy Jewellery зі срібними прикрасами',
    ru: 'Фирменные коробочки Daisy Jewellery с серебряными украшениями',
  },
  kicker: { uk: 'Сервіс Daisy', ru: 'Сервис Daisy' },
  title: { uk: 'Готовий варіант подарунку', ru: 'Готовый вариант подарка' },
  steps: {
    uk: [
      'Безкоштовне подарункове пакування до кожного замовлення',
      'Доставка Новою поштою та Укрпоштою по всій Україні',
      'Безкоштовна доставка при замовленні від 2 500 грн',
    ],
    ru: [
      'Бесплатная подарочная упаковка к каждому заказу',
      'Доставка Новой почтой и Укрпочтой по всей Украине',
      'Бесплатная доставка при заказе от 2 500 грн',
    ],
  },
  cta: { uk: 'Доставка та оплата', ru: 'Доставка и оплата' },
  href: (lang) => `/${lang}/delivery`,
};

const DEFAULT_EXTRAS = {
  // src/dictionaries/{lang}.json → products[key]: per-product text overrides (none for new categories)
  dictionaryKey: { uk: '', ru: '' },
  showSizes: 'auto',
  quickLinks: [],
  priceChip: null,
  service: giftService,
  sizeGuideHref: null,
};

// Keyed by storefront category key (src/lib/catalog/categories.js).
const EXTRAS = {
  ring: {
    dictionaryKey: { uk: 'ring', ru: 'koltsa' },
    showSizes: true,
    quickLinks: [
      { ...QUICK.clover, image: '/category/ring/clever.png' },
      { ...QUICK.cz, image: '/category/ring/fianit.webp' },
      { insertion: 'bez-vstavok', uk: 'Без вставок', ru: 'Без вставок', image: '/category/ring/witout-insertions.png' },
      { insertion: 'zoloto-375', uk: 'Зі вставками золота', ru: 'Со вставками золота', image: '/category/ring/gold-insertions.png' },
      { ...QUICK.hearts, uk: 'З серцем', ru: 'С сердцем', image: '/category/ring/with-heart.png' },
      { ...QUICK.onyx, uk: 'З оніксом', ru: 'С ониксом', image: '/category/ring/onyx.png' },
    ],
    priceChip: 1500,
    service: {
      image: '/category/service-boxes.webp',
      imageAlt: giftService.imageAlt,
      kicker: { uk: 'Сервіс Daisy', ru: 'Сервис Daisy' },
      title: { uk: 'Як визначити розмір каблучки?', ru: 'Как определить размер кольца?' },
      steps: {
        uk: [
          'За каблучкою. Виміряйте внутрішній діаметр каблучки, яка вам підходить, у додатку Ring Sizer.',
          "За обхватом пальця. Обгорніть палець смужкою паперу, позначте місце з'єднання та виміряйте довжину.",
          'Примірка при отриманні. Не впевнені у розмірі? Замовте каблучку з післяплатою та приміряйте у відділенні Нової пошти.',
        ],
        ru: [
          'По кольцу. Измерьте внутренний диаметр кольца, которое вам подходит, в приложении Ring Sizer.',
          'По обхвату пальца. Оберните палец полоской бумаги, отметьте место соединения и измерьте длину.',
          'Примерка при получении. Не уверены в размере? Закажите кольцо с наложенным платежом и примерьте в отделении Новой почты.',
        ],
      },
      cta: { uk: 'Таблиця розмірів', ru: 'Таблица размеров' },
      href: (lang) => blogHref(BLOG.ringSize, lang),
    },
    sizeGuideHref: (lang) => blogHref(BLOG.ringSize, lang),
  },

  earring: {
    dictionaryKey: { uk: '', ru: 'sergi' },
    showSizes: false,
    quickLinks: [
      { q: 'англійськ', uk: 'Англійська застібка', ru: 'Английский замок', image: '/category/earing/english-clasp.png' },
      { ...QUICK.studs, image: '/category/earing/puseti.png' },
      { ...QUICK.cz, image: '/category/earing/fianits.png' },
      { ...QUICK.hearts, uk: 'З серцем', ru: 'С сердцем', image: '/category/earing/with-heart.png' },
      { insertion: 'bez-vstavok', uk: 'Без вставок', ru: 'Без вставок', image: '/category/earing/without-insertions.png' },
      { ...QUICK.onyx, uk: 'З оніксом', ru: 'С ониксом', image: '/category/earing/onyx.png' },
    ],
    priceChip: 1500,
    service: giftService,
  },

  necklace: {
    dictionaryKey: { uk: '', ru: 'kolye' },
    showSizes: false,
    quickLinks: [
      { ...QUICK.clover, image: '/category/necklace/clever.jpeg' },
      { ...QUICK.cz, image: '/category/necklace/with-fianits.jpeg' },
      { ...QUICK.hearts, uk: 'З серцем', ru: 'С сердцем', image: '/category/necklace/with-heart.jpeg' },
      { insertion: 'zoloto-375', uk: 'Зі вставками золота', ru: 'Со вставками золота', image: '/category/necklace/wit-gold-insertions.jpeg' },
      { insertion: 'bez-vstavok', uk: 'Без вставок', ru: 'Без вставок', image: '/category/necklace/without-insertions.jpeg' },
      { q: 'хрест', uk: 'Хрестики', ru: 'Крестики', image: '/category/necklace/crest.jpeg' },
    ],
    priceChip: 2000,
    service: giftService,
  },

  bracer: {
    dictionaryKey: { uk: '', ru: 'braslety' },
    showSizes: false,
    quickLinks: [
      { ...QUICK.clover, image: '/category/bracer/clever.jpeg' },
      { ...QUICK.cz, image: '/category/bracer/with-fianits.jpeg' },
      { ...QUICK.hearts, uk: 'З серцем', ru: 'С сердцем', image: '/category/bracer/with-heart.jpeg' },
      { ...QUICK.bismarck, uk: 'Арабський бісмарк', ru: 'Арабский бисмарк', image: '/category/bracer/arabian-bismark.jpeg' },
      { ...QUICK.onyx, uk: 'З оніксом', ru: 'С ониксом', image: '/category/bracer/onyx.jpeg' },
    ],
    priceChip: 2000,
    service: giftService,
  },
};

/** Presentation extras of a category (defaults for categories created in Directus). */
export const getCategoryExtras = (key) => ({ ...DEFAULT_EXTRAS, ...EXTRAS[key] });
