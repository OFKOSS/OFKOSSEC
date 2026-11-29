#!/usr/bin/env node
// Write a per-route copy of the built shell, with that route's head already in
// place, so a crawler or a link-preview bot that never runs JavaScript still
// sees the right title, description, canonical and share card.
//
// The app is a single-page bundle, so without this every shared /elections/...
// link previews as the generic home page. The head written here mirrors exactly
// what the app sets at runtime (src/lib/seo.ts + RouteSeo + the page's own
// useSeo), so once the bundle boots it simply re-applies the same values.
//
// Runs after `vite build`, from dist/index.html. If Supabase is unreachable the
// static pages are still written, so a build never fails because of it.
//
//   node scripts/prerender.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = resolve(root, "dist");
const SHELL = resolve(DIST, "index.html");

// Kept in step by hand with src/lib/seo.ts — this script cannot import TypeScript.
const SITE_URL = "https://ofkossec.gt.tc";
const SITE_NAME = "OFKOSSEC";
const DEFAULT_TITLE = "OFKOSSEC — SHS Student Council & Prefect Elections";
const DEFAULT_DESCRIPTION =
  "OFKOSSEC runs student council and prefect elections for Senior High Schools: verified student accounts, one secret ballot each, and published results your whole school can check.";
const OG_IMAGE = `${SITE_URL}/og-image.jpg`;
const OG_IMAGE_ALT =
  "OFKOSSEC wordmark over a dark background: secure student council and prefect elections for Senior High Schools.";
const INDEXABLE = "index, follow, max-image-preview:large, max-snippet:-1";

/** Same slug rules as src/lib/slug.ts, so the paths match in-app links. */
function slugify(value) {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function electionSlug(election) {
  return slugify(election.title) || election.id;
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

function absoluteUrl(path) {
  if (!path || path === "/") return `${SITE_URL}/`;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function breadcrumbs(trail) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      ...trail.map((step, index) => ({
        "@type": "ListItem",
        position: index + 2,
        name: step.name,
        item: absoluteUrl(step.path),
      })),
    ],
  };
}

// --- Head rewriting -------------------------------------------------------

function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(value) {
  return escapeText(value).replace(/"/g, "&quot;");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function setTitle(html, title) {
  return html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeText(title)}</title>`);
}

/** Replace the content of the first meta tag matching this name/property. */
function setMeta(html, attribute, key, content) {
  const pattern = new RegExp(`<meta[^>]*\\b${attribute}="${escapeRegExp(key)}"[^>]*>`, "i");
  const match = html.match(pattern);
  if (!match) return html;
  let tag = match[0];
  if (/\bcontent="/.test(tag)) {
    tag = tag.replace(/\bcontent="[^"]*"/, `content="${escapeAttr(content)}"`);
  } else {
    tag = tag.replace(/\s*\/?>$/, ` content="${escapeAttr(content)}" />`);
  }
  return html.replace(pattern, () => tag);
}

function setCanonical(html, url) {
  const pattern = /<link[^>]*\brel="canonical"[^>]*>/i;
  if (!pattern.test(html)) return html;
  return html.replace(pattern, () => `<link rel="canonical" href="${escapeAttr(url)}" />`);
}

function pageJsonLd(url, title, description, extra) {
  const graph = [
    {
      "@type": "WebPage",
      "@id": `${url}#webpage`,
      url,
      name: title,
      description,
      isPartOf: { "@id": `${SITE_URL}/#website` },
      inLanguage: "en",
    },
    ...(extra ?? []),
  ];
  // `<` is escaped so a value can never close the script element early.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
}

