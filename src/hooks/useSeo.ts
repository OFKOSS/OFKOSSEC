import { useEffect } from "react";
import { applySeo, type SeoOptions } from "@/lib/seo";

/**
 * Keeps the document head in step with the page. Used by the screens whose
 * title and description only become known once their data arrives — the static
 * routes are covered by the route table in RouteSeo.
 */
export function useSeo({ title, description, path, index = true, graph = null }: SeoOptions) {
  // Structured data is compared by value, so a freshly built array on every
  // render does not re-run the effect.
  const serialised = graph ? JSON.stringify(graph) : "";

  useEffect(() => {
    applySeo({
      title,
      description,
      path,
      index,
      graph: serialised ? (JSON.parse(serialised) as Array<Record<string, unknown>>) : null,
    });
  }, [title, description, path, index, serialised]);
}
