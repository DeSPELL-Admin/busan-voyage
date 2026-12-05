import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  assertRound,
  base58,
  type LastResult,
  type OperatorWallet,
  retryRound,
  RoundMovedError,
  submitSigned,
  UnsureTxError,
  unsureOutcome,
  walletBlocker,
} from "./guard.ts";

const authority = Keypair.generate().publicKey;
const lease = { authority };
const fmt = (u: bigint) => `${u / 1_000_000n} USDC`;
const plan = (amount: bigint, blocker: string | null = null) => ({ amount, blocker });

function wallet(over: Partial<OperatorWallet> = {}): OperatorWallet {
  return {
    address: authority,
    isAuthority: true,
    usdcAccount: Keypair.generate().publicKey,
    usdcBalance: 50_000_000_000n,
    lamports: LAMPORTS_PER_SOL,
    ...over,
  };
}

test("walletBlocker: 지갑 → 운영자 → 청약 → 계좌 → 잔액 → SOL 순서", () => {
  assert.equal(walletBlocker(null, lease, plan(1n), fmt), "운영자 지갑을 연결해 주세요.");
  // 운영자가 아니면 잔액이 모자라도 까닭은 그 한 줄
  const stranger = wallet({ address: Keypair.generate().publicKey, isAuthority: false, usdcBalance: null, lamports: 0 });
  assert.match(walletBlocker(stranger, lease, plan(30_000_000_000n, "청약 없음"), fmt)!, /운영자\(.+\)가 아니에요/);
  assert.equal(walletBlocker(wallet({ usdcBalance: null }), lease, plan(1n, "청약 없음"), fmt), "청약 없음");
  assert.match(walletBlocker(wallet({ usdcBalance: null }), lease, plan(1n), fmt)!, /USDC 계좌\(.+\)가 없어요/);
  assert.equal(
    walletBlocker(wallet({ usdcBalance: 1_000_000_000n, lamports: 0 }), lease, plan(30_000_000_000n), fmt),
    "운영자 USDC가 모자라요: 1000 USDC 있음, 30000 USDC 필요.",
  );
  assert.match(walletBlocker(wallet({ lamports: 0.005 * LAMPORTS_PER_SOL }), lease, plan(1n), fmt)!, /SOL이 모자라요.*0\.0050 SOL/);
  // 잔액이 딱 맞으면 보낸다. 계획이 없으면(미리보기 전) 잔액은 보지 않는다
  assert.equal(walletBlocker(wallet({ usdcBalance: 30_000_000_000n }), lease, plan(30_000_000_000n), fmt), null);
  assert.equal(walletBlocker(wallet({ usdcBalance: 0n }), lease, null, fmt), null);
});

test("assertRound: 화면의 회차가 그대로일 때만 보낸다", () => {
  assert.doesNotThrow(() => assertRound(2, 2));
  assert.throws(() => assertRound(2, 3), (e) => e instanceof RoundMovedError && e.expected === 2 && e.actual === 3 && /3회차 → 지금 4회차/.test(e.message));
});

test("retryRound: 결과를 모르는 거래가 있으면 그 회차로만 다시 보낸다", () => {
  const unsure: LastResult = { ok: "unsure", kind: "normal", round: 2, signature: "S", message: "m" };
  assert.equal(retryRound(null, 2), 2);
  assert.equal(retryRound({ ok: true, kind: "normal", round: 1, signature: "S" }, 2), 2);
  assert.equal(retryRound({ ok: false, kind: "late", message: "m" }, 2), 2);
  // 아직 안 들어감: 같은 회차
  assert.equal(retryRound(unsure, 2), 2);
  // 들어감(다음 회차가 넘어감): 새 회차로 고른다. 화면이 그 회차를 다시 읽은 뒤라 사람이 새로 본 회차다
  assert.equal(retryRound(unsure, 3), 3);
});

test("unsureOutcome: 그 회차가 기록됐는지, 이 서명으로인지", () => {
  const last = { round: 2, signature: "MINE" };
  assert.equal(unsureOutcome(last, 2, undefined), "pending");
  assert.equal(unsureOutcome(last, 3, undefined), "landed");
  assert.equal(unsureOutcome(last, 3, "MINE"), "mine");
  assert.equal(unsureOutcome(last, 3, "OTHER"), "other");
});

