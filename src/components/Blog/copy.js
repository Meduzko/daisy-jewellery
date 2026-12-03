// UI strings of the blog (Journal design). Article texts come from Directus / src/content.

const plural = (n, one, few, many) => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const COPY = {
  uk: {
    home: 'Головна',
    blog: 'Блог',
    eyebrow: 'Daisy Journal',
    h1: 'Блог про срібні прикраси',
    h1Accent: 'історії, подарунки та поради',
    intro:
      'Ідеї подарунків до свят, поради з вибору розміру та догляду за сріблом 925 проби — від команди Daisy Jewellery, українського виробника срібних прикрас.',
    metaTitle: 'Блог про срібні прикраси — ідеї подарунків і поради',
    metaDescription:
      'Журнал Daisy Jewellery: ідеї подарунків зі срібла 925 проби до свят, як визначити розмір каблучки, догляд за срібними прикрасами.',
    topics: { all: 'Усі статті', gifts: 'Ідеї подарунків', guides: 'Гіди та поради', care: 'Догляд за сріблом', trends: 'Тренди' },
    filterLabel: 'Рубрики блогу',
    featured: 'Головна історія',
    latest: 'Нові статті',
    more: 'Ще статті',
    read: 'Читати статтю',
    minutes: (n) => `${n} хв читання`,
    pieces: (n) => `${n} ${plural(n, 'прикраса', 'прикраси', 'прикрас')} у статті`,
    editEyebrow: 'З журналу',
    editTitle: 'Прикраси з наших історій',
    editLead: 'Срібло 925 проби з нових статей — у фірмовому подарунковому пакуванні.',
    editCta: 'До каталогу',
    catalog: 'Каталог',
    toCategory: 'Дивитися прикраси',
    by: 'Daisy Jewellery',
    updated: 'Оновлено',
    toc: 'Зміст',
    onPhoto: 'На фото',
    view: 'Переглянути',
    buy: 'Купити',
    addToBag: (name) => `Додати до кошика: ${name}`,
    shopStory: 'Прикраси зі статті',
    shopStoryLead: 'Усі прикраси, згадані в статті. Ціни та наявність — актуальні.',
    shopCategory: (name) => `Більше в каталозі: ${name}`,
    related: 'Читайте також',
    allArticles: 'Усі статті',
    empty: 'Статті скоро з’являться.',
    preview: 'Попередній перегляд — чернетка не видна відвідувачам',
    previewExit: 'Вийти з перегляду',
  },
  ru: {
    home: 'Главная',
    blog: 'Блог',
    eyebrow: 'Daisy Journal',
    h1: 'Блог о серебряных украшениях',
    h1Accent: 'истории, подарки и советы',
    intro:
      'Идеи подарков к праздникам, советы по выбору размера и уходу за серебром 925 пробы — от команды Daisy Jewellery, украинского производителя серебряных украшений.',
    metaTitle: 'Блог о серебряных украшениях — идеи подарков и советы',
    metaDescription:
      'Журнал Daisy Jewellery: идеи подарков из серебра 925 пробы к праздникам, как узнать размер кольца, уход за серебряными украшениями.',
    topics: { all: 'Все статьи', gifts: 'Идеи подарков', guides: 'Гиды и советы', care: 'Уход за серебром', trends: 'Тренды' },
    filterLabel: 'Рубрики блога',
    featured: 'Главная история',
    latest: 'Новые статьи',
    more: 'Еще статьи',
    read: 'Читать статью',
    minutes: (n) => `${n} мин чтения`,
    pieces: (n) => `${n} ${plural(n, 'украшение', 'украшения', 'украшений')} в статье`,
    editEyebrow: 'Из журнала',
    editTitle: 'Украшения из наших историй',
    editLead: 'Серебро 925 пробы из новых статей — в фирменной подарочной упаковке.',
    editCta: 'В каталог',
    catalog: 'Каталог',
    toCategory: 'Смотреть украшения',
    by: 'Daisy Jewellery',
    updated: 'Обновлено',
    toc: 'Содержание',
    onPhoto: 'На фото',
    view: 'Смотреть',
    buy: 'Купить',
    addToBag: (name) => `Добавить в корзину: ${name}`,
    shopStory: 'Украшения из статьи',
    shopStoryLead: 'Все украшения, упомянутые в статье. Цены и наличие — актуальные.',
    shopCategory: (name) => `Больше в каталоге: ${name}`,
    related: 'Читайте также',
    allArticles: 'Все статьи',
    empty: 'Статьи скоро появятся.',
    preview: 'Предпросмотр — черновик не виден посетителям',
    previewExit: 'Выйти из предпросмотра',
  },
};

export const getBlogCopy = (lang) => (lang === 'ru' ? COPY.ru : COPY.uk);

/** «17 листопада 2026 р.» from YYYY-MM-DD */
export function formatBlogDate(iso, lang) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString(lang === 'ru' ? 'ru-UA' : 'uk-UA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Kyiv' });
}