/** The full head for one route, applied to the built shell. */
function renderRoute(shell, route) {
  const url = absoluteUrl(route.path);
  let html = shell;
  html = setTitle(html, route.title);
  html = setMeta(html, "name", "description", route.description);
  html = setMeta(html, "name", "robots", INDEXABLE);
  html = setCanonical(html, url);
  html = setMeta(html, "property", "og:title", route.title);
  html = setMeta(html, "property", "og:description", route.description);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:image", OG_IMAGE);
  html = setMeta(html, "property", "og:image:alt", OG_IMAGE_ALT);
  html = setMeta(html, "name", "twitter:title", route.title);
  html = setMeta(html, "name", "twitter:description", route.description);
  html = setMeta(html, "name", "twitter:image", OG_IMAGE);
  html = setMeta(html, "name", "twitter:image:alt", OG_IMAGE_ALT);
  const json = pageJsonLd(url, route.title, route.description, route.graph);
  return html.replace(
    /<\/head>/i,
    () => `  <script type="application/ld+json" data-seo-page="true">${json}</script>\n  </head>`,
  );
}

function writeRoute(path, html) {
  const relative = path === "/" ? "" : path.replace(/^\//, "");
  const dir = relative ? resolve(DIST, relative) : DIST;
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "index.html"), html, "utf8");
}

// --- Routes ---------------------------------------------------------------

/** The two pages that always exist, matching RouteSeo's table. */
function staticRoutes() {
  return [
    { path: "/", title: DEFAULT_TITLE, description: DEFAULT_DESCRIPTION, graph: null },
    {
      path: "/elections",
      title: `Elections · ${SITE_NAME}`,
      description:
        "Every student council and prefect contest your school is running. Read the manifestos, pick one candidate per election and cast your vote.",
      graph: null,
    },
  ];
}

/** One route per published election, with the title each page sets once loaded. */
function electionRoutes(elections) {
  const routes = [];
  const seen = new Set();
  for (const election of elections) {
    const slug = electionSlug(election);
    if (seen.has(slug)) continue;
    seen.add(slug);

    const path = `/elections/${slug}`;
    const description =
      election.description?.trim() ||
      `Cast one secret ballot in ${election.title}${
        election.position ? ` (${election.position})` : ""
      } on OFKOSSEC — verified student accounts, results published for the whole school.`;
    routes.push({
      path,
      title: `${election.title} — Vote | OFKOSSEC`,
      description,
      graph: [
        breadcrumbs([
          { name: "Elections", path: "/elections" },
          { name: election.title, path },
        ]),
      ],
    });

    if (election.results_public) {
      routes.push({
        path: `${path}/results`,
        title: `${election.title} — Results | OFKOSSEC`,
        description: `Official published tally for ${election.title}${
          election.position ? ` (${election.position})` : ""
        } on OFKOSSEC — every ballot counted, results open to the whole school.`,
        graph: [
          breadcrumbs([
            { name: "Elections", path: "/elections" },
            { name: election.title, path },
            { name: "Results", path: `${path}/results` },
          ]),
        ],
      });
    }
  }
  return routes;
}

async function fetchElections() {
  loadEnv(resolve(root, ".env.local"));
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return [];

  const query = `${url}/rest/v1/elections?select=id,title,position,description,results_public,created_at&status=in.(active,closed)&order=created_at.desc`;
  const response = await fetch(query, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Supabase replied ${response.status}`);
  return response.json();
}

if (!existsSync(SHELL)) {
  console.error("dist/index.html not found — run `vite build` first.");
  process.exit(1);
}

const shell = readFileSync(SHELL, "utf8");

let routes = staticRoutes();
try {
  const elections = await fetchElections();
  routes = [...routes, ...electionRoutes(elections)];
  console.log(`Prerender: ${elections.length} election(s) read from Supabase.`);
} catch (error) {
  console.warn(`Prerender: writing static pages only (${error.message}).`);
}

// Home is written last so the shell it was read from still has every tag the
// rewrite depends on; every other route is an independent copy of the same text.
for (const route of routes) writeRoute(route.path, renderRoute(shell, route));
console.log(`Prerendered ${routes.length} route(s) into dist/.`);
