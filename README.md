# Busan Voyage

**부산 선박의 스크러버 리스채권을 토큰(SBL)으로 투자하고, 그 배가 지금 어디서 돈을 버는지 지도에서 보여 주는 투자자 플랫폼.**

부산 블록체인 해커톤 2026 출품작 · Solana devnet

> **English summary.** Busan Voyage lets retail investors buy tokenized scrubber-lease receivables of Busan-based ships on Solana and watch where those ships earn money on a game-like map. An Anchor program on devnet handles subscription in USDC, lease-payment deposits judged on-time / late / missed, a 70/30 payout with an automatic Reserve for late payments, and Reserve release after two consecutive on-time payments. A Fastify server replays AIS-format tracks and judges entry into emission control areas (ECA); the scrubber economics gauge is an alert only and never changes a payout. We neither sell securities nor hold money: the licensed securities firm sells, we provide the white-label investor screen and payout rules. The ship tracks in this repo are interpolated examples, not real AIS, and the map says so.

| 제출물 | 링크 |
|---|---|
| 데모 영상 (2분 18초) | https://youtu.be/IzbZlv0qhMY |
| 피칭 영상 (2분 32초) | https://youtu.be/ocUtwGsnWCs |
| 라이브 URL | https://busan-voyage.despell.io (데모 모드: 거래를 보내지 않음. 지갑 확장이 없으면 「지갑 없이 체험하기」로 청약 → 배당 → Reserve까지 눌러 볼 수 있다) |
| 소개서 | 해커톤 제출 폼에 PDF로 냄 |
| devnet 프로그램 | [`mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d`](https://explorer.solana.com/address/mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d?cluster=devnet) |

![항해 지도: 리스 선박 두 척과 스크러버 경제성 게이지, 배출규제해역(ECA) 안의 배는 「쉬는 중」](docs/images/map.png)

![Reserve 화면: 지연 입금 회차의 30%가 보관되고, 정상 입금 2번 뒤 누구나 해제할 수 있다](docs/images/reserve.png)

## 무엇을 하는가

두 가지를 만든다.

1. **투자자 화면** (`apps/web`)
   - **항해 지도**: 리스 선박이 어디를 다니는지, 스크러버가 지금 돈을 아끼고 있는지(경제성 게이지)를 3D 지구 지도에서 본다. 지도 패널의 보유·배당 숫자는 아직 데모 샘플이다.
   - **청약**: 지갑을 연결하고 devnet USDC로 SBL 토큰을 받는다. 연 한도 막대와 위험 고지 3개를 확인해야 단추가 열린다.
   - **배당 내역**: 회차마다 리스료가 정상·지연·미입금 중 무엇이었는지, 내 몫이 얼마인지 보고 한 번에 받는다.
   - **Reserve**: 지연 입금 때 보관된 내 몫, 해제 조건, 회차별 기록과 온체인 거래 링크.
   - **알림 모달**: 배가 배출규제해역에 들어가거나 입금이 늦으면 「왜? / 지금은? / 내 배당」 세 줄로 알린다.
   - **운영자 화면** (`/operator`): 리스료 입금을 정상·지연·미입금으로 기록한다(운영자 지갑 서명).
2. **배당 규칙 프로그램** (`programs/lease_monitor`, Anchor)
   - 리스 자산·투자자 화이트리스트·청약·리스료 입금·배당 받기·Reserve 해제를 instruction으로 둔다.
   - 배당과 보관 비율은 입금 기록만 보고 프로그램이 정한다. 기록된 뒤에는 운영자도 비율을 바꾸거나 배당을 막을 수 없다.

### 부산에 주는 가치

- **해양금융 중심지 부산에 맞는 상품.** 부산항을 모항으로 하는 선박의 장비 리스(스크러버, 대당 약 20억 원)를 소액 토큰으로 나눠 투자하게 한다. 기관만 하던 선박 금융의 문턱을 낮춘다.
- **투자자가 믿을 근거를 보여 준다.** 배가 어디를 다니는지, 리스료가 제때 들어왔는지, 늦으면 얼마가 어디에 보관되는지를 한 화면에서 확인한다. 규칙과 기록은 온체인에 남는다.
- **솔라나가 맞는 이유.** 수수료가 낮아 소액 배당을 매달 나눠도 부담이 없고, 솔라나 재단 × DB증권의 해외 STO 트랙과 이어진다.

## 돈 흐름

```
선사
 │ 리스료
 ▼
발행 측 계좌
 │ 운영자가 금액과 선사 입금 시각을 기록 (deposit_lease_payment, 운영자 서명)
 ▼
온체인 Vault ── 프로그램이 규칙대로 나눔
 ├─▶ 배당 금고 ── 투자자가 claim으로 받음
 └─▶ Reserve ─── 지연분 보관, 정상 입금 2번 뒤 release_reserve로 돌려줌
```

1. 선사가 스크러버를 금융리스로 들이고, 그 리스채권을 STO(SBL 토큰)로 발행한다. 마리나체인이 주관하고 DB증권이 STO 구조 설계·금융 구조화를 맡는다. 설비를 누가 먼저 사는지는 공개 자료로 확인하지 못했다(근거: `docs/HANDOFF.md` 2절).
2. 선사가 리스료를 **발행 측 계좌**에 낸다. SPC인지 신탁인지 정확한 수취 구조는 확인하지 못했다.
3. 운영자가 받은 리스료와 선사가 낸 시각을 **온체인 Vault**에 기록한다(`deposit_lease_payment`). 프로그램이 그 시각을 회차 마감과 견줘 정상·지연·미입금을 판정한다.
4. 프로그램이 규칙대로 배당과 Reserve를 나누고, 투자자는 `claim`으로 받는다.

**우리가 하지 않는 것.** 증권을 팔지 않는다(판매는 라이선스가 있는 증권사 몫이라는 가정, 앱의 청약은 devnet 시연용). 돈을 보관하지 않는다. 우리는 배당·유보 규칙과 투자자 화면을 화이트라벨 도구로 제공한다.

### 핵심 규칙

| 회차 상황 | 즉시 배당 | Reserve |
|---|---|---|
| 정상 입금 | 100% | 0% |
| 지연 입금(마감 뒤 7일 넘김) | 70% | 30% |
| 미입금 | 0% | 그대로 유지 |

- 정상 입금이 2회 이어지면 누구나 `release_reserve`를 불러 보관분을 투자자에게 돌려줄 수 있다. 비율·일수·횟수는 데모용 값이고 [`constants.rs`](programs/lease_monitor/src/constants.rs) 한 곳에 있다.
- **경제성 게이지는 알림이다. 배당을 바꾸지 않는다.**
  게이지 = 스크러버 가동 비율 × 연료 소모량 × (저유황유 − 고유황유 가격차) ÷ 일 리스료. 구간은 안전 2.0 이상 / 주의 1.0~2.0 / 위험 1.0 미만.
  배출규제해역(ECA) 안에서는 개방형 스크러버를 못 써 그날 경제성이 0이 되고, 지도에는 「ECA 안 · 쉬는 중」으로 보인다.
  스크러버로 연료비를 아끼는지와 선사가 리스료를 갚는지는 다른 문제라서, 배당은 실제 입금 기록만 따른다.

## 가정 vs 실제

정직하게 나눈다. 왼쪽은 이 레포에서 실제로 돌아가는 것, 오른쪽은 가정했거나 아직 없는 것이다.

| 실제로 만든 것 | 가정 또는 아직 없는 것 |
|---|---|
| AIS 형식 리플레이로 움직이는 항적, ECA 진입 판정 | **항적 자체가 예시다.** 레포의 항적은 지도 항로를 보간한 것이고 화면에도 「예시 항적 · 실제 AIS 아님」이라고 쓴다. 선박 이름·MMSI·IMO도 가짜다. 실제 녹화는 aisstream.io 새 키 발급이 막혔고, 공공데이터에서 부산 출발 항적을 구하지 못해 없다. 서버는 녹화본(`REPLAY_FILE`)을 재생할 수 있다 |
| devnet 프로그램과 USDC로 청약·입금 판정·배당·유보·해제 | 원화 결제, 예탁원 인프라, 증권사 판매 시스템 연동, 실제 리스 계약 |
| 경제성 계산 로직 | 연료 소모량, 유종 가격차(고정 $120/t), 리스료 수치 |
| ECA 판정 | ECA 구역은 단순화한 사각형 3곳(장강 하구, 부산항, 주강 삼각주) |
| 화이트리스트로 투자자 자격 제한 | Token-2022 transfer hook으로 연 투자 한도까지 막는 것은 넣지 않았다 |
| 운영자 화면에서 입금 기록 | 실제 선사 입금을 읽어 오는 연결. 입금 금액과 시각은 운영자가 기록하므로, 그 기록이 맞다는 것은 운영자를 믿는 가정이다 |

그 밖에: 데모 리스는 0회차 마감을 과거로 두어 지연·미입금을 기다리지 않고 기록한다. 시연용 운영자·투자자 지갑은 devnet 시험 키다. 자동 시험은 로컬 validator와 시험 지갑으로 돌고, 실제 지갑 확장(Phantom 등)으로 하는 devnet 확인은 사람이 한다.

## 구조

```
 data/ais-replay/*.ndjson ──▶ 서버 apps/server (Fastify, 한 프로세스)
 (예시 항적 2척)               ais 리플레이 · zones ECA 판정 · coverage 경제성 게이지
                               REST /api/{ships,zones,replay,health} · WS /api/ws
                                              │ 배 위치·항적·ECA·게이지
                                              ▼
 온체인 lease_monitor ◀── 지갑 서명 ── 웹 apps/web (Next.js 16)
 LeaseAsset · Vault · Reserve ── 계정 읽기 ──▶ 지도 · 청약 · 배당 · Reserve · 알림 · /operator
 InvestorRecord(화이트리스트)
```

- **온체인은 돈과 규칙만.** 토큰, 입금, 배당, 유보만 올리고, 일별 항해·게이지 데이터는 서버가 가진다.
- **지도와 돈은 따로 움직인다.** 배의 위치와 게이지는 서버에서, 배당과 Reserve는 체인에서 읽는다.

| 경로 | 내용 |
|---|---|
| [`programs/lease_monitor`](programs/lease_monitor) | 온체인 프로그램 (Anchor 1.2.2). instruction: `init_lease_asset` `register_investor` `subscribe` `deposit_lease_payment` `claim` `release_reserve` |
| [`tests/`](tests) | 프로그램 시험 (ts-mocha, 로컬 validator). 데모 시나리오 전체 포함 |
| [`migrations/deploy.ts`](migrations/deploy.ts) | `anchor migrate`가 부르는 리스 만들기·투자자 등록 |
| [`apps/server`](apps/server) | Fastify. ais · zones · coverage · api 모듈 |
| [`apps/web`](apps/web) | Next.js 16 (App Router, Tailwind 4). 지도·투자자 화면·운영자 화면, e2e 시험 |
| [`packages/shared`](packages/shared) | 서버·웹 공용 타입과 경제성 계산 |
| [`packages/client`](packages/client) | 프로그램 IDL과 TS 클라이언트(SDK) |
| [`data/`](data) | `zones.geojson`(ECA), `ais-replay/`(예시 항적) |
| [`infra/`](infra) | docker compose(db · server · web · caddy), Dockerfile, Caddyfile |
| [`scripts/`](scripts) | 운영자 입금 스크립트(예비), 발표자용 리플레이 배속 조작 |
| [`docs/`](docs) | [DEMO.md](docs/DEMO.md)(3분 시연 순서), [HANDOFF.md](docs/HANDOFF.md)(기획 맥락), `prototype/`(지도 프로토타입) |

## devnet 주소

| 무엇 | 주소 |
|---|---|
| 프로그램 `lease_monitor` | [`mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d`](https://explorer.solana.com/address/mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d?cluster=devnet) |
| 리스 운영자(authority) | [`9deGNTdcjREJ88jeKV2W5h4ViEW6jzu9GK1SsfKG4QNv`](https://explorer.solana.com/address/9deGNTdcjREJ88jeKV2W5h4ViEW6jzu9GK1SsfKG4QNv?cluster=devnet) |
| 시연 리스 자산(`leaseAsset`) | LEASE_ID=3 생성 뒤 채움 |

## 로컬에서 실행하기

필요한 것: Node 24 이상, pnpm 10. 체인 모드까지 보려면 Rust(rustup), Solana CLI(Agave), Anchor 1.2.2(avm)도 필요하다([설치 안내](https://www.anchor-lang.com/docs/installation)). 명령은 레포 루트에서 친다.

### 가장 빨리 보기: 데모 모드 (지갑·체인 없이)

```bash
pnpm install --frozen-lockfile
pnpm -r build          # shared → client → server · web
pnpm dev:server        # :4000. 예시 항적을 60배속으로 반복 재생 (DB가 없어도 된다)
pnpm dev:web           # 새 터미널. :3000. /api는 :4000 서버로 넘어간다
```

http://localhost:3000 을 열면 지도에 배 2척이 뜬다. 체인 환경변수가 없으면 청약·배당·Reserve 화면은 **데모 모드**다. 데모 데이터로 화면이 움직이고 거래는 보내지 않는다. 지갑 없이도 화면을 볼 수 있고, 지갑을 연결하면 청약 → 배당 받기 → Reserve 해제까지 눌러 볼 수 있다. 지갑 확장이 없으면 「지갑 없이 체험하기」로 브라우저 안 임시 주소를 연결해 같은 흐름을 끝까지 볼 수 있다(데모 모드에서만, 새로고침하면 처음부터).

### 체인 모드: 로컬 validator

```bash
# 1) 프로그램 빌드와 validator. 프로그램 ID는 lib.rs와 SDK에 고정돼 있어 anchor keys sync는 하지 않는다
anchor build
solana-test-validator --reset --ledger /tmp/bv-ledger \
  --bpf-program mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d target/deploy/lease_monitor.so

# 2) 새 터미널: 운영자 SOL, 시험 USDC 민트, 리스 만들기와 투자자 등록
RPC=http://127.0.0.1:8899
solana airdrop 10 -u $RPC                                         # 운영자 = ~/.config/solana/id.json
solana-keygen new --no-bip39-passphrase -o /tmp/bv-usdc.json      # 시험 민트 키(커밋하지 않음)
spl-token --url $RPC create-token --decimals 6 /tmp/bv-usdc.json
LEASE_INIT=1 LEASE_USDC_MINT=$(solana-keygen pubkey /tmp/bv-usdc.json) LEASE_INVESTORS=<투자자 지갑 주소> \
  anchor migrate --provider.cluster $RPC                          # 끝에 leaseAsset 주소가 나온다

# 3) 앞에서 띄운 데모 모드 pnpm dev:web을 끄고, 체인에 붙여 다시 띄운다 (NEXT_PUBLIC_ 값은 띄울 때 번들에 박힌다)
NEXT_PUBLIC_LEASE_SOURCE=chain NEXT_PUBLIC_LEASE_ASSET=<leaseAsset> \
NEXT_PUBLIC_SOLANA_CLUSTER=localnet NEXT_PUBLIC_SOLANA_RPC_URL=$RPC pnpm dev:web
```

- 투자자 지갑이 청약에 낼 시험 USDC는 `spl-token create-account`와 `spl-token mint`로 넣는다. 리스 옵션은 [`migrations/deploy.ts`](migrations/deploy.ts) 머리 주석에 있다.
- 지도 머리글에 「로컬 · 지갑 연결 전」이 뜨면 체인 모드다.
- validator 포트가 다른 일과 겹치면 `--rpc-port 8979 --gossip-port 8030 --faucet-port 9030 --dynamic-port-range 8300-8400`을 더하고 `RPC`를 맞춘다.

### 운영자 입금 (정상 · 지연 · 미입금)

리스료 한 회차를 기록한다. 한 번 적으면 되돌릴 수 없고, 투자자가 한 명이라도 청약해야 적을 수 있다.

- **운영자 화면**: 체인 모드 웹에서 `http://localhost:3000/operator`. 세 칸에 보내기 전 계산(입금 시각, 배당 금고 · Reserve로 나뉘는 금액)이 보이고, 단추를 누르면 연결한 브라우저 지갑이 서명한다. 운영자 키는 지갑 안에만 있고 서버에 두지 않는다. 리스 운영자가 아닌 지갑이거나 잔액이 모자라면 단추가 꺼지고 까닭이 보인다.
- **스크립트(예비)**: [`scripts/operator-deposit.mjs`](scripts/operator-deposit.mjs)가 같은 계산을 쓴다.

  ```bash
  pnpm deposit normal --lease <leaseAsset> --url $RPC --dry-run   # 보내지 않고 회차·판정·금액만
  pnpm deposit normal --lease <leaseAsset> --url $RPC             # 정상 → 100% 배당
  pnpm deposit late   --lease <leaseAsset> --url $RPC             # 지연 → 70% 배당, 30% Reserve
  pnpm deposit missed --lease <leaseAsset> --url $RPC             # 미입금 → 배당 없음
  ```

  - 금액은 기본 30,000 USDC이고 `--amount 1500.5`처럼 바꾼다. 운영자 USDC 연관 계좌에 그만큼 있어야 한다.
  - 서명과 탐색기 링크는 확인 전에 먼저 나온다. 확인이 시간 초과로 끝나도 거래는 들어갔을 수 있으니, 다시 돌리기 전에 링크를 보고 `--round <회차>`를 붙인다. 그 회차가 이미 기록됐으면 보내지 않고 멈춘다.
  - 키는 파일 경로로만 받고(`--keypair`, `ANCHOR_WALLET`, 기본 `~/.config/solana/id.json`) 내용을 출력하지 않는다. 메인넷 주소나 메인넷 제네시스면 거래 전에 멈춘다.
  - devnet에서는 `--url devnet`. 기본 민트(Circle devnet USDC)는 운영자가 찍어 낼 수 없으므로, 30,000 USDC씩 넣으려면 리스를 만들 때 `LEASE_USDC_MINT`에 직접 만든 시험 민트(`spl-token create-token --decimals 6 -u devnet`)를 주고 운영자·투자자 계좌에 `spl-token mint`로 넣는다. Circle USDC로 하면 `--amount`를 가진 만큼 줄인다.

<details>
<summary>운영자 키를 브라우저 지갑에 가져오기 (devnet 시연용)</summary>

리스 운영자는 리스를 만든 키(`anchor migrate`를 돌린 지갑, devnet 리스는 `9deGNTdcjREJ88jeKV2W5h4ViEW6jzu9GK1SsfKG4QNv`)다. 프로그램에는 운영자를 바꾸는 instruction이 없어 그 키로만 기록할 수 있다.

1. 크롬에 **운영자용 프로필**을 따로 만들고 Phantom(또는 Solflare)을 설치한다. 투자자 창과 지갑 계정이 섞이지 않게 하기 위해서다.
2. 아래 명령은 기본 키파일 `~/.config/solana/id.json`을 읽는데, 이 파일이 다른 망·다른 용도 키일 수 있다. `solana address -k <키파일>`이 운영자 주소와 같은 키파일을 찾고, 기본 파일이 아니면 명령의 경로를 그 키파일로 바꾼다. 클립보드 기록 앱(Raycast·Alfred·Paste 등)은 잠시 끈다.
3. 키파일을 base58 글자로 바꿔 **화면에 찍지 않고** 클립보드로만 보낸다(`pnpm -r build` 뒤).

   ```bash
   node -e "import('./scripts/operator-deposit.mjs').then((m) => process.stdout.write(m.base58(Uint8Array.from(JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8'))))))" ~/.config/solana/id.json | pbcopy
   ```

4. 지갑에서 「개인 키 가져오기」로 붙여 넣고 주소가 운영자 주소와 같은지 본다. 바로 `pbcopy < /dev/null`로 클립보드를 비운다.
5. 운영자 프로필 창에서 `/operator`, 원래 창에서 `/dividends`나 `/reserve`를 열어 나란히 둔다.

이 키는 devnet·로컬 시험 키로만 쓴다.

</details>

## 시험

```bash
pnpm -r build && pnpm -r typecheck
pnpm test                        # shared · client · server · web 단위 시험 + scripts 시험
pnpm -C apps/web lint
anchor test --validator legacy   # 프로그램 시험: 로컬 validator에서 데모 시나리오 전체
pnpm -C apps/web e2e             # 투자자 화면(데모 모드). 체인 모드는 apps/web/e2e/README.md
```

## 배포

배포 방법은 [docs/DEPLOY.md](docs/DEPLOY.md)에 있다. 요약하면 VM 한 대에서 docker compose(db · server · web · caddy)로 띄운다.

```bash
cp .env.example .env    # 값 채우기. .env는 커밋하지 않는다
docker compose --env-file .env -f infra/docker-compose.yml up --build
curl localhost/api/health   # {"ok":true,"db":"up"}
```

- 로컬에서 80이 막혀 있으면 `HTTP_PORT=8080 HTTPS_PORT=8443`을 앞에 붙인다.
- 웹 이미지는 `.env`의 `NEXT_PUBLIC_*` 값을 빌드 인자로 받아 번들에 박는다(`infra/docker-compose.yml`의 `web.build.args`). 체인 모드는 `NEXT_PUBLIC_LEASE_SOURCE=chain`, `NEXT_PUBLIC_LEASE_ASSET=<leaseAsset>`, `NEXT_PUBLIC_SOLANA_CLUSTER=devnet`을 채운다. 값을 바꾸면 `up --build`로 다시 빌드해야 반영된다. 비우면 데모 모드로 빌드된다.
- caddy가 `/api/*`는 server로, 나머지는 web으로 보낸다. `SITE_ADDRESS`에 도메인을 넣으면 HTTPS 인증서를 자동으로 받는다.

키와 비밀값은 레포에 없다. 운영자(오라클) 키는 이미지·레포에 넣지 않고 VM의 파일이나 Secret Manager로 넘긴다. 프로그램 키파일(`target/deploy/*-keypair.json`)과 지갑 키도 커밋하지 않는다.

<details>
<summary>환경변수</summary>

값은 레포에 없다. 이름과 설명만 적는다. 서버·compose용은 [.env.example](.env.example)에 모두 있다.

| 이름 | 어디 | 설명 |
|---|---|---|
| `PORT` | 서버 | 서버 포트(기본 4000) |
| `DATABASE_URL` | 서버 | PostGIS. 없으면 `db: "down"`으로 뜨고 리플레이는 된다 |
| `REPLAY_FILE` `REPLAY_SPEED` `REPLAY_LOOP` `REPLAY_TICK_MS` | 서버 | 리플레이 파일·배속·반복·WS 주기. 비우면 예시 항적, 60배속, 반복, 1000ms |
| `REPLAY_CONTROL_TOKEN` | 서버, 발표자 기계 | `POST /api/replay`(배속·처음부터)용 토큰. 비우면 조작을 거절한다 |
| `REPLAY_TRUST_LOOPBACK` | 서버 | 1이면 토큰 없이 같은 기계 요청을 받는다. 로컬 개발 전용 |
| `REPLAY_API` | 발표자 기계 | `scripts/replay-speed.mjs`가 부를 서버 주소(기본 `http://localhost:4000`) |
| `AISSTREAM_API_KEY` | 녹화기 | aisstream.io 키. 녹화기(`pnpm -C apps/server record`)만 쓴다 |
| `SOLANA_CLUSTER` `SOLANA_RPC_URL` `ORACLE_KEYPAIR_PATH` | 서버 | 솔라나 연결과 운영자 키파일 경로 |
| `API_ORIGIN` | 웹 dev | 로컬 dev가 `/api`를 넘길 서버 주소(기본 `http://localhost:4000`) |
| `NEXT_PUBLIC_API_BASE` | 웹 빌드 | 지도가 부르는 서버 주소. 비우면 같은 출처 `/api` |
| `NEXT_PUBLIC_REPLAY_CONTROLS` | 웹 빌드 | 배속 단추. 비우면 dev는 켜고 배포 빌드는 끈다 |
| `NEXT_PUBLIC_LEASE_SOURCE` | 웹 빌드 | `chain`이면 lease_monitor를 읽고 거래를 보낸다. 없으면 데모 모드 |
| `NEXT_PUBLIC_LEASE_ASSET` | 웹 빌드 | 리스 자산 주소(`anchor migrate` 출력의 `leaseAsset`). chain일 때 필요 |
| `NEXT_PUBLIC_SOLANA_CLUSTER` `NEXT_PUBLIC_SOLANA_RPC_URL` | 웹 빌드 | `devnet`(기본)·`localnet`과 RPC 주소. 메인넷 주소는 거절한다 |
| `LEASE_INIT` `LEASE_USDC_MINT` `LEASE_INVESTORS` 외 `LEASE_*` | `anchor migrate` | 리스 만들기 옵션. `migrations/deploy.ts` 머리 주석 |
| `ANCHOR_WALLET` | 운영자 기계 | 운영자 입금 스크립트의 키파일 경로(`--keypair`가 없을 때) |
| `SITE_ADDRESS` `HTTP_PORT` `HTTPS_PORT` `POSTGRES_*` | compose | caddy 도메인·포트, DB 계정 |

발표자는 배포 화면에 배속 단추가 없으므로 `node --env-file=<토큰 파일> scripts/replay-speed.mjs 3600 --restart`로 조작한다.

</details>

## 3분 데모

순서·할 말·미리 준비할 상태는 [docs/DEMO.md](docs/DEMO.md).

1. **지도 투어**: 부산항 → 리스 선박 → ECA.
2. **청약**: 지갑 연결 → devnet USDC로 SBL 토큰 받기.
3. **ECA 진입**: 배가 규제해역에 들어가 「ECA 안 · 쉬는 중」이 되고 「배당 변화 없어요」 알림이 뜬다(게이지 ≠ 배당 기준).
4. **정상 입금**: 운영자가 리스료를 넣으면 100% 배당, 투자자가 받는다.
5. **지연 입금**: 다음 회차가 늦으면 70/30으로 나뉘고 Reserve 화면에 보관분이 보인다.
6. **회복**: 정상 입금이 이어지면 `release_reserve`로 보관분을 돌려준다.

## 자주 묻는 질문

- **DB증권이랑 겹치지 않나?** STO 구조화는 DB증권이 하고, 판매와 돈 보관은 라이선스가 있는 증권사 몫이다. 우리는 투자자 화면과 배당 규칙 도구(화이트라벨)다.
- **진짜 배 데이터인가?** 아니다. 지금 항적은 지도 항로를 보간한 예시이고, 화면에도 「예시 항적 · 실제 AIS 아님」이라고 쓴다. 서버는 AIS 녹화본도 재생할 수 있지만 실제 녹화본을 구하지 못했다.
- **게이지가 떨어지면 배당도 깎이나?** 아니다. 배당은 실제 입금 기준이고, 게이지는 알림이다.
- **왜 블록체인인가?** 유보·해제 규칙을 발행사가 임의로 바꿀 수 없고, 기록이 공개되며, 소액 배당을 자주 나눠도 된다.
- **법적으로 가능한가?** 국내는 2027년 2월 STO 법 시행 뒤 증권사를 통해서 가능하다. 지금 데모는 devnet 시뮬레이션이다.

## 라이선스

[MIT](LICENSE) · Copyright (c) 2026 Despell Inc.
