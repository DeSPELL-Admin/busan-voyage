// `anchor build`가 만든 IDL을 이 패키지로 옮긴다.
//   target/idl/lease_monitor.json   → src/idl/idl.ts (RAW_IDL 상수)
//   target/types/lease_monitor.ts   → src/idl/lease_monitor.ts (LeaseMonitor 타입)
// 옮긴 파일은 커밋한다. 그래야 Rust 도구 없이도 `pnpm -r build`가 된다.
// `--check`를 주면 쓰지 않고, 다르면 실패만 한다(anchor test가 부른다).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const srcJson = resolve(root, "target/idl/lease_monitor.json");
const srcTypes = resolve(root, "target/types/lease_monitor.ts");
const outIdl = resolve(here, "../src/idl/idl.ts");
const outTypes = resolve(here, "../src/idl/lease_monitor.ts");

for (const file of [srcJson, srcTypes]) {
  if (!existsSync(file)) {
    console.error(`${file}가 없다. 먼저 레포 루트에서 anchor build를 돌린다.`);
    process.exit(1);
  }
}

const json = JSON.parse(readFileSync(srcJson, "utf8"));
const idlTs = `// scripts/sync-idl.mjs가 target/idl/lease_monitor.json에서 만든다. 손으로 고치지 않는다.
// anchor가 만든 그대로(snake_case)다. 코더는 convertIdlToCamelCase로 바꿔 쓴다(./index.ts).
export const RAW_IDL = ${JSON.stringify(json, null, 2)};
`;
const typesTs = readFileSync(srcTypes, "utf8");

const check = process.argv.includes("--check");
let stale = false;
for (const [path, content] of [
  [outIdl, idlTs],
  [outTypes, typesTs],
]) {
  const current = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (current === content) continue;
  stale = true;
  if (!check) writeFileSync(path, content);
  console.log(`${check ? "다름" : "고침"}: ${path}`);
}
if (check && stale) {
  console.error("packages/client의 IDL이 target/idl과 다르다. pnpm -C packages/client sync-idl 후 커밋한다.");
  process.exit(1);
}
