import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME, applySeo } from "@/lib/seo";

interface RouteMeta {
  title: string;
  description: string;
  /** Private screens are kept out of the index. */
  index?: boolean;
}

/**
 * The title, description and index rule for each static route. Election and
 * result pages start from their generic entry here and are refined by the page
 * itself once the election has loaded.
 */
function metaFor(pathname: string): RouteMeta {
  if (pathname === "/") {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
    };
  }

  if (pathname === "/elections") {
    return {
      title: `Elections · ${SITE_NAME}`,
      description:
        "Every student council and prefect contest your school is running. Read the manifestos, pick one candidate per election and cast your vote.",
    };
  }

  if (/^\/elections\/[^/]+\/results$/.test(pathname)) {
    return {
      title: `Published election results · ${SITE_NAME}`,
      description:
        "The published tally for a student election: votes, percentages and the winner, for everyone to check.",
    };
  }

  if (/^\/elections\/[^/]+$/.test(pathname)) {
    return {
      title: `Election · ${SITE_NAME}`,
      description:
        "Read the candidates' manifestos and cast one secret ballot in this student election.",
    };
  }

  if (pathname === "/login") {
    return {
      title: `Sign in to vote · ${SITE_NAME}`,
      description: "Sign in with your index number and class to cast your ballot.",
      index: false,
    };
  }

  if (pathname === "/officer/login") {
    return {
      title: `Officer sign in · ${SITE_NAME}`,
      description: "Electoral officer sign in.",
      index: false,
    };
  }

  if (pathname === "/profile") {
    return {
      title: `Your profile · ${SITE_NAME}`,
      description: "Your voting history and account details.",
      index: false,
    };
  }

  if (pathname.startsWith("/admin")) {
    return {
      title: `Officer panel · ${SITE_NAME}`,
      description: "Run elections, manage the register and publish results.",
      index: false,
    };
  }

  return {
    title: `Page not found · ${SITE_NAME}`,
    description: "That page does not exist.",
    index: false,
  };
}

/**
 * Applies the head for the route in view. Mounted once inside the router, so
 * every navigation refreshes the title, the description, the canonical URL and
 * the index rule.
 */
export function RouteSeo() {
  const { pathname } = useLocation();

  useEffect(() => {
    applySeo({ ...metaFor(pathname), path: pathname });
  }, [pathname]);

  return null;
}
