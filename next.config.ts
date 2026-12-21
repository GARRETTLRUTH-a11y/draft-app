import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: ["500-dark", "500"].map((folder) => ({
      protocol: "https" as const,
      hostname: "a.espncdn.com",
      port: "",
      pathname: "/i/teamlogos/ncaa/" + folder + "/*.png",
      search: "",
    })),
  },
  env: {
    NEXT_PUBLIC_GENESIS_PREVIEW: String(
      process.env.VERCEL_ENV === "preview" &&
        process.env.VERCEL_GIT_COMMIT_REF === "preview/genesis-dynasty-sync",
    ),
  },
};

export default nextConfig;
