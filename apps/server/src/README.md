# server 모듈 자리

한 프로세스 안에 아래 모듈을 둔다 (HANDOFF 7절).

| 폴더 | 할 일 | 이슈 |
|---|---|---|
| `ais/` | aisstream.io 웹소켓 수집, 녹화 리플레이 | AIS·서버 작업 |
| `zones/` | `data/zones.geojson`으로 ECA 안/밖 판정 | AIS·서버 작업 |
| `coverage/` | 일별 h_d와 경제성 계산 (`@busan-voyage/shared`의 `coverage()`) | 서버 작업 |
| `oracle/` | 운영자 키로 `deposit_lease_payment` 등 호출 | 온체인 연동 작업 |
| `jobs/` | 주기 작업(리플레이 진행, 일별 집계) | 서버 작업 |
| `api/` | REST/WS. 지금은 `/api/health`만 | DES-842 |

일별 항해·게이지 데이터는 PostGIS에 두고, 온체인에는 토큰·입금·분배·유보만 올린다.
