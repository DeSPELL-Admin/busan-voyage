// RPC 없이 도는 SDK 단위 시험(node:test). `pnpm -C packages/client build && pnpm -C packages/client test`.
// 온체인 동작은 레포 루트의 `anchor test`(tests/lease_monitor.ts)가 본다.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BN } from "@anchor-lang/core";
import { Keypair, PublicKey } from "@solana/web3.js";

import {
  canReleaseReserve,
  claimableAmount,
  claimIx,
  coder,
  decodePaymentRound,
  deriveLeaseAddresses,
  findLeaseAssetPda,
  findPaymentRoundPda,
  getAssociatedTokenAddress,
  IDL,
  LEASE_MONITOR_PROGRAM_ID,
  type LeaseRef,
  normalRoundsUntilRelease,
  previewRoundStatus,
  releaseReserveIx,
  splitPayment,
  subscribeIx,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "./index.js";

const authority = Keypair.generate().publicKey;
const investor = Keypair.generate().publicKey;
const usdcMint = Keypair.generate().publicKey;
const addrs = deriveLeaseAddresses(authority, 7n);
const lease: LeaseRef = {
  address: addrs.leaseAsset,
  authority,
  usdcMint,
  sblMint: addrs.sblMint,
  vault: addrs.vault,
  reserve: addrs.reserve,
  proceedsAccount: Keypair.generate().publicKey,
};

function idlAccounts(name: string): { name: string; signer?: boolean; writable?: boolean }[] {
  const ix = IDL.instructions.find((i) => i.name === name);
  assert.ok(ix, name);
  return ix.accounts as { name: string; signer?: boolean; writable?: boolean }[];
}

describe("PDA", () => {
  it("리스 자산 seed는 lease_asset + 운영자 + lease_id(le u64)다", () => {
    const leaseId = Buffer.alloc(8);
    leaseId.writeBigUInt64LE(7n);
    const [expected] = PublicKey.findProgramAddressSync(
      [Buffer.from("lease_asset"), authority.toBuffer(), leaseId],
      LEASE_MONITOR_PROGRAM_ID,
    );
    assert.equal(findLeaseAssetPda(authority, 7)[0].toBase58(), expected.toBase58());
    assert.equal(addrs.leaseAsset.toBase58(), expected.toBase58());
  });

  it("회차 seed는 round + 리스 자산 + 회차(le u32)다", () => {
    const round = Buffer.alloc(4);
    round.writeUInt32LE(513);
    const [expected] = PublicKey.findProgramAddressSync(
      [Buffer.from("round"), addrs.leaseAsset.toBuffer(), round],
      LEASE_MONITOR_PROGRAM_ID,
    );
    assert.equal(findPaymentRoundPda(addrs.leaseAsset, 513)[0].toBase58(), expected.toBase58());
  });

  it("범위 밖 번호는 주소를 만들지 않는다", () => {
    assert.throws(() => findLeaseAssetPda(authority, -1n), RangeError);
    assert.throws(() => findLeaseAssetPda(authority, 2n ** 64n), RangeError);
    assert.throws(() => findPaymentRoundPda(addrs.leaseAsset, 1.5), RangeError);
  });
});

describe("instruction 빌더", () => {
  it("subscribe: IDL 계정 순서대로이고 투자자만 서명한다", () => {
    const ix = subscribeIx({ lease, investor, tokenAmount: 3n });
    const defs = idlAccounts("subscribe");
    assert.equal(ix.programId.toBase58(), LEASE_MONITOR_PROGRAM_ID.toBase58());
    assert.equal(ix.keys.length, defs.length);
    ix.keys.forEach((key, i) => {
      assert.equal(key.isSigner, defs[i]?.signer === true, defs[i]?.name);
      assert.equal(key.isWritable, defs[i]?.writable === true, defs[i]?.name);
    });
    assert.deepEqual(
      ix.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58()),
      [investor.toBase58()],
    );
    const sbl = getAssociatedTokenAddress(lease.sblMint, investor, TOKEN_2022_PROGRAM_ID);
    assert.ok(ix.keys.some((k) => k.pubkey.equals(sbl)), "SBL ATA는 Token-2022 기준");
    const decoded = coder.instruction.decode(Buffer.from(ix.data));
    assert.equal(decoded?.name, "subscribe");
    assert.equal((decoded?.data as { tokenAmount: BN }).tokenAmount.toString(), "3");
  });

  it("claim: 기본 받는 계좌는 투자자의 USDC ATA(클래식 SPL Token)다", () => {
    const ix = claimIx({ lease, investor });
    const usdcAta = getAssociatedTokenAddress(usdcMint, investor, TOKEN_PROGRAM_ID);
    const names = idlAccounts("claim").map((a) => a.name);
    assert.equal(ix.keys[names.indexOf("investorUsdc")]?.pubkey.toBase58(), usdcAta.toBase58());
  });

  it("release_reserve: 서명 계정이 없다(누구나 부르는 크랭크)", () => {
    const ix = releaseReserveIx({ lease });
    assert.equal(ix.keys.filter((k) => k.isSigner).length, 0);
    assert.ok(ix.keys.some((k) => k.pubkey.equals(TOKEN_PROGRAM_ID)));
  });
});

