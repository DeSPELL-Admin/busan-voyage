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
  // 지도는 NEXT_PUBLIC_API_BASE(기본 /api, 같은 출처)로 서버를 부른다. 서버가 CORS를 열지 않으므로 다른 출처는 쓰지 않는다.
  // 주의: 이 프록시를 거친 요청은 서버에 127.0.0.1로 보여, 서버의 REPLAY_TRUST_LOOPBACK=1이 같은 망의 다른 기기 요청까지 믿는다(로컬 개발 전용).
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
