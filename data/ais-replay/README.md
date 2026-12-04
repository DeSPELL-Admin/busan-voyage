# ais-replay

AIS 위치 보고를 시각 순으로 적은 리플레이 파일. 서버가 메모리에 읽어 배속으로 재생한다.

## 형식 (NDJSON, 한 줄 = 위치 보고 하나)

```json
{"t":"2026-12-01T00:05:00.000Z","mmsi":"990000001","lat":35.03621,"lon":129.03966,"sog":18.2,"cog":199.7}
```

| 필드 | 형 | 뜻 |
|---|---|---|
| `t` | 문자열 | 보고 시각, ISO 8601 UTC |
| `mmsi` | 문자열 | 9자리 MMSI. 서버는 `apps/server/src/config.ts`의 선박 MMSI와 맞는 줄만 재생한다 |
| `lat` | 숫자 | 위도, -90~90 |
| `lon` | 숫자 | 경도, -180~180 |
| `sog` | 숫자 또는 `null` | 대지속력, 노트. 모르면 `null` |
| `cog` | 숫자 또는 `null` | 대지침로, 도(0~360). 모르면 `null` |

- 빈 줄과 `#`로 시작하는 줄은 건너뛴다. 줄 순서는 상관없다(서버가 선박별로 시각 순 정렬).
- 두 보고 사이 위치는 서버가 경위도 직선으로 보간한다. 마지막 보고 뒤에는 그 자리에 멈춘다(`arrived: true`).
- 리플레이 길이는 모든 선박의 첫 보고 ~ 마지막 보고다.

## 파일

| 파일 | 내용 |
|---|---|
| `sample.ndjson` | 샘플 2척. 지도 데모 항로(`apps/web/src/components/voyage/data.ts`)를 5분 간격으로 보간했다. 해운대 스타(부산→싱가포르, 18.2노트, 약 5.7일)·영도 파이오니어(부산→상하이, 15.4노트, 약 30시간). 둘 다 2026-12-01 00:00Z에 부산항 ECA 안에서 출발한다. 이름·MMSI(99로 시작)는 가짜다. |
| `recorded-*.ndjson` | 녹화기 출력. 커밋하지 않는다(`.gitignore`). aisstream 약관 확인 뒤 커밋 여부를 사람이 정한다. |

## 만들기

```sh
# 샘플 다시 만들기 (지도 항로가 바뀌었을 때)
pnpm -C apps/server make-sample

# aisstream 녹화 (키는 환경변수로만. 없으면 안내만 하고 끝난다)
pnpm -C apps/server build
AISSTREAM_API_KEY=<키> pnpm -C apps/server record [출력 파일] [--minutes N] [--mmsi 123456789,…]

# 녹화본으로 서버 돌리기
REPLAY_FILE=<녹화 파일> pnpm -C apps/server dev
```

녹화본의 MMSI가 설정 선박과 다르면 재생할 배가 없다. 실제 MMSI를 리스 선박으로 쓸지는 가정이라 `config.ts`에서 바꾼다.
aisstream.io는 2026-12-31(UTC)에 종료된다고 공지했다(2026-12-04 문서 확인).
