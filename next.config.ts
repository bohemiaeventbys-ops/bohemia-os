import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Site client « Bohemia Birthdays » (fichiers statiques dans public/anniversaires)
  async rewrites() {
    return [{ source: "/anniversaires", destination: "/anniversaires/index.html" }];
  },
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co" }],
  },
};

export default nextConfig;
