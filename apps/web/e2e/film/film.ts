// 데모 영상 자동 녹화(DES-946). devnet에 새 리스를 만들고, 실제 AIS 재생 서버와 production 빌드 웹을 띄운 뒤
// Playwright로 장면 ①~⑧을 녹화한다. 편집은 edit.mjs가 한다.
//
//   node apps/web/e2e/film/film.ts sample <출력 폴더>   # 장면 ①~②(리스 만들기·등록·청약)
//   node apps/web/e2e/film/film.ts full <출력 폴더>     # 장면 ①~⑧
//
// 돈과 키:
// - 새 운영자·투자자 키는 이 프로세스 메모리에만 있다. 파일·로그·화면에 비밀키를 내지 않는다(공개키만 찍는다).
// - 새 키에 넣는 SOL은 `solana transfer` CLI가 CLI 기본 키로 보낸다. 이 스크립트는 그 키 파일을 읽지 않는다.
// - 끝나면(실패해도) 새 키에 남은 SOL을 FILM_FUNDER(기본: CLI 기본 키 주소)로 되돌린다.
// - devnet 제네시스가 아니면 아무것도 보내지 않고 멈춘다.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchLeaseAsset, initLeaseAssetIx, LEASE_MONITOR_PROGRAM_ID, registerInvestorIx } from "@busan-voyage/client";
import { type Browser, type BrowserContext, chromium, type Locator, type Page } from "@playwright/test";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { installTestWallet, TEST_WALLET_NAME } from "../test-wallet.ts";

const MODE = process.argv[2];
/** 1이면 SOL을 보내지 않는다: 서버·웹·녹화만 시험하고 장면 ①에서 멈춘다 */
const DRY = process.env.FILM_DRY === "1";
const OUT = process.argv[3];
if ((MODE !== "sample" && MODE !== "full") || !OUT) {
  console.error("사용법: node apps/web/e2e/film/film.ts <sample|full> <출력 폴더>");
  process.exit(2);
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../../..");
const WEB_DIR = path.join(REPO, "apps/web");
const RPC = "https://api.devnet.solana.com";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const SOLANA_BIN = process.env.SOLANA_BIN ?? "solana";
const DAY = 86_400;
const USDC = 1_000_000n;
/** 새 키에 넣는 SOL. 남은 것은 끝에 되돌린다 */
const FUND = { operator: 0.08, investor: 0.02 };
// 화면은 1280×720(CSS)로 그리고 1.5배 픽셀로 녹화한다: 결과는 1920×1080이고 글자가 1920폭보다 커서 읽기 쉽다
const SCALE = 1.5;
const FULL = { w: 1280, h: 720 };
const HALF = { w: 640, h: 720 };

mkdirSync(OUT, { recursive: true });
const startedAt = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── 장부: 장면 시각, 거래 ─────────────────────────────
interface Clip {
  name: string;
  file?: string;
  /** 녹화가 시작된 시각(epoch ms) */
  t0: number;
  size: { w: number; h: number };
}
const run = {
  mode: MODE,
  startedAt: new Date(startedAt).toISOString(),
  operator: "",
  investor: "",
  usdcMint: "",
  leaseAsset: "",
  funder: "",
  funderBefore: 0,
  funderAfter: 0,
  txs: [] as { what: string; by: string; sig?: string }[],
  clips: [] as Clip[],
  /** epoch ms. 편집은 클립 t0을 빼서 쓴다 */
  marks: {} as Record<string, number>,
  returned: [] as { from: string; sol: number; sig?: string }[],
  error: null as string | null,
};
const mark = (k: string) => {
  run.marks[k] = Date.now();
  log("mark", k);
};
const tx = (what: string, by: string, sig?: string) => run.txs.push({ what, by, sig });
const save = () => writeFileSync(path.join(OUT, "run.json"), JSON.stringify(run, null, 2));

// ── 프로세스 ─────────────────────────────
const procs: ChildProcess[] = [];
function startProc(name: string, cmd: string, args: string[], env: Record<string, string>, cwd = REPO): ChildProcess {
  const logFile = path.join(OUT, `${name}.log`);
  const p = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", openSync(logFile, "w"), openSync(logFile, "a")], env: { ...process.env, ...env } });
  procs.push(p);
  log(`${name} 띄움 pid ${p.pid}`);
  return p;
}
function killAll() {
  for (const p of procs) {
    if (p.pid && p.exitCode === null) {
      try {
        process.kill(-p.pid, "SIGTERM");
      } catch {
        // 이미 끝났다
      }
    }
  }
}
async function freePort(from: number, to: number, skip: number[] = []): Promise<number> {
  for (let p = from; p <= to; p++) {
    if (skip.includes(p)) continue;
    const ok = await new Promise<boolean>((res) => {
      const s = net.createServer().once("error", () => res(false)).once("listening", () => s.close(() => res(true)));
      s.listen(p, "127.0.0.1");
    });
    if (ok) return p;
  }
  throw new Error(`빈 포트가 없다: ${from}~${to}`);
}
async function waitHttp(url: string, ms: number) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // 아직
    }
    await sleep(500);
  }
  throw new Error(`${url}이 ${ms / 1000}초 안에 뜨지 않았다`);
}

