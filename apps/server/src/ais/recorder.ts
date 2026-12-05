// aisstream.io 녹화기. 받은 PositionReport를 리플레이 형식(NDJSON)으로 파일에 붙여 쓴다.
//   AISSTREAM_API_KEY=… node dist/ais/recorder.js [출력 파일] [--minutes N]
// 키가 없으면 안내만 하고 0으로 끝난다. 키 값은 레포·로그에 남기지 않는다.
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { dataPath } from "../paths.js";
import { SHIPS } from "../config.js";
import { AISSTREAM_KEY_ENV, AISSTREAM_URL, DEFAULT_BOXES, buildSubscription, positionReportToFix } from "./aisstream.js";
import { formatFix } from "./replay-file.js";

export const NO_KEY_MESSAGE = [
  `${AISSTREAM_KEY_ENV}가 없어 녹화하지 않고 끝냅니다.`,
  "  1) https://aisstream.io 에서 키를 받습니다(가입·약관 확인은 사람 몫).",
  `  2) ${AISSTREAM_KEY_ENV}=<키> pnpm -C apps/server record [출력 파일] [--minutes N]`,
  "  키가 없어도 서버는 data/ais-replay/sample.ndjson 리플레이로 돕니다.",
  "  참고: aisstream.io는 2026-12-31(UTC)에 종료된다고 공지했습니다.",
].join("\n");

export interface RecorderArgs {
  out: string;
  minutes: number | null;
  /** 설정의 가짜 MMSI가 아니라 실제 리스 선박 MMSI로 거를 때. 비우면 해역 전체 */
  mmsi: string[];
}

export function parseArgs(argv: string[]): RecorderArgs {
  let out: string | null = null;
  let minutes: number | null = null;
  let mmsi: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--minutes") minutes = Number(argv[++i]);
    else if (a === "--mmsi") mmsi = (argv[++i] ?? "").split(",").filter(Boolean);
    else out = a;
  }
  if (minutes !== null && !(minutes > 0)) throw new Error("--minutes는 0보다 커야 한다");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return { out: out ?? dataPath("ais-replay", `recorded-${stamp}.ndjson`), minutes, mmsi };
}

export async function main(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const key = env[AISSTREAM_KEY_ENV]?.trim();
  if (!key) {
    console.log(NO_KEY_MESSAGE);
    return 0;
  }
  const args = parseArgs(argv);
  mkdirSync(path.dirname(args.out), { recursive: true });
  console.log(`녹화 시작 → ${args.out}${args.minutes ? ` (${args.minutes}분)` : " (Ctrl+C로 멈춤)"}`);
  if (!args.mmsi.length) console.log(`MMSI 거르기 없음. 설정 선박(${SHIPS.map((s) => s.mmsi).join(",")})은 가짜 번호라 거르지 않는다.`);

  return await new Promise<number>((resolve) => {
    let count = 0;
    const ws = new WebSocket(AISSTREAM_URL);
    ws.binaryType = "arraybuffer";
    const stop = (code: number) => {
      clearTimeout(timer);
      ws.close();
      console.log(`녹화 끝: ${count}줄`);
      resolve(code);
    };
    const timer = args.minutes ? setTimeout(() => stop(0), args.minutes * 60_000) : undefined;
    process.once("SIGINT", () => stop(0));
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify(buildSubscription(key, DEFAULT_BOXES, args.mmsi)));
    });
    ws.addEventListener("message", (ev) => {
      const text = typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data as ArrayBuffer);
      let msg: unknown;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      const err = (msg as { error?: unknown }).error;
      if (err) {
        console.error(`aisstream 오류: ${String(err)}`);
        return stop(1);
      }
      const fix = positionReportToFix(msg, new Date());
      if (!fix) return;
      appendFileSync(args.out, formatFix(fix) + "\n");
      if (++count % 100 === 0) console.log(`${count}줄`);
    });
    ws.addEventListener("error", () => console.error("aisstream 연결 오류"));
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      resolve(count > 0 ? 0 : 1);
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2));
}
