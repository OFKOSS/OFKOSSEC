#!/usr/bin/env node
// Build dist/sitemap.xml after `vite build`.
//
// The election pages only exist once the data does, so the sitemap is written
// at build time from the published elections. If the network (or Supabase) is
// unavailable the generator still writes a valid sitemap covering the static
// pages, so a build never fails because of it.
//
//   node scripts/generate-sitemap.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = resolve(root, "dist");
const SITE_URL = "https://ofkossec.gt.tc";

/** Same slug rules as src/lib/slug.ts, so sitemap URLs match in-app links. */
function slugify(value) {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}

/** The day this sitemap was written, used as the lastmod for static pages. */
const BUILD_DATE = new Date().toISOString().slice(0, 10);

/** A Supabase timestamp as a W3C date, or the build date when unusable. */
function lastmod(value) {
  const date = typeof value === "string" ? value.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : BUILD_DATE;
}

/** Public URLs that always exist, whatever the data says. */
function staticEntries() {
  return [
    { loc: `${SITE_URL}/`, changefreq: "daily", priority: "1.0", lastmod: BUILD_DATE },
    { loc: `${SITE_URL}/elections`, changefreq: "daily", priority: "0.8", lastmod: BUILD_DATE },
  ];
}

async function electionEntries() {
  loadEnv(resolve(root, ".env.local"));
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return [];

  const query = `${url}/rest/v1/elections?select=title,status,results_public,created_at&status=in.(active,closed)&order=created_at.desc`;
  const response = await fetch(query, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Supabase replied ${response.status}`);
  const rows = await response.json();

  const entries = [];
  const seen = new Set();
  for (const row of rows) {
    const slug = slugify(row.title);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const modified = lastmod(row.created_at);
    entries.push(
      { loc: `${SITE_URL}/elections/${slug}`, changefreq: "weekly", priority: "0.7", lastmod: modified },
      ...(row.results_public
        ? [
            {
              loc: `${SITE_URL}/elections/${slug}/results`,
              changefreq: "weekly",
              priority: "0.6",
              lastmod: modified,
            },
          ]
        : []),
    );
  }
  return entries;
}

function render(entries) {
  const body = entries
    .map(
      ({ loc, changefreq, priority, lastmod: modified }) =>
        `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${modified}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

let entries = staticEntries();
try {
  const dynamic = await electionEntries();
  entries = [...entries, ...dynamic];
  console.log(`Sitemap: ${dynamic.length} election URL(s) from Supabase.`);
} catch (error) {
  console.warn(`Sitemap: using static pages only (${error.message}).`);
}

if (!existsSync(DIST)) mkdirSync(DIST, { recursive: true });
writeFileSync(resolve(DIST, "sitemap.xml"), render(entries), "utf8");
console.log(`Wrote dist/sitemap.xml (${entries.length} URLs).`);