/** production 빌드는 /api를 넘기지 않는다(docker에서는 caddy 몫). 같은 출처를 위해 /api는 서버로, 나머지는 next로 넘긴다 */
function startProxy(port: number, webPort: number, apiPort: number): Promise<http.Server> {
  const target = (url = "") => (url.startsWith("/api") ? apiPort : webPort);
  const server = http.createServer((req, res) => {
    const fail = () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    };
    const up = http.request({ host: "127.0.0.1", port: target(req.url), path: req.url, method: req.method, headers: req.headers }, (r) => {
      r.on("error", fail);
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on("error", fail);
    req.on("error", () => up.destroy());
    res.on("error", () => up.destroy());
    req.pipe(up);
  });
  server.on("upgrade", (req, socket, head) => {
    const up = net.connect(target(req.url), "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      up.write(lines.join("\r\n") + "\r\n\r\n");
      if (head?.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  server.on("clientError", (_e, socket) => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      server.on("error", (e) => log(`프록시 오류: ${e.message}`));
      resolve(server);
    });
  });
}

// ── 체인 ─────────────────────────────
function cli(args: string[]): string {
  const r = spawnSync(SOLANA_BIN, args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`solana ${args[0]} 실패: ${r.stderr.trim()}`);
  return r.stdout.trim();
}
async function fundFromCli(to: PublicKey, sol: number, what: string) {
  const out = cli(["transfer", "-u", "devnet", "--allow-unfunded-recipient", to.toBase58(), String(sol), "--output", "json"]);
  const sig = (JSON.parse(out) as { signature?: string }).signature;
  tx(`SOL ${sol} → ${what}`, "CLI 기본 키", sig);
  log(`SOL ${sol} → ${what} ${to.toBase58()}`);
}
// 공개 devnet RPC는 같은 호출이 몰리면 429로 거절한다. 거래는 서명해 둔 같은 바이트를 다시 보내므로(서명이 같다) 몇 번 보내도 한 번만 실행된다
const is429 = (e: unknown) => /429|Too Many Requests/i.test(String((e as Error)?.message ?? e));
async function retry<T>(what: string, fn: () => Promise<T>, tries = 8): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!is429(e) || i >= tries) throw e;
      log(`  ${what}: 429, ${i * 2}초 뒤 다시`);
      await sleep(i * 2000);
    }
  }
}
/** 서명 → 보내기 → 확정까지 직접 기다린다(sendAndConfirmTransaction은 429에 약하고, 진 쪽 promise가 처리되지 않은 거절로 남는다) */
async function send(conn: Connection, what: string, ixs: TransactionInstruction[], signers: Keypair[]): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await retry(what, () => conn.getLatestBlockhash("confirmed"));
  const t = new Transaction({ feePayer: signers[0].publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  t.sign(...signers);
  const raw = t.serialize();
  const sig = await retry(what, () => conn.sendRawTransaction(raw, { skipPreflight: true }));
  for (let i = 1; i <= 60; i++) {
    await sleep(1500);
    const v = (await retry(what, () => conn.getSignatureStatus(sig)).catch(() => null))?.value;
    if (v?.err) throw new Error(`${what} 실패: ${JSON.stringify(v.err)}`);
    if (v?.confirmationStatus === "confirmed" || v?.confirmationStatus === "finalized") return sig;
    if (i % 10 === 0) await retry(what, () => conn.sendRawTransaction(raw, { skipPreflight: true })).catch(() => {});
  }
  throw new Error(`${what}: 확정을 기다리다 시간 초과(${sig})`);
}
async function returnSol(conn: Connection, from: Keypair, to: PublicKey, what: string) {
  const bal = await retry("잔액", () => conn.getBalance(from.publicKey, "confirmed"));
  const lamports = bal - 5_000;
  if (lamports <= 0) return;
  try {
    const sig = await send(conn, `남은 SOL 되돌리기(${what})`, [SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports })], [from]);
    tx(`남은 SOL 되돌리기(${what})`, what, sig);
    run.returned.push({ from: what, sol: lamports / LAMPORTS_PER_SOL, sig });
    log(`되돌림 ${what} ${(lamports / LAMPORTS_PER_SOL).toFixed(6)} SOL`);
  } catch (e) {
    run.returned.push({ from: what, sol: 0 });
    log(`되돌리기 실패(${what}): ${(e as Error).message}`);
  }
}

