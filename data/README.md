# data

| 파일 | 내용 |
|---|---|
| `zones.geojson` | ECA 폴리곤 3곳(가정). 지금은 지도 프로토타입의 단순화한 사각형을 옮긴 것이라, 실제 규정·경계로 바꿔야 한다. 서버가 `/api/zones`로 그대로 낸다. |
| `ais-replay/` | AIS 리플레이(형식은 `ais-replay/README.md`). 샘플 2척만 커밋한다. 녹화본 커밋 여부는 aisstream 약관 확인 뒤 정한다. |
| `fuel-spread.csv` | VLSFO−HSFO 가격차. 아직 없음. 지금은 `apps/server/src/config.ts`의 고정값($120/t). |
