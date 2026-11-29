/**
 * Everything the app tells search engines and link previews about itself.
 *
 * The site is a single-page app, so the document head has to be kept in step
 * with the route by hand: `applySeo` is the one place that touches it, and both
 * the route table and the data-driven pages go through it.
 */

/** Canonical origin. Every canonical URL, og:url and sitemap entry is built on it. */
export const SITE_URL = "https://ofkossec.gt.tc";

export const SITE_NAME = "OFKOSSEC";

export const DEFAULT_TITLE = "OFKOSSEC — SHS Student Council & Prefect Elections";

export const DEFAULT_DESCRIPTION =
  "OFKOSSEC runs student council and prefect elections for Senior High Schools: verified student accounts, one secret ballot each, and published results your whole school can check.";

export const OG_IMAGE = `${SITE_URL}/og-image.jpg`;

export const OG_IMAGE_ALT =
  "OFKOSSEC wordmark over a dark background: secure student council and prefect elections for Senior High Schools.";

const INDEXABLE = "index, follow, max-image-preview:large, max-snippet:-1";
const EXCLUDED = "noindex, nofollow";

export interface SeoOptions {
  /** Page title. Defaults to the site title. */
  title?: string;
  /** Meta description. Defaults to the site description. */
  description?: string;
  /** Route path used for the canonical URL and og:url, e.g. "/elections". */
  path?: string;
  /** Whether search engines may index this page. Private screens pass false. */
  index?: boolean;
  /** Extra structured-data nodes appended to the page's JSON-LD graph. */
  graph?: Array<Record<string, unknown>> | null;
}

/** Absolute, query-free URL for a route path. */
export function absoluteUrl(path?: string): string {
  if (!path || path === "/") return `${SITE_URL}/`;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function upsertMeta(attribute: "name" | "property", key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
}

function upsertCanonical(href: string) {
  let element = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!element) {
    element = document.createElement("link");
    element.setAttribute("rel", "canonical");
    document.head.appendChild(element);
  }
  element.setAttribute("href", href);
}

/**
 * The page's own structured data: one WebPage node for the URL in view, plus
 * whatever the route adds (breadcrumbs, candidate lists). The site-wide
 * Organization and WebSite graph stays in index.html untouched.
 */
function upsertJsonLd(url: string, title: string, description: string, extra: Array<Record<string, unknown>> | null) {
  const existing = document.head.querySelector<HTMLScriptElement>('script[data-seo-page="true"]');
  const graph: Array<Record<string, unknown>> = [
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

  const script = existing ?? document.createElement("script");
  script.setAttribute("type", "application/ld+json");
  if (!existing) {
    script.dataset.seoPage = "true";
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
}

export function applySeo({ title, description, path, index = true, graph = null }: SeoOptions) {
  const pageTitle = title ?? DEFAULT_TITLE;
  const pageDescription = description ?? DEFAULT_DESCRIPTION;
  const url = absoluteUrl(path);

  document.title = pageTitle;
  upsertMeta("name", "description", pageDescription);
  upsertMeta("name", "robots", index ? INDEXABLE : EXCLUDED);
  upsertCanonical(url);

  upsertMeta("property", "og:title", pageTitle);
  upsertMeta("property", "og:description", pageDescription);
  upsertMeta("property", "og:url", url);
  upsertMeta("property", "og:image", OG_IMAGE);
  upsertMeta("property", "og:image:alt", OG_IMAGE_ALT);

  upsertMeta("name", "twitter:title", pageTitle);
  upsertMeta("name", "twitter:description", pageDescription);
  upsertMeta("name", "twitter:image", OG_IMAGE);
  upsertMeta("name", "twitter:image:alt", OG_IMAGE_ALT);

  upsertJsonLd(url, pageTitle, pageDescription, graph);
}

/** Breadcrumb node for a page nested under the home page. */
export function breadcrumbs(trail: Array<{ name: string; path: string }>) {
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