// ── 화면 ─────────────────────────────
/** 클릭 위치가 보이게 작은 점을 그린다(앱 코드는 바꾸지 않는다) */
const CURSOR_SCRIPT = () => {
  const add = () => {
    if (document.getElementById("__film_cursor")) return;
    const d = document.createElement("div");
    d.id = "__film_cursor";
    d.style.cssText =
      "position:fixed;left:-40px;top:-40px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(255,201,60,.9);border:2px solid #2E3A59;box-shadow:0 0 0 4px rgba(255,201,60,.25);pointer-events:none;z-index:2147483647;transition:transform .12s";
    document.documentElement.appendChild(d);
    document.addEventListener("mousemove", (e) => {
      d.style.left = e.clientX + "px";
      d.style.top = e.clientY + "px";
    }, true);
    document.addEventListener("mousedown", () => (d.style.transform = "scale(.65)"), true);
    document.addEventListener("mouseup", () => (d.style.transform = ""), true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add);
  else add();
};
const HIDE_DEV = "nextjs-portal{display:none!important}";

const mouse = new WeakMap<Page, { x: number; y: number }>();
async function moveTo(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  if (!b) throw new Error("요소가 안 보인다");
  const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const from = mouse.get(page) ?? { x: page.viewportSize()!.width / 2, y: page.viewportSize()!.height * 0.6 };
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  await page.mouse.move(to.x, to.y, { steps: Math.max(8, Math.min(40, Math.round(dist / 25))) });
  mouse.set(page, to);
}
/** 사람처럼: 가서, 잠깐 멈췄다가, 누르고, 0.6초 쉰다 */
async function click(page: Page, loc: Locator, pause = 600) {
  await loc.waitFor({ state: "visible", timeout: 60_000 });
  await moveTo(page, loc);
  await sleep(350);
  await loc.click();
  await sleep(pause);
}
async function typeSlow(page: Page, loc: Locator, text: string) {
  await click(page, loc, 300);
  await loc.fill("");
  await loc.pressSequentially(text, { delay: 180 });
  await sleep(600);
}

/**
 * 브라우저(앱·Explorer)가 공개 devnet RPC에 보내는 HTTP 요청이 429로 거절되면, 화면에 오류가 뜨기 전에 잠깐 기다렸다 같은 요청을 다시 보낸다.
 * 거래 보내기도 서명된 같은 바이트라 다시 보내도 한 번만 실행된다. 웹소켓은 건드리지 않는다
 */
async function retryRpcInBrowser(ctx: BrowserContext) {
  await ctx.route(/^https:\/\/api\.devnet\.solana\.com(\/.*)?$/, async (route) => {
    for (let i = 1; ; i++) {
      const r = await route.fetch().catch(() => null);
      const limited = !r || r.status() === 429 || /"code"\s*:\s*429/.test(await r.text().catch(() => ""));
      if (!limited) return route.fulfill({ response: r });
      if (i >= 10) return r ? route.fulfill({ response: r }) : route.abort();
      await sleep(500 * i);
    }
  });
}
async function openClip(browser: Browser, name: string, size: { w: number; h: number }, opts: { wallet?: Keypair; storageState?: Awaited<ReturnType<BrowserContext["storageState"]>>; tutorialSeen?: boolean } = {}) {
  const dir = path.join(OUT, "raw", name);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: size.w, height: size.h },
    deviceScaleFactor: SCALE,
    recordVideo: { dir, size: { width: size.w * SCALE, height: size.h * SCALE } },
    storageState: opts.storageState,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    colorScheme: "light", // 앱은 시스템 테마를 따른다. 영상은 밝은 테마로 찍는다
  });
  await retryRpcInBrowser(ctx);
  const page = await ctx.newPage();
  const clip: Clip = { name, t0: Date.now(), size };
  run.clips.push(clip);
  await page.addInitScript(CURSOR_SCRIPT);
  if (opts.tutorialSeen) await page.addInitScript(() => window.localStorage.setItem("bv.tutorial.seen", "1"));
  if (opts.wallet) await installTestWallet(page, opts.wallet);
  page.on("pageerror", (e) => log(`[${name}] pageerror ${e.message}`));
  return { ctx, page, clip };
}
async function closeClip(c: { ctx: BrowserContext; page: Page; clip: Clip }) {
  const v = c.page.video();
  await c.ctx.close();
  if (v) c.clip.file = await v.path();
  save();
}
async function hideDev(page: Page) {
  await page.addStyleTag({ content: HIDE_DEV }).catch(() => {});
}
async function connectIfNeeded(page: Page) {
  if (await page.locator(".wal").first().isVisible().catch(() => false)) return;
  const btn = page.getByRole("button", { name: "지갑 연결" }).first();
  await click(page, btn, 500);
  await click(page, page.getByRole("button", { name: new RegExp(TEST_WALLET_NAME) }), 500);
  await page.locator(".wal").first().waitFor({ timeout: 30_000 });
}

