import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, type PublicKey } from "@solana/web3.js";
import { RAW_IDL } from "@busan-voyage/client";
import { createTxHistory, describeHistoryError, type HistoryInput } from "./history.ts";

// devnet 공용 RPC 흉내: 주소별 서명 목록과 거래 로그. getTransaction은 정해 둔 횟수만큼 429로 실패한다.
function fakeRpc(opts: { sigs: Map<string, string[]>; logs: Map<string, string[]>; failTx?: number }) {
  let failTx = opts.failTx ?? 0;
  const calls = { sigs: 0, tx: 0 };
  const rpc = {
    async getSignaturesForAddress(address: PublicKey) {
      calls.sigs++;
      // 최신이 앞이다(RPC와 같음)
      return (opts.sigs.get(address.toBase58()) ?? []).map((signature) => ({ signature, err: null }));
    },
    async getTransaction(sig: string) {
      calls.tx++;
      if (failTx > 0) {
        failTx--;
        throw new Error('failed to get transaction: 429 Too many requests for a specific RPC call');
      }
      const logs = opts.logs.get(sig);
      return logs ? { meta: { logMessages: logs } } : null;
    },
  };
  return { rpc: rpc as never, calls };
}

// Anchor 이벤트 로그 한 줄: 판별자 8바이트 + Borsh 필드(programs/lease_monitor/src/events.rs 순서)
function eventLine(name: "DividendClaimed" | "ReserveReleased", body: Uint8Array): string[] {
  const disc = RAW_IDL.events!.find((e) => e.name === name)!.discriminator;
  return [`Program data: ${Buffer.concat([Buffer.from(disc), Buffer.from(body)]).toString("base64")}`];
}
function claimedLog(through: number): string[] {
  const b = Buffer.alloc(32 + 32 + 8 + 4);
  b.writeBigUInt64LE(1n, 64);
  b.writeUInt32LE(through, 72);
  return eventLine("DividendClaimed", b);
}
function releasedLog(): string[] {
  const b = Buffer.alloc(32 + 8 + 4 + 1);
  b.writeBigUInt64LE(1n, 32);
  return eventLine("ReserveReleased", b);
}

const key = () => Keypair.generate().publicKey;

test("거래 내용 읽기가 429로 실패해도 찾은 입금 링크는 남고, 까닭을 보이고, 나중에 다시 찾아 채운다", async () => {
  const r0 = key();
  const r1 = key();
  const record = key();
  const reserve = key();
  const owner = key().toBase58();
  const sigs = new Map([
    [r0.toBase58(), ["dep0"]],
    [r1.toBase58(), ["dep1"]],
    [record.toBase58(), ["claim1", "subscribe", "register"]],
  ]);
  const logs = new Map<string, string[]>([
    ["register", []],
    ["subscribe", []],
    ["claim1", claimedLog(2)],
  ]);
  let t = 0;
  const { rpc, calls } = fakeRpc({ sigs, logs, failTx: 1 });
  const h = createTxHistory(rpc, "confirmed", () => t);
  const input: HistoryInput = {
    key: "k1",
    owner,
    rounds: [
      { round: 0, address: r0 },
      { round: 1, address: r1 },
    ],
    record: { address: record, totalClaimed: 5n },
    reserve,
    totalReserveReleased: 0n,
  };

  h.read(input);
  await h.settle();
  const first = h.read(input);
  assert.equal(first.deposit.get(0), "dep0");
  assert.equal(first.deposit.get(1), "dep1");
  assert.equal(first.error, "RPC 요청 한도에 걸렸어요(429).");
  assert.equal(first.searching, true);

  // 기다릴 시간 전에는 다시 부르지 않는다
  const before = calls.tx;
  t = 1_000;
  h.read(input);
  await h.settle();
  assert.equal(calls.tx, before);

  // 기다린 뒤 다시 찾아 채운다. 입금 회차는 다시 찾지 않는다
  const sigsBefore = calls.sigs;
  t = 6_000;
  h.read(input);
  await h.settle();
  const second = h.read(input);
  assert.equal(second.error, null);
  assert.equal(second.searching, false);
  assert.equal(calls.sigs - sigsBefore, 1, "입금 회차는 이미 찾아서 record만 다시 읽는다");
  assert.deepEqual(second.claims, [{ sig: "claim1", through: 2 }]);
});

test("거래 내용은 서명마다 한 번만 읽는다(상태가 바뀌어 다시 찾아도)", async () => {
  const record = key();
  const reserve = key();
  const sigs = new Map([
    [record.toBase58(), ["register"]],
    [reserve.toBase58(), ["release", "dep0", "init"]],
  ]);
  const logs = new Map<string, string[]>([
    ["register", []],
    ["init", []],
    ["release", releasedLog()],
  ]);
  const { rpc, calls } = fakeRpc({ sigs, logs });
  const r0 = key();
  sigs.set(r0.toBase58(), ["dep0"]);
  const h = createTxHistory(rpc, "confirmed");
  const input = (k: string): HistoryInput => ({
    key: k,
    owner: "w",
    rounds: [{ round: 0, address: r0 }],
    record: { address: record, totalClaimed: 0n },
    reserve,
    totalReserveReleased: 9n,
  });
  h.read(input("a"));
  await h.settle();
  const txAfterFirst = calls.tx;
  assert.equal(h.read(input("a")).release, "release");
  // 입금 거래(dep0)는 해제 후보에서 빼고, 해제를 찾으면 더 오래된 거래는 읽지 않는다
  assert.equal(txAfterFirst, 2, "register + release");
  h.read(input("b"));
  await h.settle();
  assert.equal(calls.tx, txAfterFirst, "이미 읽은 거래는 다시 읽지 않는다");
});

test("기록 찾기 오류 한 줄", () => {
  assert.equal(describeHistoryError(new Error("429 Too Many Requests")), "RPC 요청 한도에 걸렸어요(429).");
  assert.equal(describeHistoryError(new TypeError("Failed to fetch")), "RPC에 연결하지 못했어요.");
  assert.equal(describeHistoryError(new Error("x".repeat(200))).length, 121);
});
