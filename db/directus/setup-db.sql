-- Directus database role and schema. Idempotent: re-run after migrations that add CMS tables.
-- Run as the database owner (the app user), against the target database:
--
--   docker compose --env-file .env.local exec -T postgres \
--     psql -v ON_ERROR_STOP=1 -v directus_password="$DIRECTUS_DB_PASSWORD" \
--          -U "$POSTGRES_USER" -d <database> < db/directus/setup-db.sql
--
-- Safety model: Directus owns only the `directus` schema (its system tables). In `public` it owns
-- nothing and has no CREATE, so PostgreSQL itself refuses any ALTER/DROP/TRUNCATE of app tables,
-- whatever is clicked in the Directus Data Model UI. Tables not granted here (admin_users,
-- audit_logs, knex_migrations…) are invisible to Directus.
-- Creating a role needs CREATEROLE; the Docker superuser has it. On a managed server, ask the DBA.

SELECT format('CREATE ROLE directus LOGIN PASSWORD %L', :'directus_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'directus') \gexec
ALTER ROLE directus PASSWORD :'directus_password';
ALTER ROLE directus SET search_path = directus, public;

SELECT format('GRANT CONNECT ON DATABASE %I TO directus', current_database()) \gexec
CREATE SCHEMA IF NOT EXISTS directus AUTHORIZATION directus;
GRANT USAGE ON SCHEMA public TO directus;
-- PostgreSQL 15+ grants no CREATE on public to PUBLIC; on older servers Directus could still create
-- new tables there, but never alter existing ones (it owns none).
REVOKE CREATE ON SCHEMA public FROM directus;

-- Catalog and blog: full row access (no DDL).
GRANT SELECT, INSERT, UPDATE, DELETE ON
  products, product_translations, product_variants, product_images, product_attribute_values,
  categories, category_translations, suppliers,
  attributes, attribute_translations, attribute_values, attribute_value_translations,
  collections, collection_translations, collection_products, sizes,
  blog_posts, blog_post_translations, blog_blocks
TO directus;
-- blog_slug_redirects (old article URLs, migration 20261203000001) is filled by a trigger and is not
-- granted: it stays out of Directus (DB_EXCLUDE_TABLES), like the other tables not listed here.

-- Values that make up storefront URLs: never updatable from the CMS (insert still works).
-- Directus Free has no field-level permissions, so this is enforced here, for every CMS user.
REVOKE UPDATE ON products, categories, category_translations FROM directus;
-- sale_price is computed from discount_percent by a trigger (migration 20261116000003), so it is
-- not writable here; legacy_code is generated on insert when left blank.
GRANT UPDATE (category_id, supplier_id, article, price, discount_percent, avg_weight_g, status, note, updated_at)
  ON products TO directus;
-- Categories (migration 20261119000001): created and deleted in the CMS; `code` is generated on insert
-- and fixed afterwards. A category with products, sizes or subcategories cannot be deleted (FK RESTRICT).
-- Slugs are editable on purpose (the owner decides; the URL changes with it); url_prefix follows by trigger.
GRANT UPDATE (status, sort_order, parent_id, image, show_in_navigation, show_on_homepage, collection_id, updated_at)
  ON categories TO directus;
-- `locale` is included because the Directus translations form sends it with every update.
GRANT UPDATE (locale, name, slug, h1, description, seo_bottom_text, seo_title, seo_description, updated_at)
  ON category_translations TO directus;
-- Filter URL keys (?insertion=fianit) and collection codes used in code (new, popular), and the
-- product/language a text belongs to: set on insert, fixed afterwards.
REVOKE UPDATE ON attributes, attribute_values, collections, product_translations FROM directus;
GRANT UPDATE (is_filterable, sort_order, updated_at) ON attributes TO directus;
GRANT UPDATE (attribute_id, sort_order, swatch_color, updated_at) ON attribute_values TO directus;
GRANT UPDATE (is_active, sort_order, updated_at) ON collections TO directus;
GRANT UPDATE (locale, title, slug, short_description, description, seo_title, seo_description, updated_at)
  ON product_translations TO directus; -- `locale` is sent by the translations form with every save

-- Reference / read-only.
GRANT SELECT ON locales, orders, order_items, payments, payment_events TO directus;

-- Orders: only fulfilment columns are writable; totals, buyer and payment data are not.
GRANT UPDATE (status, np_ttn, comment, shipped_at, cancelled_at, updated_at) ON orders TO directus;

GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO directus;

-- Blog cover images → Directus files. Needs the Directus system tables, so it is skipped on the
-- first run (before Directus has started once) — re-run this script after `npm run cms:up`.
-- Created here by the table owner because Directus may not alter app tables.
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL
     AND NOT EXISTS (SELECT FROM pg_constraint WHERE conname = 'blog_posts_cover_image_foreign') THEN
    ALTER TABLE blog_posts ADD CONSTRAINT blog_posts_cover_image_foreign
      FOREIGN KEY (cover_image) REFERENCES directus.directus_files (id) ON DELETE SET NULL;
  END IF;
END $$;

-- Blog images: the photo of an image block → Directus file (like the cover above).
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL
     AND NOT EXISTS (SELECT FROM pg_constraint WHERE conname = 'blog_blocks_image_foreign') THEN
    ALTER TABLE blog_blocks ADD CONSTRAINT blog_blocks_image_foreign
      FOREIGN KEY (image) REFERENCES directus.directus_files (id) ON DELETE SET NULL;
  END IF;
END $$;

-- Blog cover / article photos: R2 key and pixel size are copied from the Directus file, so the site
-- serves them from images.<domain> through next/image with known dimensions (no layout shift) and
-- never reads the directus schema. Files in another storage (`local`, uploaded before R2) keep a NULL
-- key and are served from <DIRECTUS_PUBLIC_URL>/assets/<id>.
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION blog_directus_image(file_id uuid, OUT r2_key text, OUT width integer, OUT height integer)
    LANGUAGE plpgsql AS $fn$
    DECLARE f record;
    BEGIN
      IF file_id IS NULL THEN RETURN; END IF;
      SELECT df.storage, df.filename_disk, df.type, df.width AS w, df.height AS h INTO f
        FROM directus.directus_files df WHERE df.id = file_id;
      IF NOT FOUND THEN RETURN; END IF;
      IF f.type NOT IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif') THEN
        RAISE EXCEPTION 'Blog image must be JPEG, PNG, WebP or AVIF (got %)', f.type;
      END IF;
      r2_key := CASE WHEN f.storage = 'r2' AND f.filename_disk IS NOT NULL THEN 'cms/' || f.filename_disk END;
      width := f.w;
      height := f.h;
    END $fn$;

    CREATE OR REPLACE FUNCTION blog_posts_directus_cover() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE i record;
    BEGIN
      SELECT * INTO i FROM blog_directus_image(NEW.cover_image);
      NEW.cover_r2_key := i.r2_key; NEW.cover_width := i.width; NEW.cover_height := i.height;
      RETURN NEW;
    END $fn$;
    DROP TRIGGER IF EXISTS blog_posts_directus_cover ON blog_posts;
    CREATE TRIGGER blog_posts_directus_cover BEFORE INSERT OR UPDATE OF cover_image ON blog_posts
      FOR EACH ROW EXECUTE FUNCTION blog_posts_directus_cover();

    CREATE OR REPLACE FUNCTION blog_blocks_directus_image() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE i record;
    BEGIN
      SELECT * INTO i FROM blog_directus_image(NEW.image);
      NEW.image_r2_key := i.r2_key; NEW.image_width := i.width; NEW.image_height := i.height;
      RETURN NEW;
    END $fn$;
    DROP TRIGGER IF EXISTS blog_blocks_directus_image ON blog_blocks;
    CREATE TRIGGER blog_blocks_directus_image BEFORE INSERT OR UPDATE OF image ON blog_blocks
      FOR EACH ROW EXECUTE FUNCTION blog_blocks_directus_image();

    -- rows saved before this trigger existed
    UPDATE blog_posts SET cover_image = cover_image WHERE cover_image IS NOT NULL AND cover_width IS NULL;
    UPDATE blog_blocks SET image = image WHERE image IS NOT NULL AND image_width IS NULL;
  END IF;
END $$;

-- Product photos uploaded in Directus → Cloudflare R2 (storage location `r2`, compose.cms.yaml).
-- Deleting the file in Directus deletes the R2 object and, through this FK, the photo row.
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL
     AND NOT EXISTS (SELECT FROM pg_constraint WHERE conname = 'product_images_file_foreign') THEN
    ALTER TABLE product_images ADD CONSTRAINT product_images_file_foreign
      FOREIGN KEY (file) REFERENCES directus.directus_files (id) ON DELETE CASCADE;
  END IF;
END $$;

-- r2_key is derived from the Directus file, never typed: R2 key = STORAGE_R2_ROOT ("cms") + "/" +
-- filename_disk (<file uuid>.<ext>, unique per upload). Rows without a file (DNTrade photos and their
-- verified r2_key from scripts/map-r2-images.js) are left alone.
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL THEN
    CREATE OR REPLACE FUNCTION product_images_directus_file() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE f record;
    BEGIN
      IF NEW.file IS NULL THEN
        -- file taken off the row: its key goes too (the CHECK then needs a DNTrade url)
        IF TG_OP = 'UPDATE' AND OLD.file IS NOT NULL THEN NEW.r2_key := NULL; END IF;
        RETURN NEW;
      END IF;
      SELECT storage, filename_disk, type INTO f FROM directus.directus_files WHERE id = NEW.file;
      IF NOT FOUND OR f.filename_disk IS NULL THEN
        RAISE EXCEPTION 'Product photo % is not uploaded', NEW.file;
      END IF;
      IF f.storage IS DISTINCT FROM 'r2' THEN
        RAISE EXCEPTION 'Product photo % is in storage "%", not in R2 — upload it again', NEW.file, f.storage;
      END IF;
      IF f.type NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
        RAISE EXCEPTION 'Product photo must be JPEG, PNG or WebP (got %)', f.type;
      END IF;
      NEW.r2_key := 'cms/' || f.filename_disk;
      NEW.url := NULL; -- the old DNTrade URL of a replaced photo is meaningless
      RETURN NEW;
    END $fn$;
    DROP TRIGGER IF EXISTS product_images_directus_file ON product_images;
    CREATE TRIGGER product_images_directus_file BEFORE INSERT OR UPDATE ON product_images
      FOR EACH ROW EXECUTE FUNCTION product_images_directus_file();
  END IF;
END $$;

-- Category photo → Directus file in R2, like product photos: image_r2_key is derived from the file.
DO $$
BEGIN
  IF to_regclass('directus.directus_files') IS NOT NULL THEN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conname = 'categories_image_foreign') THEN
      ALTER TABLE categories ADD CONSTRAINT categories_image_foreign
        FOREIGN KEY (image) REFERENCES directus.directus_files (id) ON DELETE SET NULL;
    END IF;
    CREATE OR REPLACE FUNCTION categories_directus_image() RETURNS trigger LANGUAGE plpgsql AS $fn$
    DECLARE f record;
    BEGIN
      IF NEW.image IS NULL THEN NEW.image_r2_key := NULL; RETURN NEW; END IF;
      SELECT storage, filename_disk, type INTO f FROM directus.directus_files WHERE id = NEW.image;
      IF NOT FOUND OR f.filename_disk IS NULL THEN
        RAISE EXCEPTION 'Category photo % is not uploaded', NEW.image;
      END IF;
      IF f.storage IS DISTINCT FROM 'r2' THEN
        RAISE EXCEPTION 'Category photo % is in storage "%", not in R2 — upload it again', NEW.image, f.storage;
      END IF;
      IF f.type NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
        RAISE EXCEPTION 'Category photo must be JPEG, PNG or WebP (got %)', f.type;
      END IF;
      NEW.image_r2_key := 'cms/' || f.filename_disk;
      RETURN NEW;
    END $fn$;
    DROP TRIGGER IF EXISTS categories_directus_image ON categories;
    CREATE TRIGGER categories_directus_image BEFORE INSERT OR UPDATE OF image ON categories
      FOR EACH ROW EXECUTE FUNCTION categories_directus_image();
  END IF;
END $$;

-- DNTrade id columns dropped by migration 20261117000002: forget their Directus field metadata.
DO $$
BEGIN
  IF to_regclass('directus.directus_fields') IS NOT NULL THEN
    DELETE FROM directus.directus_fields
    WHERE (collection IN ('products', 'product_variants', 'suppliers', 'attribute_values') AND field = 'legacy_id')
       OR (collection = 'product_variants' AND field = 'legacy_code')
       OR (collection = 'categories' AND field = 'is_active'); -- replaced by status (20261119000001)
  END IF;
END $$;