// ── 본 실행 ─────────────────────────────
const conn = new Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true });
const operator = Keypair.generate();
const investor = Keypair.generate();
let proxy: http.Server | null = null;
let funded = false;
let serverPort = 0;

async function replaySpeed(speed: number, restart = false) {
  const args = [path.join(REPO, "scripts/replay-speed.mjs"), String(speed), ...(restart ? ["--restart"] : [])];
  const r = spawnSync(process.execPath, args, { encoding: "utf8", env: { ...process.env, REPLAY_API: `http://localhost:${serverPort}`, REPLAY_CONTROL_TOKEN: "" } });
  if (r.status !== 0) throw new Error(`replay-speed 실패: ${r.stderr.trim()}`);
  log(r.stdout.trim());
}
async function shipB(): Promise<{ inEca: boolean; zoneName: string | null }> {
  const j = (await (await fetch(`http://localhost:${serverPort}/api/ships`)).json()) as { ships: { id: string; inEca: boolean; zoneName: string | null }[] };
  return j.ships.find((s) => s.id === "B")!;
}

async function main() {
  // 0) 망 확인
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("devnet이 아니다. 멈춘다.");
  const prog = await conn.getAccountInfo(LEASE_MONITOR_PROGRAM_ID);
  if (!prog?.executable) throw new Error("devnet에 lease_monitor가 없다");
  const funder = new PublicKey(process.env.FILM_FUNDER ?? cli(["address"]));
  if (cli(["address"]) !== funder.toBase58()) throw new Error("CLI 기본 키가 FILM_FUNDER와 다르다");
  run.funder = funder.toBase58();
  run.funderBefore = (await conn.getBalance(funder, "confirmed")) / LAMPORTS_PER_SOL;
  run.operator = operator.publicKey.toBase58();
  run.investor = investor.publicKey.toBase58();
  log(`운영자(새 키) ${run.operator} · 투자자(새 키) ${run.investor} · 보내는 쪽 ${run.funder} ${run.funderBefore} SOL`);
  save();

  // 1) 리스 주소를 먼저 정한다(웹 빌드에 들어간다). SOL은 서버·웹이 다 뜬 뒤에 보낸다(띄우다 실패하면 돈이 들지 않게)
  const mintKp = Keypair.generate();
  const usdcMint = mintKp.publicKey;
  const proceeds = getAssociatedTokenAddressSync(usdcMint, operator.publicKey);
  const now = Math.floor(Date.now() / 1000);
  const { ix: initIx, leaseAsset } = initLeaseAssetIx({
    authority: operator.publicKey,
    leaseId: BigInt(now),
    usdcMint,
    proceedsAccount: proceeds,
    params: {
      vesselName: "Yeongdo Pioneer",
      vesselImo: 9_800_002,
      unitPrice: 1n * USDC,
      maxSupply: 100_000n,
      // 마감을 과거에 두면 정상·지연을 기다림 없이 기록할 수 있다(지연 판정은 선사 입금 시각으로 한다)
      firstDueTs: Math.floor((now - 150 * DAY) / DAY) * DAY,
      periodSecs: 30 * DAY,
      totalRounds: 6,
    },
  });
  run.usdcMint = usdcMint.toBase58();
  run.leaseAsset = leaseAsset.toBase58();
  log(`리스(만들 주소) ${run.leaseAsset}`);
  save();

  // 2) 서버·웹
  serverPort = await freePort(4020, 4029);
  startProc("server", process.execPath, [path.join(REPO, "apps/server/dist/index.js")], { PORT: String(serverPort), REPLAY_TRUST_LOOPBACK: "1", REPLAY_SPEED: "30", REPLAY_CONTROL_TOKEN: "" });
  await waitHttp(`http://127.0.0.1:${serverPort}/api/health`, 30_000);
  const env = {
    NEXT_PUBLIC_SOLANA_CLUSTER: "devnet",
    NEXT_PUBLIC_LEASE_SOURCE: "chain",
    NEXT_PUBLIC_LEASE_ASSET: run.leaseAsset,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  log("웹 빌드");
  const b = spawnSync(path.join(WEB_DIR, "node_modules/.bin/next"), ["build"], { cwd: WEB_DIR, env: { ...process.env, ...env }, encoding: "utf8" });
  writeFileSync(path.join(OUT, "web-build.log"), b.stdout + b.stderr);
  if (b.status !== 0) throw new Error("웹 빌드 실패(web-build.log)");
  const webPort = await freePort(3120, 3129);
  const innerPort = await freePort(3120, 3129, [webPort]);
  startProc("web", path.join(WEB_DIR, "node_modules/.bin/next"), ["start", "-p", String(innerPort)], env, WEB_DIR);
  await waitHttp(`http://127.0.0.1:${innerPort}/subscribe`, 60_000);
  proxy = await startProxy(webPort, innerPort, serverPort);
  const BASE = `http://localhost:${webPort}`;
  await waitHttp(`http://127.0.0.1:${webPort}/api/health`, 10_000);
  log(`웹 ${BASE} (next ${innerPort}) · 서버 ${serverPort}`);

  // 3) SOL 넣기와 리스 차리기(FILM_DRY=1이면 보내지 않고 장면 ①만 찍는다)
  if (!DRY) {
    funded = true;
    await fundFromCli(operator.publicKey, FUND.operator, "운영자");
    await fundFromCli(investor.publicKey, FUND.investor, "투자자");
    // 거래 2개로 줄인다: (1) 시험 USDC 민트 + 두 USDC 계좌 + 투자자에게 3,000 찍기, (2) 리스 만들기 + 투자자 등록
    const opUsdc = getAssociatedTokenAddressSync(usdcMint, operator.publicKey);
    const invUsdc = getAssociatedTokenAddressSync(usdcMint, investor.publicKey);
    const mintRent = await retry("민트 임대료", () => getMinimumBalanceForRentExemptMint(conn));
    tx("시험 USDC 민트 · USDC 계좌 2개 · 투자자에게 3,000 찍기", "운영자", await send(conn, "시험 USDC 준비", [
      SystemProgram.createAccount({ fromPubkey: operator.publicKey, newAccountPubkey: usdcMint, space: MINT_SIZE, lamports: mintRent, programId: TOKEN_PROGRAM_ID }),
      createInitializeMint2Instruction(usdcMint, 6, operator.publicKey, null),
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, opUsdc, operator.publicKey, usdcMint),
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, invUsdc, investor.publicKey, usdcMint),
      createMintToInstruction(usdcMint, invUsdc, operator.publicKey, 3_000n * USDC),
    ], [operator, mintKp]));
    tx("init_lease_asset · register_investor", "운영자", await send(conn, "리스 만들기", [initIx, registerInvestorIx({ authority: operator.publicKey, leaseAsset, investor: investor.publicKey })], [operator]));
    if (!(await retry("리스 읽기", () => fetchLeaseAsset(conn, leaseAsset, "confirmed")))) throw new Error("리스를 읽지 못했다");
    log(`리스 만듦 ${run.leaseAsset}`);
    save();
  }

  const browser = await chromium.launch({
    // deviceScaleFactor만으로는 recordVideo가 CSS 크기(1280×720)로 찍힌다. 브라우저 배율을 같이 올려야 1920×1080 픽셀로 찍힌다
    args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=metal", `--force-device-scale-factor=${SCALE}`],
  });
  try {
    // ① 지갑 없이 지도: 두 배가 부산항을 떠난다
    const a = await openClip(browser, "s1-map", FULL, { tutorialSeen: true });
    await a.page.goto(`${BASE}/`);
    await hideDev(a.page);
    await a.page.locator('#fleetList .sc[data-id="B"]').waitFor({ timeout: 90_000 });
    // 첫 화면 투어가 저절로 뜬다. 2단계(부산항 확대)로 넘겨 카메라를 부산에 두고 투어는 닫는다(이 부분은 편집에서 잘라 낸다)
    await a.page.locator("#cap.on").waitFor({ timeout: 30_000 });
    await click(a.page, a.page.locator("#capN"), 3200);
    await click(a.page, a.page.locator("#capX"), 800);
    await a.page.mouse.move(1000, 600, { steps: 10 });
    await sleep(1500);
    mark("s1.start");
    await replaySpeed(3600, true);
    await sleep(9000);
    mark("s1.end");
    // 처음부터 다시 틀지 않는다: 지금(+9시간) 두 배는 부산항 ECA를 벗어나 공해에 있고, 장강 하구 ECA까지 30배속으로 약 30분 남는다
    await replaySpeed(30);
    await closeClip(a);
    if (DRY) return;

    // ② 청약 튜토리얼 → 지갑 연결 → 청약
    const inv = await openClip(browser, "s2-4-investor", FULL, { wallet: investor });
    const p = inv.page;
    await p.goto(`${BASE}/subscribe`);
    await hideDev(p);
    const next = p.getByRole("button", { name: "다음", exact: true });
    await next.waitFor({ timeout: 60_000 });
    await sleep(1500);
    mark("s2.tut.start");
    await sleep(3000);
    await click(p, next, 4000);
    await click(p, next, 4000);
    await click(p, p.getByRole("link", { name: "청약 보러 가기" }), 1000);
    mark("s2.tut.end");
    mark("s2.form.start");
    await connectIfNeeded(p);
    await p.getByText("체인에서 읽는 중…").waitFor({ state: "detached", timeout: 60_000 }).catch(() => {});
    await sleep(1500);
    await typeSlow(p, p.getByTestId("amount"), "4200000");
    // 받는 SBL 3,000개 계산이 보이게 잠깐 멈춘다
    await moveTo(p, p.getByText("받는 SBL").first());
    await sleep(2500);
    for (const i of [1, 2, 3]) await click(p, p.getByTestId(`risk-${i}`), 1300);
    mark("s2.risk.done");
    // 투자자가 보유자가 되기 전에 두 배가 부산항 ECA를 벗어나 있어야 한다(아니면 ECA 알림이 먼저 뜬다)
    while ((await shipB()).inEca) await sleep(2000);
    const pay = p.getByTestId("pay");
    await p.waitForFunction(() => !(document.querySelector('[data-testid="pay"]') as HTMLButtonElement | null)?.disabled, null, { timeout: 60_000 });
    mark("s2.pay.click");
    await click(p, pay, 0);
    await p.getByText("청약했어요!").waitFor({ timeout: 90_000 });
    tx("subscribe 3,000 SBL", "투자자(웹)");
    mark("s2.pay.done");
    await sleep(1200);
    await moveTo(p, p.getByRole("status").filter({ hasText: "체인에 기록됐어요" }).getByTestId("tx-link"));
    await sleep(6000);
    mark("s2.end");
    save();

    if (MODE === "full") {
      // ③ 지도에서 영도 파이오니어 → 초점 → 내 보유 3,000, 공해 게이지
      mark("s3.start");
      await click(p, p.getByRole("link", { name: "항해 지도" }), 1000);
      await hideDev(p);
      // 지도 투어는 이 영상에서 쓰지 않는다. 뜨면 바로 닫는다(편집에서 잘라 낸다)
      if (await p.locator("#cap.on").waitFor({ timeout: 15_000 }).then(() => true, () => false)) await click(p, p.locator("#capX"), 1500);
      mark("s3.ready");
      // 카드를 누르면 그 배로 날아가 따라간다(「이 배로 초점 맞추기」가 「이 배를 따라가는 중」으로 꺼진다). 꺼져 있으면 누르지 않는다
      await click(p, p.locator('#fleetList .sc[data-id="B"]'), 1500);
      const hold = p.getByTestId("ship-hold").locator(".big").filter({ hasText: "3,000 토큰" });
      await hold.waitFor({ timeout: 30_000 }).catch(() => log("내 보유 3,000이 안 보임"));
      const see = p.locator("#ship #see");
      if (await see.isEnabled().catch(() => false)) await click(p, see, 1500);
      // 말(약 16초)에 맞춰 게이지 → 내 보유 → 카드의 「내 보유 3,000」 순서로 천천히 짚는다
      await sleep(1500);
      const hover = async (loc: Locator, ms: number) => {
        if (await loc.waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false)) await moveTo(p, loc);
        await sleep(ms);
      };
      await hover(p.locator("#ship .gauge").first(), 5000);
      await hover(hold, 5000);
      await hover(p.locator('#fleetList .sc[data-id="B"]').getByTestId("fleet-hold").first(), 3000);
      mark("s3.end");

      // ④ 3600배속 → ECA 진입 토스트·알림 → 쉬는 중 → 60배속
      mark("s4.start");
      await replaySpeed(3600);
      const until = Date.now() + 120_000;
      while (!(await shipB()).inEca && Date.now() < until) await sleep(300);
      mark("s4.eca");
      const modal = p.getByTestId("alert-modal");
      await modal.waitFor({ timeout: 30_000 }).catch(() => log("ECA 알림 창이 안 뜸"));
      await replaySpeed(60);
      mark("s4.modal");
      await sleep(5000);
      if (await modal.isVisible().catch(() => false)) await click(p, modal.getByRole("button", { name: "알림 닫기" }), 500);
      await sleep(4000);
      mark("s4.end");
      const state = await inv.ctx.storageState();
      await closeClip(inv);

      // ⑤~⑦ 운영자 창 · 투자자 창(각 640폭, 녹화 960폭)
      const op = await openClip(browser, "s5-7-operator", HALF, { wallet: operator, tutorialSeen: true });
      const iv = await openClip(browser, "s5-7-investor", HALF, { wallet: investor, storageState: state, tutorialSeen: true });
      await Promise.all([op.page.goto(`${BASE}/operator`), iv.page.goto(`${BASE}/dividends`)]);
      await Promise.all([hideDev(op.page), hideDev(iv.page)]);
      await connectIfNeeded(op.page);
      await connectIfNeeded(iv.page);
      const O = op.page;
      const I = iv.page;
      // ECA 알림을 본 기록은 탭(sessionStorage)에만 남아서, 새 투자자 창에 ④의 ECA 알림이 다시 뜬다. ⑤ 전에 닫고, 다시 뜨면 또 닫는다
      // (⑥의 지연 입금 알림 창은 문구가 달라 건드리지 않는다)
      const ecaModal = I.getByTestId("alert-modal").filter({ hasText: "항로대로" });
      const closeEca = async () => {
        await ecaModal.getByRole("button", { name: "알림 닫기" }).click();
      };
      await I.addLocatorHandler(ecaModal, closeEca);
      if (await ecaModal.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
        await sleep(800);
        await closeEca();
        await sleep(800);
      }
      await O.getByTestId("op-who-status").filter({ hasText: "운영자예요" }).waitFor({ timeout: 60_000 });
      await sleep(2000);
      const record = async (kind: "normal" | "late", round: number) => {
        // 앞 회차를 기록한 뒤 화면이 체인을 다시 읽어 「N회차 기록」으로 바뀔 때까지 기다린다(먼저 누르면 앱이 「다음 회차가 바뀌었어요」로 막는다)
        const next = O.getByText(`${round}회차 기록`, { exact: true }).or(O.getByLabel(`${round}회차 기록 고르기`)).first();
        // 공개 RPC가 429로 막히면 화면이 체인을 다시 읽지 못하고 멈춰 있을 때가 있다. 45초 안에 안 바뀌면 새로고침한다
        if (!(await next.waitFor({ timeout: 45_000 }).then(() => true, () => false))) {
          log(`${round}회차 기록 단추가 안 보여 운영자 화면을 새로고침`);
          await O.reload();
          await hideDev(O);
          await connectIfNeeded(O);
          await next.waitFor({ timeout: 90_000 });
        }
        mark(`r${round}.ready`); // 이 앞의 대기(화면이 체인을 다시 읽기까지)는 편집에서 잘라 낸다
        await click(O, O.getByTestId(`op-tab-${kind}`), 500);
        await typeSlow(O, O.getByTestId("op-amount"), "30");
        await click(O, O.getByTestId(`op-record-${kind}`), 0);
        mark(`r${round}.click`); // 누른 뒤 서명이 확정되기까지(rN.click~rN.done)는 편집에서 잘라 낸다
        await O.getByTestId("op-done").filter({ hasText: `${round}회차` }).waitFor({ timeout: 90_000 });
        mark(`r${round}.done`);
        tx(`deposit_lease_payment ${round}회차 ${kind === "late" ? "지연" : "정상"} 30 USDC`, "운영자(웹)");
        save();
      };

      mark("s5.start");
      await record("normal", 1);
      mark("s5.deposited");
      const claimAll = I.getByTestId("claim-all");
      await claimAll.waitFor({ timeout: 60_000 });
      mark("s5.claim.ready"); // 투자자 화면이 체인을 다시 읽기까지의 대기는 편집에서 잘라 낸다
      await sleep(1000);
      mark("s5.claim.click");
      await click(I, claimAll, 0);
      await I.getByRole("status").filter({ hasText: "받았어요" }).first().waitFor({ timeout: 90_000 });
      tx("claim 30 USDC", "투자자(웹)");
      mark("s5.claimed");
      await sleep(3000);
      mark("s5.end");

      mark("s6.start");
      await record("late", 2);
      mark("s6.deposited");
      const notice = I.getByTestId("deposit-notice");
      await notice.waitFor({ timeout: 60_000 });
      mark("s6.notice"); // 투자자 화면이 체인을 다시 읽기까지의 대기는 편집에서 s6.deposited~s6.notice 사이를 잘라 낸다
      await sleep(2000);
      await click(I, notice.getByRole("button", { name: "자세히" }), 4500);
      mark("s6.modal");
      await click(I, I.getByTestId("alert-modal").getByRole("link", { name: "Reserve 보기" }), 1000);
      await I.getByTestId("reserve-held").filter({ hasText: "9 USDC" }).waitFor({ timeout: 60_000 }).catch(() => log("Reserve 9 USDC가 안 보임"));
      await moveTo(I, I.getByTestId("reserve-held"));
      await sleep(4000);
      mark("s6.end");

      mark("s7.start");
      await record("normal", 3);
      mark("s7.dep3");
      await record("normal", 4);
      mark("s7.dep4");
      const release = I.getByTestId("release");
      await release.waitFor({ timeout: 60_000 });
      mark("s7.release.ready");
      await sleep(1500);
      mark("s7.release.click");
      await click(I, release, 0);
      await I.getByRole("status").filter({ hasText: "보관분이 풀렸어요" }).first().waitFor({ timeout: 90_000 });
      tx("release_reserve", "투자자(웹)");
      mark("s7.released");
      await sleep(2500);
      const rc = I.getByTestId("reserve-claim");
      await rc.waitFor({ timeout: 60_000 });
      mark("s7.claim.click");
      await click(I, rc, 0);
      await I.getByRole("status").filter({ hasText: "받았어요" }).first().waitFor({ timeout: 90_000 });
      tx("claim(밀린 배당 + 풀린 몫)", "투자자(웹)");
      mark("s7.claimed");
      await sleep(3500);
      mark("s7.end");
      await closeClip(op);
      await closeClip(iv);

      // ⑧ Solana Explorer(devnet) 리스 계정: 읽기만
      const ex = await openClip(browser, "s8-explorer", FULL);
      await ex.page.goto(`https://explorer.solana.com/address/${run.leaseAsset}?cluster=devnet`, { waitUntil: "domcontentloaded" });
      await sleep(8000);
      mark("s8.start");
      await ex.page.mouse.move(640, 360);
      await sleep(1500);
      await ex.page.mouse.wheel(0, 340);
      await sleep(5000);
      await ex.page.mouse.wheel(0, 270);
      await sleep(5000);
      mark("s8.end");
      await closeClip(ex);
    } else {
      await closeClip(inv);
    }
  } finally {
    await browser.close();
  }
}

