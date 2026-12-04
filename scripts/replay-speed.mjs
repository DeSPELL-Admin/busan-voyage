#!/usr/bin/env node
// 발표자용: 서버 AIS 리플레이의 배속을 바꾸거나 처음부터 다시 튼다(POST /api/replay).
// 배포 화면에는 배속 단추가 없다. 토큰은 서버와 같은 REPLAY_CONTROL_TOKEN을 환경변수로 넘긴다(값을 명령줄에 쓰지 않는다).
//
//   node --env-file=<토큰 파일> scripts/replay-speed.mjs 3600            # 1시간/초
//   node --env-file=<토큰 파일> scripts/replay-speed.mjs 600 --restart   # 10분/초로 처음부터
//   node scripts/replay-speed.mjs                                       # 지금 상태만 보기(토큰 없어도 됨)
//
// 서버 주소: REPLAY_API(기본 http://localhost:4000). 배포 사이트면 https://<도메인>. 경로 /api/replay는 붙여 준다.

const args = process.argv.slice(2);
const restart = args.includes("--restart");
const speedArg = args.find((a) => !a.startsWith("--"));
const base = (process.env.REPLAY_API || "http://localhost:4000").replace(/\/+$/, "");
const url = `${base}/api/replay`;

if (speedArg !== undefined && !(Number(speedArg) > 0)) {
  console.error(`배속은 0보다 큰 수여야 해요(예: 60, 600, 3600). 받은 값: ${speedArg}`);
  process.exit(2);
}

const body = {};
if (speedArg !== undefined) body.speed = Number(speedArg);
if (restart) body.restart = true;

const token = process.env.REPLAY_CONTROL_TOKEN;
const change = Object.keys(body).length > 0;
const res = await fetch(url, change
  ? { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }
  : {}).catch((e) => {
  console.error(`${url}에 닿지 못했어요(${e.cause?.code ?? e.message}). REPLAY_API를 확인하세요.`);
  process.exit(1);
});

if (res.status === 401 || res.status === 403) {
  console.error(`거절됨(${res.status}). REPLAY_CONTROL_TOKEN이 ${token ? "서버 값과 다르거나" : "없거나"} 서버가 이 기계를 믿지 않아요.`);
  process.exit(1);
}
if (!res.ok) {
  console.error(`실패(${res.status}): ${await res.text()}`);
  process.exit(1);
}
const s = await res.json();
console.log(`${change ? "바꿈" : "지금"} · 배속 ${s.speed}배 · 리플레이 시각 ${s.now} · ${s.start} ~ ${s.end}`);
