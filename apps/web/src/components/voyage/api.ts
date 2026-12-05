// 지도가 부르는 서버 주소. 기본은 같은 출처의 /api(docker에서는 caddy, 로컬 dev에서는 next rewrites가 서버로 넘긴다).
// 경로를 바꾸려면 빌드할 때 NEXT_PUBLIC_API_BASE=/다른/경로 처럼 준다(빌드 때 값이 묶인다).
// 다른 출처(https://host/api)도 받지만, 지금 서버는 CORS를 열지 않아 REST가 막힌다. 같은 출처로 넘기는 것이 기본이다.
const BASE = (process.env.NEXT_PUBLIC_API_BASE || "/api").replace(/\/+$/, "");

/**
 * 배속 단추를 보일까. 리플레이 배속은 서버 전체에 걸리고 토큰이 있어야 바뀐다(POST /api/replay).
 * 배포 빌드는 기본으로 감추고 일시정지만 남긴다(발표자는 scripts/replay-speed.mjs로 바꾼다).
 * 로컬 dev는 기본으로 보인다. NEXT_PUBLIC_REPLAY_CONTROLS=1|0으로 바꿀 수 있다.
 */
export const REPLAY_CONTROLS = process.env.NEXT_PUBLIC_REPLAY_CONTROLS
  ? process.env.NEXT_PUBLIC_REPLAY_CONTROLS === "1"
  : process.env.NODE_ENV !== "production";

/** REST 경로. p는 "/ships"처럼 /로 시작한다 */
export const apiUrl = (p: string) => BASE + p;

/** WS /api/ws 주소. 상대 경로면 지금 페이지의 호스트로, http(s)는 ws(s)로 바꾼다 */
export function wsUrl(): string {
  const u = new URL(BASE + "/ws", location.href);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.href;
}

export async function getJson<T>(p: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(apiUrl(p), { cache: "no-store", signal });
  if (!r.ok) throw new Error(`${p} ${r.status}`);
  return (await r.json()) as T;
}