/** 서버·웹을 끄고, 새 키에 남은 SOL을 되돌리고, 장부를 남긴다. 한 번만 돈다(오류·신호에서도 부른다) */
let cleaning: Promise<void> | null = null;
function cleanup(): Promise<void> {
  cleaning ??= (async () => {
    (proxy as http.Server | null)?.close();
    killAll();
    if (funded) {
      const funder = new PublicKey(run.funder);
      await returnSol(conn, investor, funder, "투자자");
      await returnSol(conn, operator, funder, "운영자");
      await sleep(2000);
      run.funderAfter = (await conn.getBalance(funder, "confirmed")) / LAMPORTS_PER_SOL;
      log(`보내는 쪽 잔액 ${run.funderBefore} → ${run.funderAfter} SOL (쓴 SOL ${(run.funderBefore - run.funderAfter).toFixed(6)})`);
    }
    save();
    log(`장부 ${path.join(OUT, "run.json")}`);
  })();
  return cleaning;
}
const bail = (why: string) => async (e?: unknown) => {
  run.error = `${why}: ${(e as Error)?.stack ?? String(e ?? "")}`;
  log(run.error);
  await cleanup();
  process.exit(1);
};
process.on("uncaughtException", bail("uncaughtException"));
process.on("unhandledRejection", (e) => {
  // 429는 라이브러리 안에서 남은 요청이 거절된 것이라 실행을 멈출 까닭이 없다. 그 밖의 거절은 멈춘다
  if (is429(e)) log("unhandledRejection(429, 무시)");
  else void bail("unhandledRejection")(e);
});
process.on("SIGINT", bail("SIGINT"));
process.on("SIGTERM", bail("SIGTERM"));

try {
  await main();
} catch (e) {
  run.error = (e as Error).stack ?? String(e);
  log("실패:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await cleanup();
}
