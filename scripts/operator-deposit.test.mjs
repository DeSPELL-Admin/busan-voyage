// node --test scripts/  (먼저 pnpm -r build로 packages/client/dist를 만든다)
import assert from "node:assert/strict";
import { homedir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { Keypair, PublicKey } from "@solana/web3.js";

import {
  assertAllowedCluster,
  base58,
  DEVNET_GENESIS,
  formatUsdc,
  loadKeypair,
  MAINNET_GENESIS,
  parseCli,
  parseUsdc,
  planDeposit,
  resolveKeypairPath,
  resolveRpcUrl,
} from "./operator-deposit.mjs";

const DAY = 86_400;
const LEASE = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const NOW = 1_800_000_000;

function lease(overrides = {}) {
  return {
    nextRound: 0,
    totalRounds: 24,
    tokensSold: 30_000n,
    firstDueTs: NOW - 150 * DAY,
    periodSecs: 30 * DAY,
    lateGracePeriodSecs: 7 * DAY,
    lateReserveBps: 3_000,
    ...overrides,
  };
}

test("메인넷 이름·주소는 연결 전에 거절한다", () => {
  for (const url of ["mainnet-beta", "mainnet", "https://api.mainnet-beta.solana.com", "https://x.MAINNET.example/rpc"]) {
    assert.throws(() => resolveRpcUrl(url), /메인넷/);
  }
  assert.equal(resolveRpcUrl("devnet"), "https://api.devnet.solana.com");
  assert.equal(resolveRpcUrl("localnet"), "http://127.0.0.1:8899");
  assert.equal(resolveRpcUrl("http://127.0.0.1:8969"), "http://127.0.0.1:8969/");
  assert.throws(() => resolveRpcUrl("ws://127.0.0.1:8900"), /http/);
});

test("제네시스가 메인넷이면 멈추고, 루프백이 아니면 devnet만 받는다", () => {
  assert.throws(() => assertAllowedCluster("http://127.0.0.1:8899/", MAINNET_GENESIS), /메인넷/);
  assert.throws(() => assertAllowedCluster("https://rpc.example.com/", MAINNET_GENESIS), /메인넷/);
  assert.throws(() => assertAllowedCluster("https://rpc.example.com/", "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY"), /testnet/);
  assert.throws(() => assertAllowedCluster("http://127.0.0.1:8899/", "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY"), /testnet/);
  assert.throws(() => assertAllowedCluster("https://rpc.example.com/", "SomeOtherGenesis1111111111111111111111111111"), /devnet이 아닌/);
  assert.equal(assertAllowedCluster("https://rpc.example.com/", DEVNET_GENESIS), "devnet");
  assert.equal(assertAllowedCluster("http://localhost:8969/", "AnyLocalGenesis1111111111111111111111111111"), "로컬 validator");
});

test("명령줄: 종류·리스·주소가 있어야 하고, missed는 금액이 0이다", () => {
  const cli = parseCli(["late", "--lease", LEASE, "--url", "devnet", "--amount", "1,500.5"], {});
  assert.equal(cli.kind, "late");
  assert.equal(cli.lease.toBase58(), LEASE);
  assert.equal(cli.amount, 1_500_500_000n);
  assert.equal(cli.keypairPath, path.join(homedir(), ".config/solana/id.json"));
  assert.equal(cli.dryRun, false);
  assert.equal(cli.expectRound, undefined);
  assert.equal(parseCli(["normal", "--lease", LEASE, "-u", "devnet", "--round", "3"], {}).expectRound, 3);
  assert.throws(() => parseCli(["normal", "--lease", LEASE, "-u", "devnet", "--round", "-1"], {}), /--round/);

  assert.equal(parseCli(["missed", "--lease", LEASE, "-u", "localnet", "--dry-run"], {}).amount, 0n);
  assert.equal(parseCli(["normal", "--lease", LEASE, "-u", "localnet"], {}).amount, 30_000_000_000n);
  assert.equal(parseCli(["normal", "--lease", LEASE, "-u", "localnet"], { ANCHOR_WALLET: "/k/op.json" }).keypairPath, "/k/op.json");
  assert.equal(parseCli(["normal", "--lease", LEASE, "-u", "localnet", "-k", "/a.json"], { ANCHOR_WALLET: "/b.json" }).keypairPath, "/a.json");

  assert.throws(() => parseCli(["early", "--lease", LEASE, "--url", "devnet"], {}), /normal·late·missed/);
  assert.throws(() => parseCli(["normal", "--url", "devnet"], {}), /--lease/);
  assert.throws(() => parseCli(["normal", "--lease", LEASE], {}), /--url/);
  assert.throws(() => parseCli(["normal", "--lease", "not-a-key", "--url", "devnet"], {}), /솔라나 주소/);
  assert.throws(() => parseCli(["missed", "--lease", LEASE, "--url", "devnet", "--amount", "1"], {}), /missed/);
  assert.throws(() => parseCli(["normal", "--lease", LEASE, "--url", "devnet", "--secret", "x"], {}), /쓰는 법/);
});

test("USDC 금액", () => {
  assert.equal(parseUsdc("30000"), 30_000_000_000n);
  assert.equal(parseUsdc("0.000001"), 1n);
  assert.throws(() => parseUsdc("0"), /0보다/);
  assert.throws(() => parseUsdc("1.0000001"), /소수 6자리/);
  assert.throws(() => parseUsdc("-1"), /USDC/);
  assert.equal(parseUsdc("30,000"), 30_000_000_000n);
  assert.equal(parseUsdc("1,234,567.5"), 1_234_567_500_000n);
  for (const typo of ["30,00", "1,5,0", ",300", "3000,000"]) assert.throws(() => parseUsdc(typo), /세 자리/);
  assert.equal(formatUsdc(30_000_000_000n), "30,000 USDC");
  assert.equal(formatUsdc(1_500_500_000n), "1,500.5 USDC");
});

test("키파일: 형식이 틀려도 오류 글에 파일 내용이 나오지 않는다", () => {
  const secretish = "SECRET-SEED-WORDS abandon abandon";
  const read = () => secretish;
  assert.throws(() => loadKeypair("/k.json", read), (e) => !e.message.includes("SECRET") && /형식/.test(e.message));
  assert.throws(() => loadKeypair("/k.json", () => "[1,2,3]"), /64바이트/);
  assert.throws(
    () => loadKeypair("/missing.json", () => {
      throw Object.assign(new Error("boom"), { code: "ENOENT" });
    }),
    /ENOENT/,
  );
  const kp = Keypair.generate();
  assert.equal(loadKeypair("/k.json", () => JSON.stringify(Array.from(kp.secretKey))).publicKey.toBase58(), kp.publicKey.toBase58());
  assert.equal(resolveKeypairPath("~/x.json"), path.join(homedir(), "x.json"));
});

test("정상: 마감 하루 전 입금, 100% 배당 (아직 마감 전이면 지금 시각)", () => {
  const p = planDeposit(lease(), "normal", 30_000n, NOW);
  assert.equal(p.round, 0);
  assert.equal(p.paidAt, NOW - 150 * DAY - DAY);
  assert.equal(p.status, "normal");
  assert.deepEqual([p.toDividend, p.toReserve], [30_000n, 0n]);

  const future = planDeposit(lease({ firstDueTs: NOW + 10 * DAY }), "normal", 30_000n, NOW);
  assert.equal(future.paidAt, NOW);
  assert.equal(future.status, "normal");
});

test("지연: 마감 9일 뒤 입금, 70/30. 유예 안이면 거절", () => {
  const p = planDeposit(lease({ nextRound: 1 }), "late", 30_000n, NOW);
  assert.equal(p.round, 1);
  assert.equal(p.paidAt, p.due + 9 * DAY);
  assert.equal(p.status, "late");
  assert.deepEqual([p.toDividend, p.toReserve], [21_000n, 9_000n]);

  // 마감 8일 뒤: 유예(7일)는 지났고 +2일은 아직이라 지금 시각
  const soon = planDeposit(lease({ firstDueTs: NOW - 8 * DAY }), "late", 30_000n, NOW);
  assert.equal(soon.paidAt, NOW);
  assert.equal(soon.status, "late");

  assert.throws(() => planDeposit(lease({ firstDueTs: NOW - 7 * DAY }), "late", 30_000n, NOW), /지연으로 적을 수 없어요/);
});

test("미입금: 금액 0, 마감 + 유예가 지나야 한다", () => {
  const p = planDeposit(lease({ nextRound: 2 }), "missed", 0n, NOW);
  assert.equal(p.paidAt, 0);
  assert.equal(p.status, "missed");
  assert.deepEqual([p.toDividend, p.toReserve], [0n, 0n]);
  assert.throws(() => planDeposit(lease({ firstDueTs: NOW - 7 * DAY }), "missed", 0n, NOW), /미입금으로 적을 수 없어요/);
});

test("--round: 다음 회차가 다르면(앞 실행이 이미 기록됨) 멈춘다", () => {
  assert.equal(planDeposit(lease({ nextRound: 1 }), "late", 1n, NOW, 1).round, 1);
  assert.throws(() => planDeposit(lease({ nextRound: 2 }), "late", 1n, NOW, 1), /다음 회차는 #2인데 --round 1/);
});

test("프로그램이 거절할 리스 상태는 보내기 전에 막는다", () => {
  assert.throws(() => planDeposit(lease({ nextRound: 24 }), "normal", 1n, NOW), /기간이 끝났어요/);
  const unsold = planDeposit(lease({ tokensSold: 0n }), "normal", 1n, NOW);
  assert.match(unsold.blocker, /청약된 SBL이 없어요/);
  assert.equal(unsold.status, "normal");
  assert.equal(planDeposit(lease(), "normal", 1n, NOW).blocker, null);
});

test("base58: web3.js 표기와 같다(앞자리 0 포함)", () => {
  for (const bytes of [new Uint8Array(32), Uint8Array.from([0, 0, 1, ...new Array(29).fill(255)]), Keypair.generate().publicKey.toBytes()]) {
    assert.equal(base58(bytes), new PublicKey(bytes).toBase58());
  }
  assert.equal(base58(Uint8Array.from([0, 0, 0x28, 0x7f, 0xb4, 0xcd])), "11233QC4");
});
