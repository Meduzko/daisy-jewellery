// category_translations.seo_bottom_text: plain text → HTML for the Directus rich-text editor, which
// opens plain text read-only. Lines are split on newlines or on runs of 5+ spaces (how the ru texts
// lost their line breaks). A line ending in «?» or without closing punctuation becomes <h3>,
// «1. …» lines become <ol>, everything else <p>. Rows that already hold HTML are left alone.
// shortcut: bullet lists are not detected (they stay <p>); editors turn them into lists in Directus.

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function textToHtml(text) {
  const lines = text.split(/\n+| {5,}/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let list = [];
  const flushList = () => { if (list.length) out.push(`<ol>${list.join('')}</ol>`); list = []; };
  lines.forEach((line, i) => {
    const numbered = line.match(/^\d+\.\s+(.*)$/);
    if (numbered) { list.push(`<li>${escapeHtml(numbered[1])}</li>`); return; }
    flushList();
    const heading = i > 0 && i < lines.length - 1 && (/\?$/.test(line) || !/[.!:;…»")]$/.test(line));
    out.push(heading ? `<h3>${escapeHtml(line)}</h3>` : `<p>${escapeHtml(line)}</p>`);
  });
  flushList();
  return out.join('');
}

exports.textToHtml = textToHtml;

/** @param {import('knex').Knex} knex */
exports.up = async function up(knex) {
  const rows = await knex('category_translations').select('id', 'seo_bottom_text')
    .whereNotNull('seo_bottom_text').whereRaw(`seo_bottom_text !~* '<[a-z]'`);
  for (const { id, seo_bottom_text: text } of rows) {
    await knex('category_translations').where({ id }).update({ seo_bottom_text: textToHtml(text) });
  }
};

// The site renders both plain text and HTML (splitSeoText), so there is nothing to undo.
exports.down = async function down() {};
