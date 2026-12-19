import type { NextConfig } from "next";

// Env: the npm scripts load the repo-root .env.local (shared with the indexer).

const nextConfig: NextConfig = {
  cacheComponents: true,
  // /admin/metrics reads the latest eval summary from disk at request time.
  outputFileTracingIncludes: { "/admin/metrics": ["./data/eval-results.json"] },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
