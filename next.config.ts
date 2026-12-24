import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: [],
  async rewrites() {
    return [
      { source: "/api/face/parking/Snap", destination: "/api/face/parking/snap" },
      { source: "/api/face/parking/Verify", destination: "/api/face/parking/verify" },
      { source: "/api/face/parking/Card", destination: "/api/face/parking/card" },
      { source: "/api/face/parking/WGCard", destination: "/api/face/parking/card" },
      { source: "/api/face/parking/IDCard", destination: "/api/face/parking/card" },
    ];
  },
};

export default nextConfig;
