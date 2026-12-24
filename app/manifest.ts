import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Sermon Bridge",
    short_name: "Sermon Bridge",
    description: "Bilingual sermon translation and scripture projection",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f4f2eb",
    theme_color: "#01897d",
    categories: ["education", "productivity"],
    icons: [
      {
        src: "/pwa-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
