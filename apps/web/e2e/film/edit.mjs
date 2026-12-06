// film.ts가 남긴 run.json(장면 시각)으로 무음 데모 영상을 편집한다(DES-946).
//
//   node apps/web/e2e/film/edit.mjs <run 폴더> <결과 폴더> [끝 장 그림.png]
//
// 장면마다 시간표 길이에 맞춘다: 지갑 대기·로딩은 표시(mark) 사이를 잘라 내고, 남으면 마지막 화면을 멈춰 늘이고,
// 넘치면 조금 빠르게 튼다. 자막은 Playwright로 투명 PNG를 그려 얹는다(이 기계의 ffmpeg에 글자 필터가 없어도 된다).
// 결과: scene-01.mp4 … scene-08.mp4, demo-silent.mp4(소리 없음). sample 실행이면 장면 ①~②만.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const [runDir, outDir, endCard] = process.argv.slice(2);
if (!runDir || !outDir) {
  console.error("사용법: node apps/web/e2e/film/edit.mjs <run 폴더> <결과 폴더> [끝 장 그림.png]");
  process.exit(2);
}
const run = JSON.parse(readFileSync(path.join(runDir, "run.json"), "utf8"));
const work = path.join(outDir, ".work");
mkdirSync(work, { recursive: true });
const FPS = 25;
const ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", String(FPS), "-an"];

const ff = (args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).trim());
const clip = (name) => {
  const c = run.clips.find((x) => x.name === name);
  if (!c?.file) throw new Error(`클립이 없다: ${name}`);
  return c;
};
/** 표시 이름 → 그 클립 안의 초. "s2.pay.click+0.5"처럼 더하고 뺄 수 있다 */
const at = (c, spec) => {
  const m = /^([^+-]+)([+-][\d.]+)?$/.exec(spec);
  const t = run.marks[m[1]];
  if (t === undefined) throw new Error(`표시가 없다: ${m[1]}`);
  return Math.max(0, (t - c.t0) / 1000 + Number(m[2] ?? 0));
};

// ── 장면 표(docs/DEMO-SCRIPT.md 1절과 같은 시간) ─────────────────────────────
const INV = "s2-4-investor";
const SIDE = { left: "s5-7-operator", right: "s5-7-investor" };
const SCENES = [
  { id: "01", len: 9, parts: [{ clip: "s1-map", from: "s1.start+0.3", to: "s1.start+9.3" }], sub: "예시 항적 · 실제 AIS 아님" },
  {
    id: "02",
    len: 42,
    parts: [
      { clip: INV, from: "s2.tut.start", to: "s2.tut.end", fit: 14 },
      { clip: INV, from: "s2.form.start", to: "s2.risk.done+0.3", sub: "증권사 채널 청약 화면(가정)" },
      { clip: INV, from: "s2.pay.click-1.2", to: "s2.end", sub: "증권사 채널 청약 화면(가정)" },
    ],
  },
  { id: "03", len: 18, parts: [{ clip: INV, from: "s3.ready", to: "s3.end" }] },
  { id: "04", len: 17, parts: [{ clip: INV, from: "s4.start", to: "s4.end" }] },
  {
    id: "05",
    len: 17,
    // 운영자 기록 서명, 투자자 화면이 「배당 받기」를 띄우기까지, 받기 서명이 확정되기까지의 대기를 잘라 낸다
    parts: [
      { side: SIDE, from: "r1.ready-0.5", to: "r1.click+1.5" },
      { side: SIDE, from: "r1.done-1", to: "r1.done+2" },
      { side: SIDE, from: "s5.claim.ready-1", to: "s5.claim.click+1.5" },
      { side: SIDE, from: "s5.claimed-0.5", to: "s5.end" },
    ],
  },
  {
    id: "06",
    len: 21,
    parts: [
      { side: SIDE, from: "r2.ready-0.5", to: "r2.click+1.5" },
      { side: SIDE, from: "r2.done-1", to: "s6.deposited+2.5" },
      { side: SIDE, from: "s6.notice-1", to: "s6.end" },
    ],
    sub: "7일 · 30% · 2회는 데모 가정",
  },
  {
    id: "07",
    len: 23,
    // 회차 기록 서명, 화면이 체인을 다시 읽기까지(4회차 기록 단추, 해제 단추), 해제·받기 서명이 확정되기까지의 대기를 잘라 낸다
    parts: [
      { side: SIDE, from: "r3.ready-0.5", to: "r3.click+1.5" },
      { side: SIDE, from: "r3.done-1", to: "r3.done+0.5" },
      { side: SIDE, from: "r4.ready-0.5", to: "r4.click+1.5" },
      { side: SIDE, from: "r4.done-1", to: "r4.done+2" },
      { side: SIDE, from: "s7.release.ready-1", to: "s7.release.click+1.5" },
      { side: SIDE, from: "s7.released-1", to: "s7.claim.click+1.5" },
      { side: SIDE, from: "s7.claimed-0.5", to: "s7.end" },
    ],
  },
  {
    id: "08",
    len: 21,
    parts: [{ clip: "s8-explorer", from: "s8.start", to: "s8.end", fit: 12 }, ...(endCard ? [{ still: endCard, len: 9 }] : [])],
    sub: "선박·항적·수치는 예시 · 체인 거래는 devnet 실제",
  },
];
const scenes = run.mode === "sample" ? SCENES.slice(0, 2) : SCENES;

