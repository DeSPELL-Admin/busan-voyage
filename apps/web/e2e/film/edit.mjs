// film.ts가 남긴 run.json(장면 시각)과 사람이 만든 음성으로 데모 영상을 편집한다(DES-946, DES-959).
//
//   node apps/web/e2e/film/edit.mjs <run 폴더> <결과 폴더> [끝 장 그림.png] [--voice <음성 폴더>]
//
// 장면 길이는 그 장면의 말 길이에 맞춘다(앞 0.4초, 뒤 약 1초). 말 구간은 voice-demo.json에 있다.
// 지갑 대기·로딩은 표시(mark) 사이를 잘라 내고, 그래도 길면 일부 조각을 빠르게 튼다(④ 리플레이 1.8배, ⑦ 3·4회차 1.25~1.5배). 남으면 마지막 화면을 멈춰 늘인다.
// ②의 청약 조각과 ⑦의 3·4회차 조각은 대기를 자르지 않고 이어 튼다. 다시 녹화해 대기가 길어지면 장면이 말보다 길어지고 「말이 끝난 뒤 N초 빈다」 경고가 나온다.
// ⑤~⑦은 운영자 창·투자자 창을 나란히 놓고 이름표를 달며, 지금 움직이는 쪽만 밝게 두고 다른 쪽은 어둡고 흐리게 한다.
// 말 자막·작은 자막·이름표는 Playwright로 투명 PNG를 그려 얹는다(이 기계의 ffmpeg에 글자 필터가 없어도 된다).
// 결과: scene-01.mp4 … scene-08.mp4(말 자막 없음), demo-silent.mp4(말 자막 있음, 소리 없음), demo.srt, timeline.json,
//       --voice가 있으면 demo-final.mp4(음성 포함). sample 실행이면 장면 ①~②만.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const argv = process.argv.slice(2);
const vi = argv.indexOf("--voice");
const voiceDir = vi >= 0 ? argv.splice(vi, 2)[1] : undefined;
if (vi >= 0 && (!voiceDir || voiceDir.startsWith("--"))) {
  console.error("--voice 뒤에 음성 폴더를 적어야 한다");
  process.exit(2);
}
const [runDir, outDir, endCard] = argv;
if (!runDir || !outDir) {
  console.error("사용법: node apps/web/e2e/film/edit.mjs <run 폴더> <결과 폴더> [끝 장 그림.png] [--voice <음성 폴더>]");
  process.exit(2);
}
const run = JSON.parse(readFileSync(path.join(runDir, "run.json"), "utf8"));
const voice = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "voice-demo.json"), "utf8"));
const work = path.join(outDir, ".work");
mkdirSync(work, { recursive: true });
const FPS = 25;
const W = 1920, H = 1080;
const ENC = ["-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p", "-r", String(FPS), "-an"];
const LEAD = 0.4; // 장면 시작에서 말까지
const TAIL = 1.0; // 말 끝에서 장면 끝까지(장면 화면이 더 길면 그만큼)
const FADE = 0.3; // 밝은 쪽이 바뀔 때
const BAR = 48; // ⑤~⑦ 위쪽 이름표 띠 높이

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
/** 나란히 놓는 조각에서 밝게 둘 쪽: 운영자 회차 표시(rN.*)로 시작하면 왼쪽(운영자), 아니면 오른쪽(투자자) */
const focusOf = (p) => p.focus ?? (/^r\d/.test(p.from) ? "L" : "R");

