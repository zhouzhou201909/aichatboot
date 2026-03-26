import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ['lhr.life', 'trycloudflare.com'],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