// ── 자막 PNG ─────────────────────────────
async function subtitles() {
  const texts = [...new Set(scenes.flatMap((s) => [s.sub, ...s.parts.map((p) => p.sub)]).filter(Boolean))];
  const files = {};
  if (!texts.length) return files;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const [i, t] of texts.entries()) {
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}div{position:fixed;left:50%;bottom:44px;transform:translateX(-50%);padding:10px 22px;border-radius:12px;background:rgba(46,58,89,.82);color:#fff;font:600 28px/1.3 "Pretendard","Noto Sans KR","Apple SD Gothic Neo",sans-serif;letter-spacing:-.2px;white-space:nowrap}</style><div></div>`,
    );
    await page.locator("div").evaluate((el, text) => (el.textContent = text), t);
    files[t] = path.join(work, `sub-${i}.png`);
    await page.screenshot({ path: files[t], omitBackground: true });
  }
  await browser.close();
  return files;
}

// ── 조각 → 장면 ─────────────────────────────
const NORM = `fps=${FPS},scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x2E3A59,setsar=1`;

/** 조각 하나를 1920×1080 mp4로. fit이 있으면 그 길이에 맞춘다 */
function part(p, out) {
  if (p.still) {
    ff(["-loop", "1", "-t", String(p.len), "-i", p.still, "-vf", NORM, ...ENC, out]);
    return;
  }
  if (p.side) {
    const L = clip(p.side.left);
    const R = clip(p.side.right);
    const a = at(L, p.from), b = at(L, p.to), c = at(R, p.from);
    ff(["-ss", a.toFixed(2), "-t", (b - a).toFixed(2), "-i", L.file, "-ss", c.toFixed(2), "-t", (b - a).toFixed(2), "-i", R.file,
      "-filter_complex", `[0:v]fps=${FPS},scale=960:1080,setsar=1[l];[1:v]fps=${FPS},scale=960:1080,setsar=1[r];[l][r]hstack=inputs=2[v]`, "-map", "[v]", ...ENC, out]);
  } else {
    const C = clip(p.clip);
    const a = at(C, p.from), b = at(C, p.to);
    ff(["-ss", a.toFixed(2), "-t", (b - a).toFixed(2), "-i", C.file, "-vf", NORM, ...ENC, out]);
  }
  if (p.fit) fitTo(out, p.fit);
  if (p.sub) overlay(out, subs[p.sub]);
}

/** 자막 PNG를 얹는다(제자리에서 바꾼다) */
function overlay(file, png) {
  const tmp = file.replace(/\.mp4$/, ".sub.mp4");
  ff(["-i", file, "-i", png, "-filter_complex", "[0:v][1:v]overlay=0:0[v]", "-map", "[v]", ...ENC, tmp]);
  execFileSync("mv", [tmp, file]);
}

/** 길이를 맞춘다: 짧으면 마지막 화면을 멈춰 늘이고, 길면 빠르게 튼다 */
function fitTo(file, len) {
  const d = dur(file);
  if (Math.abs(d - len) < 0.05) return;
  const tmp = file.replace(/\.mp4$/, ".fit.mp4");
  const vf = d < len ? `tpad=stop_mode=clone:stop_duration=${(len - d).toFixed(2)}` : `setpts=PTS*${(len / d).toFixed(4)}`;
  if (d > len * 1.6) console.warn(`  ! ${path.basename(file)} ${d.toFixed(1)}초를 ${len}초로 ${(d / len).toFixed(2)}배 빠르게`);
  ff(["-i", file, "-vf", `${vf},fps=${FPS}`, "-t", String(len), ...ENC, tmp]);
  execFileSync("mv", [tmp, file]);
}

function concat(files, out) {
  const list = path.join(work, `${path.basename(out)}.txt`);
  writeFileSync(list, files.map((f) => `file '${f}'`).join("\n"));
  ff(["-f", "concat", "-safe", "0", "-i", list, ...ENC, out]);
}

const subs = await subtitles();
mkdirSync(outDir, { recursive: true });
const made = [];
for (const s of scenes) {
  const pieces = s.parts.map((p, i) => {
    const f = path.join(work, `s${s.id}-${i}.mp4`);
    part(p, f);
    return f;
  });
  const raw = path.join(work, `s${s.id}.mp4`);
  if (pieces.length === 1) execFileSync("cp", [pieces[0], raw]);
  else concat(pieces, raw);
  const before = dur(raw);
  fitTo(raw, s.len);
  const out = path.join(outDir, `scene-${s.id}.mp4`);
  if (s.sub) ff(["-i", raw, "-i", subs[s.sub], "-filter_complex", "[0:v][1:v]overlay=0:0[v]", "-map", "[v]", ...ENC, out]);
  else execFileSync("cp", [raw, out]);
  console.log(`장면 ${s.id}: 자른 뒤 ${before.toFixed(1)}초 → ${dur(out).toFixed(1)}초${s.sub ? ` · 자막 「${s.sub}」` : ""}`);
  made.push(out);
}
const final = path.join(outDir, run.mode === "sample" ? "demo-sample-silent.mp4" : "demo-silent.mp4");
concat(made, final);
console.log(`완성: ${final} (${dur(final).toFixed(1)}초, 소리 없음)`);