// ── 장면 표(docs/DEMO-SCRIPT.md 1절) ─────────────────────────────
// parts: 이어 붙일 조각. speed는 그 조각만 빠르게 튼다. say: [음성 블록 id, 조각 번호] — 그 조각 시작 + LEAD에 말을 놓는다.
const INV = "s2-4-investor";
const SIDE = { left: "s5-7-operator", right: "s5-7-investor" };
const SCENES = [
  {
    id: "01",
    parts: [{ clip: "s1-map", from: "s1.start+0.3", to: "s1.start+9.0" }],
    say: [["①", 0]],
    note: { text: "예시 항적 · 실제 AIS 아님", pos: "top-center" },
  },
  {
    id: "02",
    parts: [
      { clip: INV, from: "s2.tut.start", to: "s2.tut.end" },
      // 지갑 연결 → 금액 → 위험 고지 → 결제 → 「청약했어요!」를 끊지 않고 튼다(말 길이와 같다)
      { clip: INV, from: "s2.form.start", to: "s2.pay.done+6.3", note: { text: "증권사 채널 청약 화면(가정)", pos: "top-center" } },
    ],
    // 청약 화면의 결과(「청약했어요!」·거래 링크)가 오른쪽 아래에 나오므로 말 자막을 왼쪽에 둔다
    say: [["②a", 0], ["②b", 1, "left"]],
  },
  { id: "03", parts: [{ clip: INV, from: "s3.ready", to: "s3.ready+16.1" }], say: [["③", 0]] },
  {
    id: "04",
    parts: [
      { clip: INV, from: "s4.start+5.7", to: "s4.eca-1.0", speed: 1.8 }, // 3600배속 리플레이를 더 빨리 감는다
      { clip: INV, from: "s4.eca-1.0", to: "s4.modal" }, // ECA 진입 토스트 · 「쉬는 중」
      { clip: INV, from: "s4.modal", to: "s4.modal+5.0" }, // 알림 「내 배당: 변화 없어요」
      { clip: INV, from: "s4.modal+6.0", to: "s4.modal+6.6" }, // 알림을 닫은 뒤 「쉬는 중」
    ],
    say: [["④", 0]],
  },
  {
    id: "05",
    // 운영자 기록 서명, 투자자 화면이 「모두 받기」를 띄우기까지, 받기 서명이 확정되기까지의 대기를 잘라 낸다
    parts: [
      { side: SIDE, from: "r1.ready-0.5", to: "r1.click+0.7" },
      { side: SIDE, from: "r1.done-0.15", to: "r1.done+0.5" },
      { side: SIDE, from: "s5.claim.ready-0.8", to: "s5.claim.click+1.25" },
      { side: SIDE, from: "s5.claimed-0.3", to: "s5.end" },
    ],
    say: [["⑤", 0]],
  },
  {
    id: "06",
    parts: [
      { side: SIDE, from: "r2.ready-0.5", to: "r2.click+0.8" },
      { side: SIDE, from: "r2.done-0.3", to: "r2.done+0.8" },
      { side: SIDE, from: "s6.notice-0.3", to: "s6.notice+1.7" }, // 지연 띠 · 21/9
      { side: SIDE, from: "s6.notice+2.6", to: "s6.notice+5.2" }, // 알림 창
      { side: SIDE, from: "s6.modal+0.4", to: "s6.end" }, // 알림 창의 「Reserve 보기」 뒤 Reserve 9 USDC
    ],
    say: [["⑥", 0]],
  },
  {
    id: "07",
    // 3회차 서명, 해제 단추가 뜨기까지, 해제·받기 서명이 확정되기까지의 대기를 잘라 낸다(3회차 확정 → 4회차 기록은 1.5배로 이어 튼다)
    parts: [
      { side: SIDE, from: "r3.click-1.0", to: "r3.click+0.6", speed: 1.25 },
      { side: SIDE, from: "r3.done-0.2", to: "r4.click+0.6", speed: 1.5 },
      { side: SIDE, from: "r4.done-0.2", to: "r4.done+0.6" },
      { side: SIDE, from: "s7.release.ready-0.3", to: "s7.release.click+0.6" },
      { side: SIDE, from: "s7.released-0.2", to: "s7.claim.click+0.6" }, // 「보관분이 풀렸어요」 · 90 USDC 받기
      { side: SIDE, from: "s7.claimed-0.2", to: "s7.claimed+1.3" },
    ],
    say: [["⑦", 0]],
  },
  {
    id: "08",
    parts: [{ clip: "s8-explorer", from: "s8.start", to: "s8.start+8.5" }, ...(endCard ? [{ still: endCard, fill: true }] : [])],
    say: [["⑧", 0]],
    note: { text: "선박·항적·수치는 예시 · 체인 거래는 devnet 실제", pos: "top-right" },
  },
];
const scenes = run.mode === "sample" ? SCENES.slice(0, 2) : SCENES;
const block = (id) => {
  const b = voice.blocks.find((x) => x.id === id);
  if (!b) throw new Error(`음성 블록이 없다: ${id}`);
  return b;
};

