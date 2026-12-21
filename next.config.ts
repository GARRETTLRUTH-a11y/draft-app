import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_GENESIS_PREVIEW: String(
      process.env.VERCEL_ENV === "preview" &&
        process.env.VERCEL_GIT_COMMIT_REF === "preview/genesis-dynasty-sync",
    ),
  },
};

export default nextConfig;
