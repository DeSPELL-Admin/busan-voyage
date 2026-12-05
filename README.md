# Busan Voyage

> **English summary**
> - Busan Voyage lets investors buy tokenized scrubber-lease bonds of Busan-based ships on Solana and watch where those ships earn money on a live-style map.
> - On-chain (Anchor, devnet): subscription with USDC, lease-payment deposits judged on-time / late / missed, a 70/30 payout with an automatic Reserve for late payments, and Reserve release after consecutive on-time payments.
> - Off-chain: a Fastify server replays AIS-format ship tracks and judges ECA (emission control area) entry (the shipped tracks are interpolated examples, not real AIS; the map says so); the economics gauge is an alert only and never changes a payout.
> - We do not sell securities or hold money. DB Securities (licensed) sells; we are the white-label investor screen and payout-rule tool.
> - Everything runs on a local validator or devnet. See "가정 vs 실제" for what is assumed (the ship tracks themselves are interpolated examples, plus which MMSI is the leased ship, KRW and custody integrations).

부산 선박의 스크러버 리스채권을 토큰(SBL)으로 투자하고, 그 배가 지금 어디서 돈을 버는지 지도에서 보여 주는 투자자 플랫폼.
부산 블록체인 해커톤 2026 출품작. (내부 맥락 문서: [docs/HANDOFF.md](docs/HANDOFF.md), 3분 시연 순서: [docs/DEMO.md](docs/DEMO.md))

- 배포 주소: **배포 후 기입** (웹 · devnet 프로그램 ID · 시연 영상)

## 부산에 주는 가치

- **해양금융 중심지 부산에 맞는 상품.** 부산항을 모항으로 하는 선박의 장비 리스(스크러버)를 소액 토큰으로 쪼개 투자할 수 있게 한다. 지금은 기관만 하던 선박 금융의 문턱을 낮춘다.
- **투자자가 믿을 근거를 보여 준다.** 배가 어디를 다니는지(AIS 형식 항적, 지금은 예시 항적), 리스료가 제때 들어왔는지, 늦으면 얼마가 어디에 보관되는지를 한 화면에서 확인한다. 규칙과 기록은 온체인에 남아 발행사가 임의로 바꿀 수 없다.
- **솔라나가 맞는 이유.** 수수료가 낮아 소액 배당을 매달 나눠도 부담이 없고, 솔라나 재단 × DB증권의 해외 STO 트랙과 이어진다.
- **우리 역할은 도구다.** 증권 판매와 돈 보관은 라이선스가 있는 DB증권이 하고, 우리는 배당·유보 규칙과 투자자 화면을 화이트라벨로 제공한다.

## 우리가 하지 않는 것

- **증권을 팔지 않는다.** 판매 주체는 DB증권이라는 가정이고, 앱의 청약은 devnet 시연용이다.
- **돈을 보관하지 않는다.** 리스료는 선사가 DB증권 쪽 계좌에 내고, 운영자(DB증권)가 온체인 Vault에 넣는다. 우리는 그 뒤의 배당·유보 규칙만 프로그램으로 둔다.
- 게이지(경제성)로 배당을 깎지 않는다. 게이지는 알림이다.
- 범위 밖으로 뺀 것: AI 에이전트 운용, 일드 볼트, 무기한선물, 탄소 오라클, 인덱스 상품, 일별 항해 데이터의 온체인 기록.

## 아키텍처