// ── 글자 PNG(말 자막 · 작은 자막 · 이름표) ─────────────────────────────
/** 한 줄 최대 32자. 넘으면 가운데에 가까운 띄어쓰기에서 나눈다 */
function wrap(text, max = 32) {
  if (text.length <= max) return [text];
  const n = Math.ceil(text.length / max);
  const lines = [];
  let rest = text;
  for (let k = n; k > 1; k--) {
    const ideal = rest.length / k;
    let cut = -1;
    for (let i = 1; i < rest.length; i++) if (rest[i] === " " && (cut < 0 || Math.abs(i - ideal) < Math.abs(cut - ideal))) cut = i;
    if (cut < 0) break;
    lines.push(rest.slice(0, cut));
    rest = rest.slice(cut + 1);
  }
  return [...lines, rest];
}
const FONT = `"Pretendard","Noto Sans KR","Apple SD Gothic Neo",sans-serif`;
async function drawPngs(items) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  for (const it of items) {
    await page.setContent(`<style>html,body{margin:0;background:transparent;font-family:${FONT}}</style>${it.html}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: it.file, omitBackground: true });
  }
  await browser.close();
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** 말 자막: 반투명 어두운 띠 위 흰 글자, 1080p에서 글자 36px */
const captionHtml = (lines, pos) =>
  `<div style="position:fixed;bottom:26px;${pos === "left" ? "left:56px" : "left:50%;transform:translateX(-50%)"};padding:12px 28px;border-radius:12px;background:rgba(8,18,38,.74);color:#fff;font-weight:600;font-size:36px;line-height:1.38;letter-spacing:-.3px;text-align:${pos === "left" ? "left" : "center"};white-space:nowrap">${lines.map(esc).join("<br>")}</div>`;
/** 작은 자막(가정 표시): 말 자막과 겹치지 않게 위쪽에 */
const noteHtml = (text, pos) =>
  `<div style="position:fixed;top:${pos === "top-right" ? "92px;right:40px" : "36px;left:50%;transform:translateX(-50%)"};padding:7px 16px;border-radius:10px;background:rgba(15,33,64,.84);color:#fff;font-weight:600;font-size:22px;line-height:1.3;white-space:nowrap">${esc(text)}</div>`;
/** ⑤~⑦ 이름표 띠: 왼쪽 운영자, 오른쪽 투자자 */
const labelsHtml = () => {
  const pill = (x, text, sub) =>
    `<div style="position:fixed;top:7px;left:${x}px;transform:translateX(-50%);padding:4px 16px;border-radius:999px;background:#1d6fd6;color:#fff;font-weight:700;font-size:22px;line-height:26px;white-space:nowrap">${text}<span style="font-weight:500;opacity:.85;margin-left:8px;font-size:18px">${sub}</span></div>`;
  return pill(W / 4, "운영자", "선사 리스료를 기록") + pill((W * 3) / 4, "투자자", "배당·Reserve 확인");
};

// ── 조각 → 장면 ─────────────────────────────
const NORM = `fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x0F2140,setsar=1`;
const speedVf = (p) => (p.speed ? `,setpts=PTS/${p.speed}` : "");
/** 나란히 놓은 창 하나(960×1080): 위 띠를 비우고 창을 줄여 가운데에 둔다 */
const winH = H - BAR, winW = Math.round((winH * 640) / 720);
const SIDE_VF = `fps=${FPS},scale=${winW}:${winH},setsar=1,pad=${W / 2}:${H}:(ow-iw)/2:${BAR}:color=0x0F2140`;
/** 흐린 쪽: 검은 막 40% 덮기 + 약간 흐림. fade가 있으면 0.3초에 걸쳐 들어오거나 빠진다 */
const dimChain = (inp, out, fade) => {
  const f = fade === "in" ? `,fade=t=in:st=0:d=${FADE}:alpha=1` : fade === "out" ? `,fade=t=out:st=0:d=${FADE}:alpha=1` : "";
  return `[${inp}]split[${inp}c][${inp}d];[${inp}d]colorchannelmixer=rr=.6:gg=.6:bb=.6,gblur=sigma=2.5,format=yuva420p${f}[${inp}x];[${inp}c][${inp}x]overlay=format=auto[${out}]`;
};

/** 조각 하나를 1920×1080 mp4로 */
function part(p, out, prevFocus) {
  if (p.still) {
    ff(["-loop", "1", "-t", p.len.toFixed(2), "-i", p.still, "-vf", NORM, ...ENC, out]);
    return;
  }
  if (p.side) {
    const L = clip(p.side.left);
    const R = clip(p.side.right);
    const a = at(L, p.from), b = at(L, p.to), c = at(R, p.from);
    const focus = focusOf(p);
    const changed = prevFocus && prevFocus !== focus;
    // 밝은 쪽: 막 바뀌었으면 흐림이 빠진다. 어두운 쪽: 막 바뀌었으면 흐림이 들어온다
    const side = (inp, out, isFocus) =>
      isFocus ? (changed ? dimChain(inp, out, "out") : `[${inp}]null[${out}]`) : dimChain(inp, out, changed ? "in" : undefined);
    ff(["-ss", a.toFixed(2), "-t", (b - a).toFixed(2), "-i", L.file, "-ss", c.toFixed(2), "-t", (b - a).toFixed(2), "-i", R.file, "-i", pngs.labels,
      "-filter_complex",
      [
        `[0:v]${SIDE_VF}${speedVf(p)}[lw]`,
        `[1:v]${SIDE_VF}${speedVf(p)}[rw]`,
        `[lw][rw]hstack=inputs=2[both]`,
        `[both][2:v]overlay=0:0[lab]`,
        `[lab]split[la][ra]`,
        `[la]crop=${W / 2}:${H}:0:0[L]`,
        `[ra]crop=${W / 2}:${H}:${W / 2}:0[R]`,
        side("L", "lo", focus === "L"),
        side("R", "ro", focus === "R"),
        `[lo][ro]hstack=inputs=2[v]`,
      ].join(";"),
      "-map", "[v]", "-t", partLen(p).toFixed(3), ...ENC, out]);
  } else {
    const C = clip(p.clip);
    const a = at(C, p.from), b = at(C, p.to);
    ff(["-ss", a.toFixed(2), "-t", (b - a).toFixed(2), "-i", C.file, "-vf", NORM + speedVf(p), "-t", partLen(p).toFixed(3), ...ENC, out]);
  }
  if (p.note) overlay(out, pngs.notes[p.note.text]);
}

/** PNG를 얹는다(제자리에서 바꾼다) */
function overlay(file, png) {
  const tmp = file.replace(/\.mp4$/, ".ov.mp4");
  ff(["-i", file, "-i", png, "-filter_complex", "[0:v][1:v]overlay=0:0[v]", "-map", "[v]", ...ENC, tmp]);
  execFileSync("mv", [tmp, file]);
}

/** 길이를 시간표에 맞춘다: 짧으면 마지막 화면을 멈춰 채우고, 길면(프레임 반올림) 끝을 자른다 */
function holdTo(file, len) {
  const d = dur(file);
  if (Math.abs(len - d) < 0.02) return;
  const tmp = file.replace(/\.mp4$/, ".hold.mp4");
  ff(["-i", file, "-vf", `tpad=stop_mode=clone:stop_duration=${Math.max(0, len - d).toFixed(2)},fps=${FPS}`, "-t", len.toFixed(3), ...ENC, tmp]);
  execFileSync("mv", [tmp, file]);
}

function concat(files, out, enc = ENC) {
  const list = path.join(work, `${path.basename(out)}.txt`);
  writeFileSync(list, files.map((f) => `file '${f}'`).join("\n"));
  ff(["-f", "concat", "-safe", "0", "-i", list, ...enc, out]);
}

/** 조각의 화면 길이(빠르게 튼 것 포함) */
function partLen(p) {
  if (p.still) return p.len ?? 0;
  const C = clip(p.side ? p.side.left : p.clip);
  const d = (at(C, p.to) - at(C, p.from)) / (p.speed ?? 1);
  if (!(d > 0.1)) throw new Error(`조각 길이가 맞지 않다(${d.toFixed(2)}초): ${p.from} → ${p.to}. 이 녹화의 표시 시각에 맞게 장면 표를 고친다`);
  return d;
}

// ── 시간표: 말을 놓고 장면 길이를 정한다 ─────────────────────────────
const timeline = [];
let t0 = 0;
for (const s of scenes) {
  const fixed = s.parts.filter((p) => !p.fill).map(partLen);
  const starts = fixed.reduce((acc, d) => [...acc, acc.at(-1) + d], [0]);
  const sents = [];
  for (const [id, pi, pos] of s.say) {
    // 앞 블록 말이 아직 끝나지 않았으면 겹치지 않게 그 뒤로 민다
    const after = sents.length ? sents.at(-1).end + 0.35 : 0;
    if (after > starts[pi] + LEAD) console.warn(`  ! 장면 ${s.id}: ${id} 말을 앞 말 뒤로 ${(after - starts[pi] - LEAD).toFixed(1)}초 민다`);
    let t = Math.max(starts[pi] + LEAD, after), prev;
    for (const x of block(id).sentences) {
      if (prev) t += x.file === prev.file ? x.from - prev.to : (x.gap ?? 0.35);
      sents.push({ ...x, block: id, pos, start: t, end: t + (x.to - x.from) });
      t += x.to - x.from;
      prev = x;
    }
  }
  const voiceEnd = Math.max(...sents.map((x) => x.end));
  const shown = fixed.reduce((a, b) => a + b, 0);
  const fill = s.parts.find((p) => p.fill);
  if (fill) fill.len = Math.max(1, voiceEnd + TAIL - shown);
  const len = Math.max(shown + (fill?.len ?? 0), voiceEnd + TAIL);
  if (len - voiceEnd > 1.55) console.warn(`  ! 장면 ${s.id}: 말이 끝난 뒤 ${(len - voiceEnd).toFixed(1)}초 빈다`);
  timeline.push({ id: s.id, start: t0, len, speech: sents.reduce((a, x) => a + x.end - x.start, 0), voiceEnd, sentences: sents.map((x) => ({ ...x, start: t0 + x.start, end: t0 + x.end })) });
  t0 += len;
}

// ── PNG 그리기 ─────────────────────────────
const pngs = { notes: {}, labels: path.join(work, "labels.png"), caps: [] };
const items = [{ file: pngs.labels, html: labelsHtml() }];
for (const n of scenes.flatMap((s) => [s.note, ...s.parts.map((p) => p.note)]).filter(Boolean)) {
  if (pngs.notes[n.text]) continue;
  pngs.notes[n.text] = path.join(work, `note-${Object.keys(pngs.notes).length}.png`);
  items.push({ file: pngs.notes[n.text], html: noteHtml(n.text, n.pos) });
}
const cues = timeline.flatMap((sc) => sc.sentences);
cues.forEach((c, i) => {
  c.lines = wrap(c.text);
  c.png = path.join(work, `cap-${String(i).padStart(2, "0")}.png`);
  // 다음 문장까지 0.8초 안이면 자막을 이어 두어 깜박이지 않게 한다. 아니면 말 끝 0.3초 뒤에 내린다
  const next = cues[i + 1];
  c.show = [c.start, next && next.start - c.end < 0.8 ? next.start - 0.01 : c.end + 0.3];
  items.push({ file: c.png, html: captionHtml(c.lines, c.pos) });
});
await drawPngs(items);

// ── 장면 만들기 ─────────────────────────────
mkdirSync(outDir, { recursive: true });
const made = [];
let prevFocus;
for (const [k, s] of scenes.entries()) {
  const pieces = s.parts.map((p, i) => {
    const f = path.join(work, `s${s.id}-${i}.mp4`);
    part(p, f, prevFocus);
    if (p.side) prevFocus = focusOf(p);
    return f;
  });
  const out = path.join(outDir, `scene-${s.id}.mp4`);
  if (pieces.length === 1) execFileSync("cp", [pieces[0], out]);
  else concat(pieces, out);
  holdTo(out, timeline[k].len);
  if (s.note) overlay(out, pngs.notes[s.note.text]);
  const tl = timeline[k];
  console.log(`장면 ${s.id}: 화면 ${dur(out).toFixed(1)}초 · 말 ${tl.speech.toFixed(1)}초(끝 ${tl.voiceEnd.toFixed(1)}초) · 빈 끝 ${(tl.len - tl.voiceEnd).toFixed(1)}초`);
  made.push(out);
}

// ── 이어 붙이고 말 자막 얹기 ─────────────────────────────
const joined = path.join(work, "joined.mp4");
concat(made, joined);
const silent = path.join(outDir, run.mode === "sample" ? "demo-sample-silent.mp4" : "demo-silent.mp4");
{
  const inputs = cues.flatMap((c) => ["-i", c.png]);
  const chain = cues.map((c, i) => `[${i === 0 ? "0:v" : `v${i}`}][${i + 1}:v]overlay=0:0:enable='between(t,${c.show[0].toFixed(2)},${c.show[1].toFixed(2)})'[v${i + 1}]`).join(";");
  ff(["-i", joined, ...inputs, "-filter_complex", chain, "-map", `[v${cues.length}]`, ...ENC, silent]);
}
const total = dur(silent);

// 자막 파일(YouTube에 따로 올릴 수 있게)
const ts = (x) => {
  const ms = Math.round(x * 1000);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
writeFileSync(path.join(outDir, "demo.srt"), cues.map((c, i) => `${i + 1}\n${ts(c.show[0])} --> ${ts(c.show[1])}\n${c.lines.join("\n")}\n`).join("\n"));
writeFileSync(path.join(outDir, "timeline.json"), JSON.stringify({ total, scenes: timeline.map(({ sentences, ...x }) => ({ ...x, sentences: sentences.map(({ text, start, end }) => ({ text, start, end })) })) }, null, 2));

// ── 음성 ─────────────────────────────
if (voiceDir) {
  const files = Object.entries(voice.files);
  const idx = Object.fromEntries(files.map(([k], i) => [k, i]));
  const PAD = 0.05; // 문장 앞뒤 숨 소리를 조금 남긴다
  const chains = cues.map((c, i) => {
    const a = Math.max(0, c.from - PAD), b = c.to + PAD, d = b - a, ms = Math.round((c.start - (c.from - a)) * 1000);
    return `[${idx[c.file]}:a]atrim=start=${a.toFixed(3)}:end=${b.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=${(d - 0.04).toFixed(3)}:d=0.04,adelay=${ms}:all=1[a${i}]`;
  });
  const mix = `${cues.map((_, i) => `[a${i}]`).join("")}amix=inputs=${cues.length}:normalize=0:duration=longest,apad=whole_dur=${total.toFixed(3)},atrim=end=${total.toFixed(3)}[a]`;
  const audio = path.join(work, "voice.m4a");
  ff([...files.flatMap(([, f]) => ["-i", path.join(voiceDir, f)]), "-filter_complex", `${chains.join(";")};${mix}`, "-map", "[a]", "-c:a", "aac", "-b:a", "192k", audio]);
  const final = path.join(outDir, run.mode === "sample" ? "demo-sample-final.mp4" : "demo-final.mp4");
  ff(["-i", silent, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", final]);
  console.log(`완성: ${final} (${dur(final).toFixed(1)}초, 음성 포함)`);
}
console.log(`완성: ${silent} (${total.toFixed(1)}초, 소리 없음) · 자막 ${cues.length}개`);
