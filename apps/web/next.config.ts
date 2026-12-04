import path from "node:path";
import type { NextConfig } from "next";

// 모노레포 루트. pnpm --filter로 빌드하면 cwd는 apps/web이다.
const repoRoot = path.resolve(process.cwd(), "../..");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // docker 이미지용. .next/standalone/apps/web/server.js가 생긴다.
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  // 로컬 dev에서만 /api를 서버(4000)로 넘긴다(WS /api/ws 업그레이드도 넘어간다). docker에서는 caddy가 /api를 서버로 보낸다.
  // 지도는 NEXT_PUBLIC_API_BASE(기본 /api)로 서버를 부른다. 다른 출처의 서버면 빌드할 때 그 주소를 준다.
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    const api = process.env.API_ORIGIN ?? "http://localhost:4000";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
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