```
 aisstream.io (실시간, 베타)           ┌──────────────────────────────────────────┐
        │ 녹화기 pnpm record          │ 서버 apps/server (Fastify, 한 프로세스)   │
        ▼                             │  ais ─ 리플레이(배속·반복)                │
 data/ais-replay/*.ndjson ──────────▶ │  zones ─ ECA 판정 (data/zones.geojson)    │
 (샘플 2척은 레포에 포함)              │  coverage ─ 경제성 게이지 (알림 전용)      │
                                      │  api ─ GET /api/{ships,zones,replay,health}│
                                      │        WS  /api/ws,  POST /api/replay      │
                                      └───────────────┬──────────────────────────┘
                                                      │ 배 위치·항적·ECA·게이지
                                                      ▼
 ┌─────────────────────────────┐  청약·배당 받기·해제   ┌──────────────────────────┐
 │ 온체인 lease_monitor (Anchor)│◀──── 지갑 서명 ─────│ 웹 apps/web (Next.js 16)  │
 │ LeaseAsset · Vault · Reserve │                     │  지도 · 청약 · 배당 · Reserve │
 │ InvestorRecord (화이트리스트) │───── 계정 읽기 ────▶│  · 알림 모달                 │
 └──────────────▲──────────────┘                     └──────────────────────────┘
                │ 리스료 입금 (정상/지연/미입금 판정)
        운영자(DB증권) — 콘솔 대신 스크립트 (migrations/deploy.ts)
```

- **온체인은 돈과 규칙만.** 토큰, 입금, 배당, 유보만 올리고, 일별 항해·게이지 데이터는 서버가 가진다.
- **지도와 돈은 따로 움직인다.** 배의 위치와 게이지는 서버(AIS)에서, 배당과 Reserve는 체인에서 읽는다.
- `packages/shared`는 서버·웹 공용 타입과 경제성 계산, `packages/client`는 프로그램 IDL과 TS 클라이언트다.

### 핵심 규칙

| 회차 상황 | 즉시 배당 | Reserve |
|---|---|---|
| 정상 입금 | 100% | 0% |
| 지연 입금(마감 뒤 7일 넘김) | 70% | 30% |
| 미입금 | 0% | 유지 |

- 정상 입금이 2회 연속이면 `release_reserve`로 보관분을 투자자에게 돌려준다. (비율·일수·N은 데모용 값이고 `programs/lease_monitor/src/constants.rs` 한 곳에 있다.)
- 경제성 게이지 = 스크러버 가동 비율 × 연료 소모량 × (저유황유 − 고유황유 가격차) ÷ 일 리스료. 구간은 안전 2.0 이상 / 주의 1.0~2.0 / 위험 1.0 미만. 배출규제해역(ECA) 안에서는 개방형 스크러버를 못 써 0×가 된다. 게이지는 알림용이라 **배당을 바꾸지 않는다.**

## 가정 vs 실제

| 실제로 만드는 것 | 가정 |
|---|---|
| AIS 형식 리플레이로 움직이는 항적 | 항적 자체. 레포의 항적은 지도 항로를 보간한 예시이고(화면에 「예시 항적 · 실제 AIS 아님」), 이름·MMSI도 가짜다. 실제 녹화는 aisstream 키 발급이 막혀 없다(DES-909) |
| devnet 프로그램 + USDC로 청약·배당·유보 | 원화, 예탁원 인프라, DB증권 판매 연동 |
| 경제성 계산 로직 | 연료 소모량, 가격차(고정 $120/t), 리스료 수치 |
| ECA 판정 | ECA 폴리곤은 단순화한 사각형이다 |

그 밖에 알아 둘 것: 데모 리스는 0회차 마감을 과거로 두어 지연·미입금을 기다리지 않고 기록한다. 운영 콘솔은 화면 없이 스크립트(`scripts/operator-deposit.mjs`)로 대신한다. 실제 지갑(Phantom 등)과 devnet 배포본은 아직 사람이 확인하지 않았다.

## 실행 방법

필요한 것: Node 24 이상, pnpm 10, Rust(rustup), Solana CLI(Agave), Anchor 1.2.2(avm). 설치는 https://www.anchor-lang.com/docs/installation

