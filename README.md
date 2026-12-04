# Busan Voyage

부산 선박의 스크러버 리스채권을 토큰으로 투자하고, 그 배가 지금 어디서 돈을 버는지 지도에서 보여 주는 투자자 플랫폼.
부산 블록체인 해커톤 2026 출품작. 맥락과 결정은 [docs/HANDOFF.md](docs/HANDOFF.md).

## 구조

```
Anchor.toml, programs/lease_monitor/   온체인 프로그램 (Anchor 1.2.2). 지금은 anchor init 예시
tests/                                 프로그램 시험 (ts-mocha, 로컬 validator)
apps/server/    Fastify. ais · zones · coverage · oracle · jobs · api 모듈을 한 프로세스에
apps/web/       Next.js 16 (App Router, Tailwind 4). 투자자 화면과 지도
packages/shared 서버·웹 공용 타입과 경제성 계산(coverage)
packages/client 프로그램 IDL·TS 클라이언트 자리
data/           zones.geojson(ECA), ais-replay/, fuel-spread.csv
infra/          docker-compose.yml, Dockerfile.server, Dockerfile.web, Caddyfile
scripts/        입금·배분 스크립트 등
docs/           HANDOFF.md, prototype/busan-voyage-map.html(지도 프로토타입 원본)
```

## 로컬 개발

Node 24, pnpm 10.

```bash
pnpm install
pnpm build          # shared → client → server, web
pnpm test
pnpm dev:server     # :4000, DATABASE_URL 없으면 db: "down"으로 뜬다
pnpm dev:web        # :3000, /api는 :4000으로 넘긴다
```

## 온체인 프로그램

Rust(rustup), Solana CLI(Agave), Anchor 1.2.2(avm). 설치는 https://www.anchor-lang.com/docs/installation

```bash
anchor keys sync    # 처음 한 번: target/deploy 키파일로 declare_id!와 Anchor.toml을 맞춘다
anchor build
anchor test --validator legacy   # solana-test-validator를 띄우고 tests/*.ts를 돌린다
                                 # (기본값 surfpool은 따로 설치해야 한다)
```

프로그램 키파일(`target/deploy/*-keypair.json`)과 지갑 키는 커밋하지 않는다. devnet 배포는 사람이 한다.

## docker compose (db · server · web · caddy)

```bash
cp .env.example .env    # 값 채우기. .env는 커밋하지 않는다
docker compose --env-file .env -f infra/docker-compose.yml up --build
# 로컬에서 80이 막혀 있으면 HTTP_PORT=8080 HTTPS_PORT=8443 을 앞에 붙인다
curl localhost/api/health   # {"ok":true,"db":"up"}
```

caddy가 `/api/*`는 server로, 나머지는 web으로 보낸다. `SITE_ADDRESS`에 도메인을 넣으면 HTTPS 인증서를 자동으로 받는다.
오라클 키는 이미지·레포에 넣지 않고 VM의 파일이나 Secret Manager로 넘긴다(`ORACLE_KEYPAIR_PATH`).
