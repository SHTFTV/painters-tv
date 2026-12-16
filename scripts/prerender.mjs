import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "dist/public");
const template = readFileSync(path.join(publicDir, "index.html"), "utf-8");

const { render, ROUTES } = await import(
  path.join(root, "dist/server/entry-server.js")
);

function escapeAttr(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function upsertHead(html, head) {
  let out = html;
  for (const tag of head.tags) {
    if (tag.type === "title" && tag.text != null) {
      out = out.replace(
        /<title>[\s\S]*?<\/title>/,
        `<title>${escapeAttr(tag.text)}</title>`,
      );
    } else if (tag.type === "meta" && tag.attr && tag.key) {
      const sel = new RegExp(
        `<meta ${tag.attr}="${escapeRegExp(tag.key)}"[^>]*>`,
      );
      const el = `<meta ${tag.attr}="${tag.key}" content="${escapeAttr(tag.content)}" />`;
      out = sel.test(out)
        ? out.replace(sel, el)
        : out.replace("</head>", `    ${el}\n  </head>`);
    } else if (tag.type === "link" && tag.key) {
      const sel = new RegExp(`<link rel="${escapeRegExp(tag.key)}"[^>]*>`);
      const el = `<link rel="${tag.key}" href="${escapeAttr(tag.content)}" />`;
      out = sel.test(out)
        ? out.replace(sel, el)
        : out.replace("</head>", `    ${el}\n  </head>`);
    }
  }
  if (head.jsonLd.length > 0) {
    const json = JSON.stringify(
      head.jsonLd.length === 1 ? head.jsonLd[0] : head.jsonLd,
    ).replace(/</g, "\\u003c");
    const script = `<script type="application/ld+json" id="seo-jsonld">${json}</script>`;
    out = out.replace("</head>", `    ${script}\n  </head>`);
  }
  return out;
}

for (const route of ROUTES) {
  const { html, head } = render(route);
  let page = upsertHead(template, head);
  page = page.replace(
    '<div id="root"></div>',
    `<div id="root">${html}</div>`,
  );
  const outPath = path.join(publicDir, route.replace(/^\//, ""), "index.html");
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, page);
  console.log("prerendered", route, "->", path.relative(root, outPath));
}

 // Report only unpublished, fully packaged reserve items. Never export draft titles.
{
  const { createHash } = await import('node:crypto');
  const readQueue = name => JSON.parse(readFileSync(path.join(root, 'src/data', name + '.json'), 'utf8'));
  const used = new Set(readQueue('journal-live').map(row => row.slug));
  let ready = 0;
  for (const item of readQueue('journal-drip')) {
    if (item.published || used.has(item.slug) || !item.imageSHA256 || !item.imageAlt || !item.imageCredit || !item.sources?.length || !item.parts?.length) continue;
    if (!/^\/images\/journal\/[a-z0-9-]+\.jpg$/.test(item.image)) continue;
    try {
      const bytes = readFileSync(path.join(publicDir,item.image));
      if (createHash('sha256').update(bytes).digest('hex') !== item.imageSHA256) continue;
      used.add(item.slug);
      ready++;
    } catch { /* absent media is not inventory */ }
  }
  writeFileSync(path.join(publicDir,'editorial-stock.json'), JSON.stringify({ site:'painters.tv',ready,checkedAt:new Date().toISOString() }));
}

// Use the public journal only. Date-only history stays in its original form on
// the pages, with no invented publication times in the RSS feed.
{
  const live = JSON.parse(readFileSync(path.join(root, 'src/data/journal-live.json'), 'utf8'));
  const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
  const items = live.slice().reverse().map(row => {
    const url = 'https://painters.tv/journal/' + row.slug;
    const stamp = row.publishedAt ? '<pubDate>' + new Date(row.publishedAt).toUTCString() + '</pubDate>' : '';
    return '<item><title>' + escapeXml(row.title) + '</title><link>' + escapeXml(url) +
      '</link><guid isPermaLink="true">' + escapeXml(url) + '</guid>' + stamp +
      '<description>' + escapeXml(row.excerpt) + '</description></item>';
  });
  writeFileSync(path.join(publicDir, 'rss.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0"><channel><title>Painters.tv Journal</title><link>https://painters.tv/journal</link>' +
    '<description>Painting guides for homes and businesses</description>\n' +
    items.join('\n') + '\n</channel></rss>\n');
}