describe("계정 읽기", () => {
  it("미입금 회차는 paidAt이 null이다", async () => {
    const leaseAsset = addrs.leaseAsset;
    const encode = (status: object, paidAt: number) =>
      coder.accounts.encode("paymentRound", {
        leaseAsset,
        round: 5,
        bump: 255,
        status,
        dueTs: new BN(1_700_000_000),
        paidAt: new BN(paidAt),
        recordedAt: new BN(1_700_900_000),
        amount: new BN(0),
        toDividend: new BN(0),
        toReserve: new BN(0),
        consecutiveNormal: 0,
      });
    const missed = decodePaymentRound(leaseAsset, await encode({ missed: {} }, 0));
    assert.equal(missed.status, "missed");
    assert.equal(missed.paidAt, null);
    assert.equal(missed.round, 5);
    // 브라우저처럼 Buffer가 아닌 Uint8Array로 넘겨도 읽는다
    const late = decodePaymentRound(leaseAsset, new Uint8Array(await encode({ late: {} }, 1_700_700_000)));
    assert.equal(late.status, "late");
    assert.equal(late.paidAt, 1_700_700_000);
  });
});

describe("화면용 계산(math.rs와 같은 식)", () => {
  const rules = { firstDueTs: 1_000_000, periodSecs: 30 * 86_400, lateGracePeriodSecs: 7 * 86_400, lateReserveBps: 3_000 };

  it("마감 + 7일까지는 정상, 넘기면 지연", () => {
    const due1 = rules.firstDueTs + rules.periodSecs;
    assert.equal(previewRoundStatus(rules, 1, due1 + 7 * 86_400), "normal");
    assert.equal(previewRoundStatus(rules, 1, due1 + 7 * 86_400 + 1), "late");
  });

  it("지연 회차는 30%를 유보하고 유보는 내림한다", () => {
    assert.deepEqual(splitPayment(rules, 1_000_000_000n, "late"), { toDividend: 700_000_000n, toReserve: 300_000_000n });
    assert.deepEqual(splitPayment(rules, 3n, "late"), { toDividend: 3n, toReserve: 0n });
    assert.deepEqual(splitPayment(rules, 1_000n, "normal"), { toDividend: 1_000n, toReserve: 0n });
  });

  it("claim 가능액은 내림하고 받은 만큼 뺀다", () => {
    const acc = (700_000_000n * 1_000_000_000_000n) / 3n;
    assert.equal(claimableAmount({ accDividendPerToken: acc }, { tokens: 3n, totalClaimed: 0n }), 699_999_999n);
    assert.equal(claimableAmount({ accDividendPerToken: acc }, { tokens: 3n, totalClaimed: 699_999_999n }), 0n);
  });

  it("해제 조건: 정상 2회 연속, 또는 만기", () => {
    const base = { releaseAfterNormalRounds: 2, reserveBalance: 5n, nextRound: 3, totalRounds: 12 };
    assert.equal(normalRoundsUntilRelease({ ...base, consecutiveNormal: 1 }), 1);
    assert.equal(canReleaseReserve({ ...base, consecutiveNormal: 1 }), false);
    assert.equal(canReleaseReserve({ ...base, consecutiveNormal: 2 }), true);
    assert.equal(canReleaseReserve({ ...base, consecutiveNormal: 2, reserveBalance: 0n }), false);
    assert.equal(canReleaseReserve({ ...base, consecutiveNormal: 0, nextRound: 12 }), true);
  });
});
