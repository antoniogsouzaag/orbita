import type { MetadataRoute } from "next";
import { DEFAULT_SPACE, HOME_PATHS } from "@/lib/workspace-routes";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Órbita",
    short_name: "Órbita",
    description: "Central operacional pessoal e da AG LABS",
    id: "/",
    start_url: HOME_PATHS[DEFAULT_SPACE],
    display: "standalone",
    background_color: "#08080a",
    theme_color: "#08080a",
    lang: "pt-BR",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
