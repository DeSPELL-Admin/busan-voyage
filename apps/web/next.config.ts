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
  // 로컬 dev에서만 /api를 서버(4000)로 넘긴다. docker에서는 caddy가 /api를 서버로 보낸다.
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    const api = process.env.API_ORIGIN ?? "http://localhost:4000";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  turbopack: {
    // @anchor-lang/core(DES-868 SDK가 씀)의 NodeWallet이 require("fs")를 품고 있어 브라우저 번들에서는 빈 모듈로 바꾼다.
    // 그 코드는 서버 지갑 파일을 읽을 때만 불리고 화면에서는 불리지 않는다(Next 16 업그레이드 문서 「Resolve alias fallback」).
    resolveAlias: {
      fs: { browser: "./src/shims/empty.ts" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
