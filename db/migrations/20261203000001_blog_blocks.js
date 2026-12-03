// Blog articles as blocks — docs/blog/README.md.
//
// Each language version of a post (blog_post_translations) has its own ordered list of blocks in ONE
// table, blog_blocks, edited in Directus as «Вміст статті» (O2M, drag to reorder). A block has a type:
//   text     rich text: paragraphs, h2/h3, lists, quotes, links          (body)
//   image    photo + alt + caption (+ optional product «on the photo»)    (image, alt, caption, size, product_id)
//   product  one product from the catalog; consecutive product blocks render as one grid (product_id)
// One table on purpose: Directus 12 without a licence key allows 25 active collections and the CMS
// already uses 23, so the blog adds a single collection. Products are referenced by id only: name,
// photo, price and URL are read from the catalog at render time — nothing is duplicated.
//
// Also: post topic + main category (internal links, related posts), per-language cover alt text,
// old slugs kept for 301 redirects (blog_slug_redirects, not exposed to Directus), published_at set on
// first publish, and image size / R2 key copied from Directus files by triggers in setup-db.sql.

/** @param {import('knex').Knex} knex */
exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE blog_posts
      ADD COLUMN topic text,
      ADD COLUMN category_id integer CONSTRAINT blog_posts_category_id_foreign REFERENCES categories (id) ON DELETE SET NULL,
      -- copied from the Directus file by a trigger (setup-db.sql): R2 key when the file is in R2, else NULL
      ADD COLUMN cover_r2_key text,
      ADD COLUMN cover_width integer,
      ADD COLUMN cover_height integer,
      ADD CONSTRAINT blog_posts_topic_check CHECK (topic IN ('gifts', 'guides', 'care', 'trends'));
    CREATE INDEX blog_posts_category_id_idx ON blog_posts (category_id);

    ALTER TABLE blog_post_translations ADD COLUMN cover_alt text;

    CREATE TABLE blog_blocks (
      id serial PRIMARY KEY,
      blog_post_translation_id integer NOT NULL
        CONSTRAINT blog_blocks_translation_id_foreign REFERENCES blog_post_translations (id) ON DELETE CASCADE,
      sort integer,
      type text NOT NULL DEFAULT 'text' CONSTRAINT blog_blocks_type_check CHECK (type IN ('text', 'image', 'product')),
      body text,                        -- text
      image uuid,                       -- image: directus.directus_files (FK added by setup-db.sql)
      alt text,
      caption text,
      size text NOT NULL DEFAULT 'wide' CONSTRAINT blog_blocks_size_check CHECK (size IN ('wide', 'column')),
      -- product: the product; image: optional product on the photo. A deleted product leaves the
      -- block empty (skipped on the site) rather than deleting the editor's photo.
      product_id integer CONSTRAINT blog_blocks_product_id_foreign REFERENCES products (id) ON DELETE SET NULL,
      image_r2_key text,
      image_width integer,
      image_height integer,
      label text,                       -- one-line summary for the CMS list (trigger below), never shown on the site
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX blog_blocks_translation_idx ON blog_blocks (blog_post_translation_id, sort);
    CREATE INDEX blog_blocks_product_id_idx ON blog_blocks (product_id);

    -- «Вміст статті» lists blocks by this label: start of the text, the photo's alt, or the product.
    CREATE FUNCTION blog_blocks_label() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.label := CASE NEW.type
        WHEN 'text' THEN left(trim(regexp_replace(regexp_replace(replace(coalesce(NEW.body, ''), '&nbsp;', ' '),
          '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 140)
        WHEN 'image' THEN coalesce(NEW.alt, '')
        WHEN 'product' THEN (SELECT p.legacy_code || ' · ' || coalesce(t.title, '') FROM products p
          LEFT JOIN product_translations t ON t.product_id = p.id AND t.locale = 'uk' WHERE p.id = NEW.product_id)
      END;
      RETURN NEW;
    END $$;
    CREATE TRIGGER blog_blocks_label BEFORE INSERT OR UPDATE ON blog_blocks
      FOR EACH ROW EXECUTE FUNCTION blog_blocks_label();

    -- Old URLs of a post: a changed slug is remembered and 301-redirected by the post page.
    CREATE TABLE blog_slug_redirects (
      id serial PRIMARY KEY,
      blog_post_id integer NOT NULL CONSTRAINT blog_slug_redirects_post_id_foreign REFERENCES blog_posts (id) ON DELETE CASCADE,
      locale text NOT NULL CONSTRAINT blog_slug_redirects_locale_foreign REFERENCES locales (code) ON UPDATE CASCADE,
      old_slug text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT blog_slug_redirects_locale_slug_unique UNIQUE (locale, old_slug)
    );

    -- SECURITY DEFINER: the CMS role edits blog_post_translations but has no rights on this table.
    CREATE FUNCTION blog_post_translations_slug_history() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
    BEGIN
      IF TG_OP = 'UPDATE' AND (NEW.slug IS DISTINCT FROM OLD.slug OR NEW.locale IS DISTINCT FROM OLD.locale) THEN
        INSERT INTO blog_slug_redirects (blog_post_id, locale, old_slug)
        VALUES (OLD.blog_post_id, OLD.locale, OLD.slug)
        ON CONFLICT (locale, old_slug) DO UPDATE SET blog_post_id = EXCLUDED.blog_post_id, created_at = now();
      END IF;
      -- a slug in use is never a redirect (no loops when a slug is changed back)
      DELETE FROM blog_slug_redirects WHERE locale = NEW.locale AND old_slug = NEW.slug;
      RETURN NEW;
    END $$;
    CREATE TRIGGER blog_post_translations_slug_history AFTER INSERT OR UPDATE OF slug, locale ON blog_post_translations
      FOR EACH ROW EXECUTE FUNCTION blog_post_translations_slug_history();

    -- The shown date is set when a post is published for the first time (editable afterwards).
    CREATE FUNCTION blog_posts_publish_date() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status = 'published' AND NEW.published_at IS NULL THEN NEW.published_at := now(); END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER blog_posts_publish_date BEFORE INSERT OR UPDATE OF status, published_at ON blog_posts
      FOR EACH ROW EXECUTE FUNCTION blog_posts_publish_date();
  `);

  // Articles written before blocks: their HTML becomes one text block (the column stays as a backup).
  await knex.raw(`
    INSERT INTO blog_blocks (blog_post_translation_id, sort, type, body)
    SELECT id, 1, 'text', content FROM blog_post_translations WHERE coalesce(trim(content), '') <> ''
  `);
};

/** @param {import('knex').Knex} knex */
exports.down = async function down(knex) {
  await knex.raw(`
    DROP TRIGGER IF EXISTS blog_posts_publish_date ON blog_posts;
    DROP FUNCTION IF EXISTS blog_posts_publish_date();
    DROP TRIGGER IF EXISTS blog_post_translations_slug_history ON blog_post_translations;
    DROP FUNCTION IF EXISTS blog_post_translations_slug_history();
    DROP TABLE IF EXISTS blog_slug_redirects;
    DROP TABLE IF EXISTS blog_blocks;
    DROP FUNCTION IF EXISTS blog_blocks_label();
    ALTER TABLE blog_post_translations DROP COLUMN IF EXISTS cover_alt;
    ALTER TABLE blog_posts DROP COLUMN IF EXISTS topic, DROP COLUMN IF EXISTS category_id,
      DROP COLUMN IF EXISTS cover_r2_key, DROP COLUMN IF EXISTS cover_width, DROP COLUMN IF EXISTS cover_height;
  `);
};
