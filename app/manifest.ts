import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Genesis Dynasty",
    short_name: "Genesis",
    display: "standalone",
    start_url: "/",
    scope: "/",
    background_color: "#0b0b0e",
    theme_color: "#0b0b0e",
    icons: [192, 512].map((n) => ({
      src: "/app-mark/" + n,
      sizes: n + "x" + n,
      type: "image/png",
    })),
    shortcuts: [
      {
        name: "Ready to advance",
        url: "/season/room/30f1ea6f-4f86-4a46-8826-508c6456e0b6?view=player",
      },
      { name: "Betting", url: "/#picks" },
      { name: "My roster", url: "/programs" },
    ],
  };
}
