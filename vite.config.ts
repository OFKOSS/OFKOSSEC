import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tsconfigPaths from "vite-tsconfig-paths";

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  build: {
    // Off in production: shipped .map files would publish the full source of
    // the app to anyone who asks for them.
    sourcemap: false,
    rollupOptions: {
      output: {
        // React and Supabase change far less often than the app does. Splitting
        // them out means a returning visitor re-downloads only the small app
        // chunk after a deploy, and the two big vendors download in parallel on
        // a first visit. Anything unmatched (notably the lazily imported xlsx)
        // keeps Rollup's default splitting so it stays off the critical path.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          const path = id.replace(/\\/g, "/");
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(path)) {
            return "react";
          }
          if (path.includes("/node_modules/@supabase/")) return "supabase";
          return;
        },
      },
    },
  },
  plugins: [
    react({
      babel: {
        plugins: [
          // Editor-only inspector. In a production bundle it stamps internal
          // file paths and line numbers into the DOM of every visitor, so it
          // must not survive the build.
          ...(command === 'serve' ? ['react-dev-locator'] : []),
        ],
      },
    }),
    tsconfigPaths()
  ],
}))
