# scripts

운영 콘솔 대신 쓰는 입금·배분 스크립트, 데이터 준비 스크립트를 둔다.

- `operator-deposit.mjs`: 운영자용. 리스료 한 회차를 정상·지연·미입금으로 기록한다(데모 4~6단계). devnet과 로컬 validator만 받고, 키는 키파일 경로로만 받는다. 예: `pnpm deposit late --lease <leaseAsset> --url devnet --dry-run`. 자세한 쓰는 법은 README 「7. 운영자 입금」, 시험은 `pnpm test:scripts`
- `replay-speed.mjs`: 발표자용. AIS 리플레이 배속을 바꾸거나 처음부터 다시 튼다(배포 화면에는 배속 단추가 없다). 토큰은 `REPLAY_CONTROL_TOKEN`, 서버 주소는 `REPLAY_API`(기본 `http://localhost:4000`). 예: `node --env-file=<토큰 파일> scripts/replay-speed.mjs 3600 --restart`
