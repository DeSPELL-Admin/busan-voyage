# server 모듈 자리

한 프로세스 안에 아래 모듈을 둔다 (HANDOFF 7절).

| 자리 | 할 일 | 이슈 |
|---|---|---|
| `ais/` | 리플레이 파일 읽기(`replay-file.ts`), 리플레이 시계(`clock.ts`), aisstream 녹화기(`recorder.ts`), 샘플 만들기(`sample.ts`) | DES-869 |
| `zones/` | `data/zones.geojson`으로 ECA 안/밖 판정 | DES-869 |
| `coverage/` | 위치 → 경제성 게이지(`@busan-voyage/shared`의 `coverage()`). 지금은 순간값(ECA 안 0, 밖 종일 가동) | DES-869 |
| `voyage.ts` | 리플레이 재생 → 선박별 지금 상태(위치·ECA·게이지). 메모리에서만 돈다 | DES-869 |
| `config.ts` | 리스 선박(가짜 이름·MMSI), 연료·가격차·리스료 고정값, 리플레이 설정 | DES-869 |
| `oracle/` | 운영자 키로 `deposit_lease_payment` 등 호출 | 온체인 연동 작업 |
| `jobs/` | 주기 작업(일별 집계) | 서버 작업 |
| `api/` | REST/WS | DES-842, DES-869 |

## API

| 경로 | 응답(`@busan-voyage/shared`) |
|---|---|
| `GET /api/health` | `HealthResponse` |
| `GET /api/ships` | `ShipsResponse` — 리플레이 상태와 선박별 `ShipState`(`inEca`, `zoneId`, `coverage`, `band`) |
| `GET /api/ships/:id` | `ShipState` |
| `GET /api/ships/:id/track?range=past\|all` | `ShipTrackResponse` — 기본은 지나온 점, `all`은 리플레이 전체 |
| `GET /api/zones` | `ZonesResponse` (`data/zones.geojson` 그대로) |
| `GET /api/replay` | `ReplayStatus` |
| `POST /api/replay` `{ speed?, restart?, loop? }` | `ReplayStatus` — 배속 바꾸기, 처음부터 다시. 모든 접속자에게 걸리므로 `REPLAY_CONTROL_TOKEN`이 있으면 `Authorization: Bearer`가 맞아야 하고(틀리면 401), 없으면 `REPLAY_TRUST_LOOPBACK=1`일 때 루프백만 받고 그 밖은 403 |
| `WS /api/ws` | `WsServerMessage` — 접속하면 `snapshot`, 그 뒤 `REPLAY_TICK_MS`마다 `ships` |

리플레이·구역을 못 읽으면 `/api/health`만 살고 나머지는 503이다. 빈 환경변수는 없는 것으로 본다(compose가 빈 값을 넘긴다).

## 환경변수

| 이름 | 기본 | 뜻 |
|---|---|---|
| `REPLAY_FILE` | `data/ais-replay/sample.ndjson` | 재생할 리플레이 |
| `REPLAY_SPEED` | `60` | 배속(1초에 1분) |
| `REPLAY_LOOP` | `1` | `0`이면 끝에서 멈춤 |
| `REPLAY_TICK_MS` | `1000` | WS 갱신 간격 |
| `REPLAY_CONTROL_TOKEN` | 없음 | `POST /api/replay` 토큰. 배포에서 데모 조작이 필요할 때만 둔다. 값은 레포에 넣지 않는다 |
| `REPLAY_TRUST_LOOPBACK` | 꺼짐 | `1`이면 토큰 없이 루프백에서 `POST /api/replay`를 받는다. 로컬 개발용. 같은 기계의 역프록시 뒤에서는 켜지 않는다 |
| `DATA_DIR` | 레포 `data/` | 구역·리플레이 폴더. 서버 이미지는 `/app/data`(Dockerfile이 `data/`를 넣는다) |
| `AISSTREAM_API_KEY` | 없음 | 녹화기(`pnpm record`)만 쓴다. 서버는 쓰지 않는다 |

일별 항해·게이지 데이터를 PostGIS에 두는 일은 아직 하지 않았다. 온체인에는 토큰·입금·분배·유보만 올린다.