test("base58: 솔라나 표기와 같다(앞 0바이트는 1)", () => {
  assert.equal(base58(new Uint8Array([0, 0, 1])), "112");
  assert.equal(base58(authority.toBytes()), authority.toBase58());
});

/** 가짜 RPC: 보내기·확인이 어떻게 끝날지 정한다 */
function fakeConnection(send: () => Promise<string>, confirm: () => Promise<{ value: { err: unknown } }>) {
  const calls = { send: 0, confirm: 0, confirmedSig: "" };
  const connection = {
    sendRawTransaction: async () => {
      calls.send++;
      return send();
    },
    confirmTransaction: async (args: { signature: string }) => {
      calls.confirm++;
      calls.confirmedSig = args.signature;
      return { context: { slot: 1 }, ...(await confirm()) };
    },
  } as unknown as Parameters<typeof submitSigned>[0];
  return { connection, calls };
}

const sigBytes = new Uint8Array(64).fill(7);
const signed = { signature: sigBytes, serialize: () => new Uint8Array([1, 2, 3]) };
const life = { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 10 };

test("submitSigned: 확인되면 서명을 돌려준다. 서명은 보내기 전에 정한 그 값이다", async () => {
  const { connection, calls } = fakeConnection(
    async () => "rpc가 돌려준 값",
    async () => ({ value: { err: null } }),
  );
  const res = await submitSigned(connection, signed, life, 4);
  assert.deepEqual(res, { signature: base58(sigBytes), err: null });
  assert.equal(calls.confirmedSig, base58(sigBytes));
});

test("submitSigned: 체인에서 실패하면 err를 돌려준다", async () => {
  const { connection } = fakeConnection(
    async () => "x",
    async () => ({ value: { err: { InstructionError: [0, { Custom: 6000 }] } } }),
  );
  const res = await submitSigned(connection, signed, life, 4);
  assert.deepEqual(res.err, { InstructionError: [0, { Custom: 6000 }] });
});

test("submitSigned: 미리보기 거절(logs 있음)은 들어가지 않은 것이라 그대로 던진다", async () => {
  const rejected = Object.assign(new Error("Simulation failed"), { logs: ["Program log: AnchorError"] });
  const { connection, calls } = fakeConnection(
    async () => {
      throw rejected;
    },
    async () => ({ value: { err: null } }),
  );
  await assert.rejects(submitSigned(connection, signed, life, 4), (e) => e === rejected);
  assert.equal(calls.confirm, 0);
});

test("submitSigned: 보내기가 응답 없이 끊기면 결과를 모르는 거래(서명·회차)로 돌려준다", async () => {
  const { connection, calls } = fakeConnection(
    async () => {
      throw new TypeError("fetch failed");
    },
    async () => ({ value: { err: null } }),
  );
  await assert.rejects(
    submitSigned(connection, signed, life, 4),
    (e) => e instanceof UnsureTxError && e.signature === base58(sigBytes) && e.round === 4 && /fetch failed/.test(e.message),
  );
  assert.equal(calls.confirm, 0);
});

test("submitSigned: 확인이 오류로 끝나면(블록해시 만료·끊김) 결과를 모르는 거래로 돌려준다", async () => {
  const { connection } = fakeConnection(
    async () => "x",
    async () => {
      throw new Error("block height exceeded");
    },
  );
  await assert.rejects(submitSigned(connection, signed, life, 5), (e) => e instanceof UnsureTxError && e.round === 5 && e.signature === base58(sigBytes));
});

test("submitSigned: 서명이 없는 거래는 보내지 않는다", async () => {
  const { connection, calls } = fakeConnection(
    async () => "x",
    async () => ({ value: { err: null } }),
  );
  await assert.rejects(submitSigned(connection, { ...signed, signature: null }, life, 1), /서명하지 않은/);
  assert.equal(calls.send, 0);
});
