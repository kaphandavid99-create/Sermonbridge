import type { NextConfig } from "next";

const remoteProvider = process.env.VERCEL
  ? "ably"
  : process.env.NEXT_PUBLIC_REMOTE_PROVIDER || "local";

const nextConfig: NextConfig = {
  distDir: process.env.VERCEL ? ".next" : ".next-sermonbridge",
  env: {
    NEXT_PUBLIC_REMOTE_PROVIDER: remoteProvider,
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    useOffline: true,
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },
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