운영자 지갑은 `~/.config/solana/id.json`(없으면 `solana-keygen new`)이다. 아래 명령은 레포 루트에서 순서대로 친다.
처음 보는 사람이 가장 빨리 확인하려면 [1~3단계](#1-설치와-빌드)만으로 서버와 지도가 뜬다(체인 없이 데모 모드). 체인까지 보려면 4~7단계를 더한다.

### 1. 설치와 빌드

```bash
pnpm install --frozen-lockfile
pnpm -r build        # shared → client → server · web. packages/client/dist가 생긴다
```

### 2. 서버 (AIS 리플레이)

```bash
pnpm dev:server      # :4000. DATABASE_URL이 없으면 /api/health가 db:"down"으로 뜨고, 리플레이는 그대로 된다
curl localhost:4000/api/ships     # 배 2척과 위치
```

기본은 `data/ais-replay/sample.ndjson`을 60배속으로 반복한다. `REPLAY_SPEED=600 pnpm dev:server`처럼 바꾼다.

### 3. 웹 (지도)

```bash
pnpm dev:web         # :3000. /api는 :4000 서버로 넘어간다
```

http://localhost:3000 을 열면 지도 첫 화면에 서버가 보낸 배 2척이 뜬다. 체인 환경변수가 없으면 청약·배당 화면은 데모 모드다(거래를 보내지 않는다).

### 4. 프로그램 빌드와 로컬 validator

```bash
anchor build         # target/deploy/lease_monitor.so
solana-test-validator --reset --ledger /tmp/bv-ledger \
  --bpf-program mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d target/deploy/lease_monitor.so
```

`anchor keys sync`는 하지 않는다. 프로그램 ID는 `programs/lease_monitor/src/lib.rs`와 SDK에 고정돼 있고, 로컬은 위처럼 그 ID로 .so를 올린다. validator 포트가 다른 일과 겹치면 `--rpc-port 8979 --gossip-port 8030 --faucet-port 9030 --dynamic-port-range 8300-8400`을 더하고, 아래 명령의 주소를 맞춘다.

### 5. 리스 만들기와 투자자 등록 (새 터미널)

```bash
RPC=http://127.0.0.1:8899
solana airdrop 10 -u $RPC                            # 운영자 SOL
solana-keygen new --no-bip39-passphrase -o /tmp/bv-usdc.json     # 시험 USDC 민트 키(커밋하지 않음)
spl-token --url $RPC create-token --decimals 6 /tmp/bv-usdc.json
LEASE_INIT=1 LEASE_USDC_MINT=$(solana-keygen pubkey /tmp/bv-usdc.json) LEASE_INVESTORS=<투자자 지갑 주소> \
  anchor migrate --provider.cluster $RPC
```

마지막 명령이 리스 자산을 만들고 투자자를 화이트리스트에 올린 뒤 `leaseAsset` 주소를 표로 보여 준다. 환경변수를 안 주고 돌리면 읽기만 한다(옵션은 `migrations/deploy.ts` 머리 주석).
투자자 지갑이 청약에 낼 시험 USDC는 `spl-token create-account`와 `spl-token mint`로 넣는다.

### 6. 웹을 체인에 붙이기

3단계의 웹을 끄고, 5단계에서 나온 `leaseAsset` 주소로 다시 띄운다. `NEXT_PUBLIC_` 값은 웹을 띄우거나 빌드할 때 번들에 박힌다.

```bash
NEXT_PUBLIC_LEASE_SOURCE=chain NEXT_PUBLIC_LEASE_ASSET=<leaseAsset> \
NEXT_PUBLIC_SOLANA_CLUSTER=localnet NEXT_PUBLIC_SOLANA_RPC_URL=$RPC pnpm dev:web
```

지도 머리글에 「로컬 · 지갑 연결 전」이 뜨고(청약 화면은 지갑을 연결하면 「로컬 · 주소」) 다음 배당일이 만든 리스의 날짜로 나오면 체인 모드다.

### 7. 운영자 입금 (데모 4~6단계)

리스료 한 회차를 정상·지연·미입금 중 하나로 기록한다. 회차는 리스의 다음 회차로 정해지고, 한 번 적으면 되돌릴 수 없다. 투자자가 한 명이라도 청약해야 적을 수 있다.
시연은 웹의 **운영자 화면**으로 하고, 같은 계산을 쓰는 스크립트는 예비로 둔다.

#### 운영자 화면 (`/operator`)

6단계처럼 체인 모드로 띄운 웹에서 `http://localhost:3000/operator`를 연다. 투자자 메뉴에는 링크가 없고 검색에도 걸리지 않는다(주소를 아는 사람만 연다).

- 다음 회차, 마감, 블록 시계(판정 기준), 연속 정상 입금, 보관 중인 Reserve가 보인다.
- 「정상 입금」「지연 입금」「미입금」 세 칸에 보내기 전 계산(선사 입금 시각, 리스료 → 배당 금고 · Reserve)이 보인다. 스크립트 `--dry-run`과 같은 계산이다([apps/web/src/lib/operator/plan.ts](apps/web/src/lib/operator/plan.ts)를 스크립트도 쓴다). 리스료는 기본 30,000 USDC이고 칸에서 바꾼다.
- 단추를 누르면 **연결한 브라우저 지갑**에 서명을 부탁하고, 웹이 붙은 RPC로 보낸다. 운영자 키는 지갑 안에만 있고 서버에 두지 않는다.
- 연결한 지갑이 리스 운영자(authority)가 아니거나, 운영자 USDC 계좌·잔액·SOL이 모자라거나, 아직 지연·미입금으로 적을 수 없는 회차면 단추가 꺼지고 까닭이 보인다. 메인넷 RPC는 읽기 전에 막는다.
- 기록하면 투자자 화면이 몇 초 안에(6초마다 다시 읽음) 배당·알림 모달·Reserve를 따라 바꾼다.

**운영자 키를 브라우저 지갑에 가져오기 (사람 몫).** 리스 운영자는 리스를 만든 키(`anchor migrate`를 돌린 지갑, devnet 리스는 `9deGNTdcjREJ88jeKV2W5h4ViEW6jzu9GK1SsfKG4QNv`)다. 프로그램에는 운영자를 바꾸는 instruction이 없어 그 키로만 기록할 수 있다.

1. 크롬에 **운영자용 프로필**을 하나 더 만든다(투자자 창과 지갑 계정이 섞이지 않게. 같은 지갑 확장은 고른 계정이 모든 탭에 같이 바뀐다). 그 프로필에 Phantom(또는 Solflare)을 설치한다.
2. 운영자 키파일을 base58 글자로 바꿔 **화면에 찍지 않고** 클립보드로만 보낸다(레포 루트, `pnpm -r build` 뒤). 먼저 볼 것:
   - 키파일이 그 리스를 만든 키인지 본다. 아래 명령은 기본 키파일(`~/.config/solana/id.json`)을 읽는데, 이 파일이 다른 망·다른 용도 키일 수 있다. `solana address -k <키파일>`이 위 운영자 주소와 같을 때만 쓰고, 다르면 명령의 경로를 그 키파일로 바꾼다.
   - 클립보드 기록 앱(Raycast·Alfred·Paste 등)이 켜져 있으면 끄거나 잠시 멈춘다. 켜 둔 채면 4번의 비우기로 기록에서 지워지지 않는다.

   ```bash
   node -e "import('./scripts/operator-deposit.mjs').then((m) => process.stdout.write(m.base58(Uint8Array.from(JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))))))" ~/.config/solana/id.json | pbcopy
   ```

3. 지갑에서 「개인 키 가져오기(Import Private Key)」를 고르고 붙여 넣는다. 주소가 위 운영자 주소와 같은지 본다.
4. 바로 클립보드를 비운다: `pbcopy < /dev/null`
5. 운영자 프로필 창에서 `/operator`, 원래 프로필 창에서 `/dividends`나 `/reserve`를 열어 나란히 둔다. 지갑의 망 설정과 상관없이 거래는 웹이 붙은 RPC(devnet·로컬)로 간다.

운영자 지갑에는 SOL(회차 기록 임대료·수수료, 0.01 이상)과 운영자 USDC 연관 계좌의 USDC가 있어야 한다(5단계 `LEASE_INIT=1`이 계좌를 만든다). 이 키는 devnet·로컬 시험 키로만 쓴다.

#### 스크립트 (예비)

운영 콘솔 대신 [scripts/operator-deposit.mjs](scripts/operator-deposit.mjs)로도 같은 기록을 한다.

```bash
pnpm deposit normal --lease <leaseAsset> --url $RPC --dry-run   # 보내지 않고 회차·판정·나뉘는 금액만 본다
pnpm deposit normal --lease <leaseAsset> --url $RPC             # 정상: 마감 하루 전 입금 → 100% 배당
pnpm deposit late   --lease <leaseAsset> --url $RPC             # 지연: 마감 9일 뒤 입금 → 70% 배당, 30% Reserve
pnpm deposit missed --lease <leaseAsset> --url $RPC             # 미입금: 0원 → 배당 없음, Reserve 그대로
```

- 금액은 기본 30,000 USDC이고 `--amount 1500.5`로 바꾼다. 운영자 USDC 연관 계좌에 그만큼 있어야 한다.
- 서명과 탐색기 링크는 확인 전에 먼저 나온다. 확인이 시간 초과로 끝나도 거래는 들어갔을 수 있으니, 다시 돌리기 전에 링크를 보고 `--round <회차>`를 붙인다. 리스의 다음 회차가 그 번호가 아니면(이미 기록됐으면) 보내지 않고 멈춘다.
- 운영자 키는 키파일 경로로만 받는다: `--keypair <경로>`, 없으면 `ANCHOR_WALLET`, 없으면 `~/.config/solana/id.json`(5단계 `anchor migrate`와 같은 지갑). 키 내용은 출력하지 않는다. 그 지갑이 리스의 운영자가 아니면 멈춘다.
- `--url`은 `devnet`, `localnet`, 또는 RPC 주소. 이름·주소에 mainnet이 들어가거나 제네시스가 메인넷이면 거래 전에 멈춘다. 루프백이 아닌 주소는 devnet 제네시스여야 한다.
- 웹을 열어 둔 채 넣으면 배당 화면이 바뀌고, 지연·미입금은 알림 모달이 뜬다. 정상 입금이 2번 이어지면 Reserve 화면에서 「보관분 해제하기」가 열린다.
- **devnet은 사람이 돌린다.** `--url devnet`으로 같은 명령을 쓴다. 5단계를 devnet에서 돌릴 때 기본 민트(Circle devnet USDC)는 운영자가 찍어 낼 수 없으므로, 30,000 USDC씩 넣으려면 `LEASE_USDC_MINT`에 직접 만든 시험 민트(`spl-token create-token --decimals 6 -u devnet`)를 주고 운영자·투자자 계좌에 `spl-token mint`로 넣는다. Circle USDC로 하면 `--amount`를 가진 만큼 줄인다.

### 시험

```bash
pnpm test                        # shared · client · server · web 단위 시험 + scripts 시험(pnpm test:scripts)
pnpm -C apps/web lint
anchor test --validator legacy   # 프로그램 시험. solana-test-validator를 띄우고 tests/*.ts를 돌린다
pnpm -C apps/web e2e             # 투자자 화면(데모 모드). 체인 모드·시험 지갑은 apps/web/e2e/README.md
```

프로그램 키파일(`target/deploy/*-keypair.json`)과 지갑 키는 커밋하지 않는다. **devnet 배포는 사람이 한다.**

### 발표자용: 리플레이 배속 조작

배포 화면에는 배속 단추가 없다(멈춤·재생과 지금 속도 표시만). 발표자는 서버의 토큰으로 스크립트를 쓴다.

```bash
node --env-file=<토큰 파일> scripts/replay-speed.mjs 3600 --restart   # 1시간/초로 처음부터
REPLAY_API=https://<도메인> node scripts/replay-speed.mjs               # 지금 상태만 보기
```

## 환경변수

값과 키는 레포에 없다. 이름과 설명만 적는다. 서버·compose용은 [.env.example](.env.example)에 모두 있다.

| 이름 | 어디 | 설명 |
|---|---|---|
| `PORT` | 서버 | 서버 포트(기본 4000) |
| `DATABASE_URL` | 서버 | PostGIS. 없으면 `db: "down"`으로 뜨고 리플레이는 된다 |
| `REPLAY_FILE` `REPLAY_SPEED` `REPLAY_LOOP` `REPLAY_TICK_MS` | 서버 | 리플레이 파일·배속·반복·WS 주기. 비우면 샘플, 60배속, 반복, 1000ms |
| `REPLAY_CONTROL_TOKEN` | 서버, 발표자 기계 | `POST /api/replay`(배속·처음부터)용 토큰. 비우면 조작을 거절한다 |
| `REPLAY_TRUST_LOOPBACK` | 서버 | 1이면 토큰 없이 같은 기계 요청을 받는다. 로컬 개발 전용 |
| `REPLAY_API` | 발표자 기계 | `scripts/replay-speed.mjs`가 부를 서버 주소(기본 `http://localhost:4000`) |
| `AISSTREAM_API_KEY` | 녹화기 | aisstream.io 키. 녹화기(`pnpm -C apps/server record`)만 쓴다 |
| `SOLANA_CLUSTER` `SOLANA_RPC_URL` `ORACLE_KEYPAIR_PATH` | 서버 | 솔라나 연결과 운영자 키파일 경로(키는 이미지·레포에 넣지 않는다) |
| `API_ORIGIN` | 웹 dev | 로컬 dev가 `/api`를 넘길 서버 주소(기본 `http://localhost:4000`) |
| `NEXT_PUBLIC_API_BASE` | 웹 빌드 | 지도가 부르는 서버 주소. 비우면 같은 출처 `/api` |
| `NEXT_PUBLIC_REPLAY_CONTROLS` | 웹 빌드 | 배속 단추. 비우면 dev는 켜고 배포 빌드는 끈다 |
| `NEXT_PUBLIC_LEASE_SOURCE` | 웹 빌드 | `chain`이면 lease_monitor를 읽고 거래를 보낸다. 없으면 데모 모드 |
| `NEXT_PUBLIC_LEASE_ASSET` | 웹 빌드 | 리스 자산 주소(`anchor migrate` 출력의 `leaseAsset`). chain일 때 필요 |
| `NEXT_PUBLIC_SOLANA_CLUSTER` `NEXT_PUBLIC_SOLANA_RPC_URL` | 웹 빌드 | `devnet`(기본)·`localnet`과 RPC 주소. 메인넷 주소는 거절한다 |
| `LEASE_INIT` `LEASE_USDC_MINT` `LEASE_INVESTORS` 외 `LEASE_*` | `anchor migrate` | 리스 만들기 옵션. `migrations/deploy.ts` 머리 주석 |
| `ANCHOR_WALLET` | 운영자 기계 | `scripts/operator-deposit.mjs`의 운영자 키파일 경로(`--keypair`가 없을 때). 키 내용이 아니라 경로다 |
| `SITE_ADDRESS` `HTTP_PORT` `HTTPS_PORT` `POSTGRES_*` | compose | caddy 도메인·포트, DB 계정 |

## docker compose (db · server · web · caddy)

```bash
cp .env.example .env    # 값 채우기. .env는 커밋하지 않는다
docker compose --env-file .env -f infra/docker-compose.yml up --build
# 로컬에서 80이 막혀 있으면 HTTP_PORT=8080 HTTPS_PORT=8443 을 앞에 붙인다
curl localhost/api/health   # {"ok":true,"db":"up"}
```

웹 이미지는 `.env`의 `NEXT_PUBLIC_*` 값을 빌드 인자로 받아 번들에 박는다(`infra/docker-compose.yml`의 `web.build.args`). 체인 모드로 띄우려면 `.env`에 `NEXT_PUBLIC_LEASE_SOURCE=chain`, `NEXT_PUBLIC_LEASE_ASSET=<leaseAsset>`, `NEXT_PUBLIC_SOLANA_CLUSTER=devnet`(필요하면 `NEXT_PUBLIC_SOLANA_RPC_URL`)을 채운다. 값을 바꾸면 `up --build`로 다시 빌드해야 반영된다. 비우면 데모 모드·devnet 기본값으로 빌드된다.

caddy가 `/api/*`는 server로, 나머지는 web으로 보낸다. `SITE_ADDRESS`에 도메인을 넣으면 HTTPS 인증서를 자동으로 받는다. 오라클 키는 이미지·레포에 넣지 않고 VM의 파일이나 Secret Manager로 넘긴다(`ORACLE_KEYPAIR_PATH`).

## 3분 데모 (요약)

순서·할 말·미리 준비할 상태는 [docs/DEMO.md](docs/DEMO.md).

1. **지도 투어**: 부산항 → 리스 선박 → ECA.
2. **청약**: 지갑 연결 → devnet USDC로 SBL 토큰 받기.
3. **ECA 진입**: 배가 규제해역에 들어가 게이지가 0×로 떨어지고 「배당 변화 없어요」 알림이 뜬다(게이지 ≠ 배당 기준).
4. **정상 입금**: 운영자가 리스료를 넣으면 100% 배당, 투자자가 받는다.
5. **지연 입금**: 다음 회차가 늦으면 70/30으로 나뉘고 Reserve 화면에 보관분이 보인다.
6. **회복**: 정상 입금이 이어지면 `release_reserve`로 보관분을 지급한다.

## 예상 질문

- **DB증권이랑 겹치지 않나?** 판매와 돈 보관은 DB증권이 한다. 우리는 투자자 화면과 배당 규칙 툴(화이트라벨)이다.
- **진짜 배 데이터인가?** 아니다. 지금 항적은 지도 항로를 보간한 예시이고 화면에도 「예시 항적 · 실제 AIS 아님」이라고 쓴다. 서버는 AIS 녹화본(`REPLAY_FILE`)도 재생할 수 있지만, aisstream 새 키 발급이 막혔고 해양수산부 공공데이터에는 부산 출발 항적이 없어 실제 녹화본이 없다(DES-909).
- **게이지가 떨어지면 배당도 깎이나?** 아니요. 배당은 실제 입금 기준이고, 게이지는 알림이다.
- **왜 블록체인인가?** 유보·해제 규칙을 임의로 바꿀 수 없고, 기록이 공개되며, 소액 배당을 자주 나눠도 된다. 솔라나 해외 STO 트랙과 맞는다.
- **법적으로 가능한가?** 국내는 2027년 2월 STO 법 시행 이후 증권사를 통해서 가능하다. 지금 데모는 devnet 시뮬레이션이다.

## 레포 구조

```
Anchor.toml, programs/lease_monitor/   온체인 프로그램 (Anchor 1.2.2)
migrations/deploy.ts                   anchor migrate가 부르는 리스 만들기·투자자 등록
tests/                                 프로그램 시험 (ts-mocha, 로컬 validator)
apps/server/    Fastify. ais · zones · coverage · oracle · jobs · api 모듈을 한 프로세스에
apps/web/       Next.js 16 (App Router, Tailwind 4). 지도와 투자자 화면, e2e 시험
packages/shared 서버·웹 공용 타입과 경제성 계산(coverage)
packages/client 프로그램 IDL과 TS 클라이언트(SDK)
data/           zones.geojson(ECA), ais-replay/, fuel-spread.csv(아직 없음)
infra/          docker-compose.yml, Dockerfile.server, Dockerfile.web, Caddyfile
scripts/        replay-speed.mjs(발표자용 배속 조작)
docs/           DEMO.md(촬영 순서), HANDOFF.md(내부 맥락), prototype/(지도 프로토타입 원본)
```
