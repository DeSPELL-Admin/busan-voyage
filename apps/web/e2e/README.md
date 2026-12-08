# 투자자 화면 기능 테스트 (DES-871)

Playwright와 시험 지갑(`test-wallet.ts`)으로 돈다. 시험 지갑은 페이지에 공개키만 올리고, 서명은 Node 쪽에서 한다.
키는 매번 새로 만들어 메모리에만 두며 파일로 쓰지 않는다. 로컬 validator와 devnet에서만 쓴다.

## 데모 모드 (`screens.spec.ts`)

체인 없이 화면, 지갑 연결, 청약 단추 조건, 알림 모달(입금 지연·ECA 진입)을 본다. 웹은 Playwright가 3101에 띄운다.

```bash
pnpm -C apps/web e2e
```

「지갑 없이 체험하기」(DES-975) 시험은 시험 지갑을 넣지 않고 체험 지갑으로 청약 → 배당 받기 → Reserve 해제·받기를 한다.
`E2E_SHOTS`가 있으면 `<desktop|phone>-trial-01-dividends-empty` ~ `-07-reserve-released`를 찍는다.

체인 모드에 그 단추와 체험 지갑이 없는지는 validator 없이 따로 본다(웹을 `NEXT_PUBLIC_LEASE_SOURCE=chain`으로 직접 띄운다. 3101을 비워 둔다).

```bash
E2E_MODE=chain pnpm -C apps/web e2e chain/trial-wallet-absent
```

## 체인 모드 (`chain/investor-flow.spec.ts`)

로컬 validator의 lease_monitor(DES-868)로 데모 2·4·5·6단계를 화면에서 끝까지 한다.

1. 청약
2. 정상 입금 뒤 배당 받기
3. 지연 입금 → 알림 모달과 Reserve
4. 정상 입금 2번 → 해제 → 받기
5. 미입금 회차

이 시험이 스스로 하는 일:

- 시험 USDC 민트와 리스를 만든다. 0회차 마감을 150일 전으로 두어, 지연 판정에 쓰는 선사 입금 시각을 기다리지 않고 적는다.
- 투자자를 등록한다.
- 그 리스 주소로 웹(`next dev -p 3101`)을 직접 띄운다.

운영자 입금은 `chain/localnet.ts`가 스크립트로 넣는다.

```bash
# 1) 프로그램 빌드(레포 루트): anchor build → target/deploy/lease_monitor.so
# 2) validator. 기본 validator와 겹치지 않게 8000·8899·9000을 피한다
solana-test-validator --reset --ledger <임시 폴더> \
  --rpc-port 8989 --gossip-port 8020 --faucet-port 9020 --dynamic-port-range 8100-8200 \
  --bpf-program mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d target/deploy/lease_monitor.so
# 3) 시험(3101에 다른 웹이 떠 있으면 먼저 끈다)
pnpm -r build   # packages/client/dist
E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 E2E_SHOTS=<스크린샷 폴더> pnpm -C apps/web e2e
```

- `E2E_MODE`로 묶음을 고른다(시험 파일 안에서 건너뛰지 않는다). 체인 모드는 `chain` 프로젝트로 한 번 돌고, 장면마다 1280px과 390px을 함께 찍는다.
- `localnet.ts`는 RPC가 127.0.0.1·localhost가 아니거나 메인넷 제네시스면 멈춘다.
- AIS 재생 서버(DES-869)는 띄우지 않고 `/api/ships`를 흉내 낸다.

## 운영자 화면 (`chain/operator-flow.spec.ts`, DES-888)

운영자 창(`/operator`)과 투자자 창(`/reserve`)을 따로 된 브라우저 맥락으로 나란히 열고, 운영자가 화면 단추로 정상 → 지연 → 미입금을 기록하면
투자자 창의 회차표·알림 모달·Reserve가 따라 바뀌는지 본다. 운영자가 아닌 지갑으로 열면 세 단추가 꺼지고 까닭이 보이는지, 390px에서 가로 스크롤이 없는지도 본다.
운영자 키는 `localnet.ts`가 메모리에서 만든 시험 키이고, 시험 지갑이 그 키로 서명한다.

```bash
E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 E2E_SHOTS=<스크린샷 폴더> pnpm -C apps/web e2e chain/operator-flow
```

`E2E_SHOTS`가 있으면 `operator-00-before` ~ `operator-03-missed`(두 창 나란히), `operator-04-phone`(390px), `operator-05-not-operator`를 찍는다.

## 리스 선박과 지도 배 잇기 (`chain/vessel-label.spec.ts`, DES-935)

리스를 두 번 만든다: 지도 목록의 IMO(9800002, 영도 파이오니어)와 목록에 없는 IMO(9876543, devnet 리스 1·2와 같은 값).
앞은 청약 화면이 그 배로 이어지고 ECA 알림도 그 배를 가리키는지, 뒤는 다른 배로 가지 않고 체인의 이름·IMO와 「지도에 없는 선박」이 보이며
ECA 알림이 뜨지 않는지 본다. 경우마다 웹을 다시 띄운다.

```bash
E2E_MODE=chain E2E_RPC=http://127.0.0.1:8989 E2E_SHOTS=<스크린샷 폴더> pnpm -C apps/web e2e chain/vessel-label
```

`E2E_SHOTS`가 있으면 1440px 밝은 화면으로 `vessel-listed-eca-alert`·`vessel-listed-page`·`vessel-unlisted-page`를 찍는다.

## 웹을 체인에 붙이는 환경변수

| 이름 | 값 |
| --- | --- |
| `NEXT_PUBLIC_LEASE_SOURCE` | `chain`이면 lease_monitor. 없으면 데모(거래를 보내지 않음) |
| `NEXT_PUBLIC_LEASE_ASSET` | 리스 자산 주소(`anchor migrate` 출력의 leaseAsset) |
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `devnet`(기본) 또는 `localnet` |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | 비우면 망 기본값. 메인넷 주소는 거절한다 |

`NEXT_PUBLIC_` 값은 웹을 띄우거나 빌드할 때 번들에 박힌다.
