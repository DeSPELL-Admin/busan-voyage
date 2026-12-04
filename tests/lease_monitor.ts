// lease_monitor 데모 시나리오 시험 (DES-868). `anchor test --validator legacy`로 돈다.
// 거래는 모두 packages/client SDK의 빌더로 만들고, 상태는 SDK의 읽기 함수로 확인한다.
// 데모 순서(HANDOFF 9절): 청약 → 정상 입금·claim → 지연 입금(70/30) → 정상 2회 → release_reserve → 미입금
//
// Node 24의 mocha는 이 파일을 ts-node 대신 Node 자체 타입 지우기(ESM)로 먼저 읽는다. 그래서 타입만 쓰는
// import는 `type`을 붙이고, chai는 기본 내보내기로 받고, __dirname을 쓰지 않는다. 타입 검사는
// Anchor.toml의 test 스크립트가 `tsc -p tsconfig.json --noEmit`으로 따로 한다.
import * as anchor from "@anchor-lang/core";
import {
  createAccount,
  createMint,
  createTransferCheckedInstruction,
  getAccount,
  getMint,
  getNonTransferable,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_2022_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  type PublicKey,
  sendAndConfirmTransaction,
  type Signer,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import chai from "chai";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import * as sdk from "../packages/client/dist/index.js";

const DAY = 86_400;
const USDC = 1_000_000n; // 1 USDC = 10^6 기본 단위
const UNIT_PRICE = 100n * USDC; // SBL 1개 = 100 USDC
const PAYMENT = 1_000n * USDC; // 한 회차 리스료 1,000 USDC

const { expect } = chai;
const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);
// 모든 읽기·확인을 confirmed로 맞춘다. provider 기본값(processed)으로 만든 계정은 다음 거래의
// confirmed 시뮬레이션에서 아직 안 보일 수 있다.
const connection = new Connection(provider.connection.rpcEndpoint, "confirmed");
const operator = (provider.wallet as anchor.Wallet).payer;

async function send(ixs: TransactionInstruction[], signers: Signer[]): Promise<string> {
  // 첫 서명자가 수수료를 낸다(투자자 지갑이 직접 보내는 것과 같은 꼴).
  return sendAndConfirmTransaction(connection, new Transaction().add(...ixs), signers, {
    commitment: "confirmed",
  });
}

/** 거래가 실패하고 로그에 `pattern`이 나오는지 본다. */
async function expectFailure(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  let failed = false;
  try {
    await promise;
  } catch (e) {
    failed = true;
    const err = e as { message?: string; logs?: string[]; transactionLogs?: string[] };
    const text = [err.message ?? "", ...(err.logs ?? err.transactionLogs ?? [])].join("\n");
    expect(text, text).to.match(pattern);
  }
  expect(failed, `실패해야 하는데 성공했다 (${pattern})`).to.equal(true);
}

async function airdrop(to: PublicKey, sol = 2): Promise<void> {
  const sig = await connection.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
}

async function chainNow(): Promise<number> {
  const slot = await connection.getSlot("confirmed");
  const t = await connection.getBlockTime(slot);
  if (t === null) throw new Error("블록 시각을 못 읽었다");
  return t;
}

async function usdcBalance(account: PublicKey): Promise<bigint> {
  return (await getAccount(connection, account, "confirmed")).amount;
}

async function lease(address: PublicKey): Promise<sdk.LeaseAssetState> {
  const state = await sdk.fetchLeaseAsset(connection, address, "confirmed");
  if (!state) throw new Error("리스 자산이 없다");
  return state;
}

async function investorRecord(leaseAsset: PublicKey, investor: PublicKey): Promise<sdk.InvestorRecordState> {
  const record = await sdk.fetchInvestorRecord(connection, leaseAsset, investor, "confirmed");
  if (!record) throw new Error("투자자 기록이 없다");
  return record;
}

async function paymentRound(leaseAsset: PublicKey, round: number): Promise<sdk.PaymentRoundState> {
  const rounds = await sdk.fetchPaymentRounds(connection, leaseAsset, round + 1, "confirmed");
  const found = rounds.find((r) => r.round === round);
  if (!found) throw new Error(`${round}회차 기록이 없다`);
  return found;
}

interface Investor {
  name: string;
  kp: Keypair;
  usdc: PublicKey;
}

/** USDC 흉내 민트(클래식 SPL Token, 소수 6)를 만들고 운영자에게 넉넉히 찍는다. */
async function setupUsdc(): Promise<{ usdcMint: PublicKey; operatorUsdc: PublicKey; proceeds: PublicKey }> {
  const usdcMint = await createMint(connection, operator, operator.publicKey, null, 6);
  const operatorUsdc = (await getOrCreateAssociatedTokenAccount(connection, operator, usdcMint, operator.publicKey))
    .address;
  await mintTo(connection, operator, usdcMint, operatorUsdc, operator, 100_000n * USDC);
  // 청약 대금 계좌는 운영자 소유의 별도 USDC 계좌(입금용 계좌와 섞이지 않게)
  const proceeds = await createAccount(connection, operator, usdcMint, operator.publicKey, Keypair.generate());
  return { usdcMint, operatorUsdc, proceeds };
}

async function newInvestor(name: string, usdcMint: PublicKey, usdc = 10_000n * USDC): Promise<Investor> {
  const kp = Keypair.generate();
  await airdrop(kp.publicKey);
  const account = (await getOrCreateAssociatedTokenAccount(connection, operator, usdcMint, kp.publicKey)).address;
  await mintTo(connection, operator, usdcMint, account, operator, usdc);
  return { name, kp, usdc: account };
}

async function createLease(input: {
  leaseId: bigint;
  usdcMint: PublicKey;
  proceeds: PublicKey;
  firstDueTs: number;
  totalRounds: number;
  maxSupply?: bigint;
}): Promise<sdk.LeaseAssetState> {
  const { ix, leaseAsset } = sdk.initLeaseAssetIx({
    authority: operator.publicKey,
    leaseId: input.leaseId,
    usdcMint: input.usdcMint,
    proceedsAccount: input.proceeds,
    params: {
      vesselName: "Haeundae Star",
      vesselImo: 9_876_543,
      unitPrice: UNIT_PRICE,
      maxSupply: input.maxSupply ?? 1_000n,
      firstDueTs: input.firstDueTs,
      periodSecs: 30 * DAY,
      totalRounds: input.totalRounds,
    },
  });
  await send([ix], [operator]);
  return lease(leaseAsset);
}

async function register(l: sdk.LeaseAssetState, investor: PublicKey): Promise<void> {
  await send(
    [sdk.registerInvestorIx({ authority: operator.publicKey, leaseAsset: l.address, investor })],
    [operator],
  );
}

async function subscribe(l: sdk.LeaseAssetState, inv: Investor, tokenAmount: bigint): Promise<string> {
  return send([sdk.subscribeIx({ lease: l, investor: inv.kp.publicKey, tokenAmount })], [inv.kp]);
}

async function deposit(l: sdk.LeaseAssetState, round: number, amount: bigint, paidAt: number): Promise<string> {
  return send([sdk.depositLeasePaymentIx({ lease: l, round, amount, paidAt })], [operator]);
}

async function claim(l: sdk.LeaseAssetState, inv: Investor): Promise<string> {
  return send([sdk.claimIx({ lease: l, investor: inv.kp.publicKey })], [inv.kp]);
}

describe("SDK와 IDL", () => {
  it("packages/client의 IDL이 방금 빌드한 target/idl과 같다", () => {
    const built = JSON.parse(readFileSync(resolve("target/idl/lease_monitor.json"), "utf8"));
    expect(sdk.RAW_IDL).to.deep.equal(built);
  });

  it("SDK의 PDA seed와 규칙 상수가 프로그램 상수와 같다", () => {
    const constants = new Map(sdk.RAW_IDL.constants.map((c) => [c.name, c.value]));
    const bytes = (s: string) => JSON.stringify([...Buffer.from(s)]).replace(/,/g, ", ");
    expect(constants.get("LEASE_ASSET_SEED")).to.equal(bytes(sdk.SEEDS.leaseAsset));
    expect(constants.get("SBL_MINT_SEED")).to.equal(bytes(sdk.SEEDS.sblMint));
    expect(constants.get("VAULT_SEED")).to.equal(bytes(sdk.SEEDS.vault));
    expect(constants.get("RESERVE_SEED")).to.equal(bytes(sdk.SEEDS.reserve));
    expect(constants.get("INVESTOR_SEED")).to.equal(bytes(sdk.SEEDS.investor));
    expect(constants.get("ROUND_SEED")).to.equal(bytes(sdk.SEEDS.round));
    expect(constants.get("SBL_DECIMALS")).to.equal(String(sdk.SBL_DECIMALS));
    expect(constants.get("LATE_GRACE_PERIOD_SECS")).to.equal("604800");
    expect(constants.get("LATE_RESERVE_BPS")).to.equal("3000");
    expect(constants.get("RELEASE_AFTER_NORMAL_ROUNDS")).to.equal("2");
  });
});

describe("데모 시나리오: 청약 → 정상 → 지연 → 해제 → 미입금", () => {
  let usdcMint: PublicKey;
  let operatorUsdc: PublicKey;
  let proceeds: PublicKey;
  let l: sdk.LeaseAssetState;
  let alice: Investor; // 6개
  let bob: Investor; // 4개
  let mallory: Investor; // 등록 안 된 지갑
  // 마감일이 모두 과거가 되게 0회차 마감을 400일 전으로 둔다. 지연 판정은 선사 입금 시각(paidAt)으로 한다.
  let firstDueTs: number;
  const due = (round: number) => sdk.dueTs(l, round);
  const ON_TIME = (round: number) => due(round); // 마감일 당일 입금
  const LATE = (round: number) => due(round) + 7 * DAY + 3_600; // 마감 + 7일 + 1시간

  before(async () => {
    ({ usdcMint, operatorUsdc, proceeds } = await setupUsdc());
    firstDueTs = (await chainNow()) - 400 * DAY;
    l = await createLease({ leaseId: 1n, usdcMint, proceeds, firstDueTs, totalRounds: 12 });
    alice = await newInvestor("alice", usdcMint);
    bob = await newInvestor("bob", usdcMint);
    mallory = await newInvestor("mallory", usdcMint);
    await register(l, alice.kp.publicKey);
    await register(l, bob.kp.publicKey);
  });

  it("리스 자산: SBL은 옮길 수 없는 Token-2022 민트이고 규칙 값이 자산에 적힌다", async () => {
    const mint = await getMint(connection, l.sblMint, "confirmed", TOKEN_2022_PROGRAM_ID);
    expect(mint.decimals).to.equal(0);
    expect(mint.mintAuthority?.toBase58()).to.equal(l.address.toBase58());
    expect(mint.freezeAuthority).to.equal(null);
    expect(getNonTransferable(mint)).to.not.equal(null);
    expect(l.lateGracePeriodSecs).to.equal(7 * DAY);
    expect(l.lateReserveBps).to.equal(3_000);
    expect(l.releaseAfterNormalRounds).to.equal(2);
    expect(l.vesselName).to.equal("Haeundae Star");
    expect(l.subscriptionOpen).to.equal(true);
    expect(await sdk.fetchInvestorRecord(connection, l.address, mallory.kp.publicKey)).to.equal(null);
  });

  it("1. 청약: 등록된 투자자가 USDC를 내고 SBL 토큰을 받는다", async () => {
    const proceedsBefore = await usdcBalance(proceeds);
    const aliceBefore = await usdcBalance(alice.usdc);

    await subscribe(l, alice, 6n);
    await subscribe(l, bob, 4n);

    expect(aliceBefore - (await usdcBalance(alice.usdc))).to.equal(600n * USDC);
    expect((await usdcBalance(proceeds)) - proceedsBefore).to.equal(1_000n * USDC);
    const aliceSbl = sdk.getAssociatedTokenAddress(l.sblMint, alice.kp.publicKey, sdk.TOKEN_2022_PROGRAM_ID);
    const bobSbl = sdk.getAssociatedTokenAddress(l.sblMint, bob.kp.publicKey, sdk.TOKEN_2022_PROGRAM_ID);
    expect((await getAccount(connection, aliceSbl, "confirmed", TOKEN_2022_PROGRAM_ID)).amount).to.equal(6n);
    expect((await getAccount(connection, bobSbl, "confirmed", TOKEN_2022_PROGRAM_ID)).amount).to.equal(4n);

    const rec = await investorRecord(l.address, alice.kp.publicKey);
    expect(rec.tokens).to.equal(6n);
    expect(rec.totalSubscribedUsdc).to.equal(600n * USDC);
    l = await lease(l.address);
    expect(l.tokensSold).to.equal(10n);
    expect(l.totalSubscribedUsdc).to.equal(1_000n * USDC);
  });

  it("1. 청약: 등록 안 된 지갑은 거절된다", async () => {
    const before = await usdcBalance(mallory.usdc);
    await expectFailure(subscribe(l, mallory, 1n), /AccountNotInitialized/);
    expect(await usdcBalance(mallory.usdc)).to.equal(before);
  });

  it("청약: SBL은 다른 지갑으로 옮길 수 없다(화이트리스트 밖으로 못 나간다)", async () => {
    const aliceSbl = sdk.getAssociatedTokenAddress(l.sblMint, alice.kp.publicKey, sdk.TOKEN_2022_PROGRAM_ID);
    const bobSbl = sdk.getAssociatedTokenAddress(l.sblMint, bob.kp.publicKey, sdk.TOKEN_2022_PROGRAM_ID);
    const ix = createTransferCheckedInstruction(
      aliceSbl,
      l.sblMint,
      bobSbl,
      alice.kp.publicKey,
      1n,
      0,
      [],
      TOKEN_2022_PROGRAM_ID,
    );
    await expectFailure(send([ix], [alice.kp]), /Transfer is disabled for this mint|NonTransferable|0x25/);
  });

  it("2. 정상 입금 회차: 100%가 배당으로 가고 Reserve는 0이다. 투자자가 claim한다", async () => {
    const vaultBefore = await usdcBalance(l.vault);
    await deposit(l, 0, PAYMENT, ON_TIME(0));

    const r0 = await paymentRound(l.address, 0);
    expect(r0.status).to.equal("normal");
    expect(r0.dueTs).to.equal(firstDueTs);
    expect(r0.paidAt).to.equal(ON_TIME(0));
    expect(r0.toDividend).to.equal(PAYMENT);
    expect(r0.toReserve).to.equal(0n);
    expect((await usdcBalance(l.vault)) - vaultBefore).to.equal(PAYMENT);
    expect(await usdcBalance(l.reserve)).to.equal(0n);

    l = await lease(l.address);
    expect(l.reserveBalance).to.equal(0n);
    expect(l.consecutiveNormal).to.equal(1);
    expect(l.subscriptionOpen).to.equal(false);

    const aliceRec = await investorRecord(l.address, alice.kp.publicKey);
    expect(sdk.claimableAmount(l, aliceRec)).to.equal(600n * USDC);

    const aliceBefore = await usdcBalance(alice.usdc);
    const bobBefore = await usdcBalance(bob.usdc);
    await claim(l, alice);
    await claim(l, bob);
    expect((await usdcBalance(alice.usdc)) - aliceBefore).to.equal(600n * USDC);
    expect((await usdcBalance(bob.usdc)) - bobBefore).to.equal(400n * USDC);
    expect(await usdcBalance(l.vault)).to.equal(0n);
    expect((await investorRecord(l.address, alice.kp.publicKey)).claimedThroughRound).to.equal(1);

    await expectFailure(claim(l, alice), /NothingToClaim/);
  });

  it("청약은 첫 회차가 기록된 뒤 닫힌다", async () => {
    await expectFailure(subscribe(l, alice, 1n), /SubscriptionClosed/);
  });

  it("3. 지연 입금 회차(마감 +7일 넘김): 70%가 배당, 30%가 Reserve로 간다", async () => {
    await deposit(l, 1, PAYMENT, LATE(1));

    const r1 = await paymentRound(l.address, 1);
    expect(r1.status).to.equal("late");
    expect(r1.toDividend).to.equal(700n * USDC);
    expect(r1.toReserve).to.equal(300n * USDC);
    expect(r1.consecutiveNormal).to.equal(0);
    expect(await usdcBalance(l.vault)).to.equal(700n * USDC);
    expect(await usdcBalance(l.reserve)).to.equal(300n * USDC);

    l = await lease(l.address);
    expect(l.reserveBalance).to.equal(300n * USDC);
    expect(l.consecutiveNormal).to.equal(0);
    const aliceRec = await investorRecord(l.address, alice.kp.publicKey);
    expect(sdk.claimableAmount(l, aliceRec)).to.equal(420n * USDC);
    expect(sdk.reserveShare(l, aliceRec)).to.equal(180n * USDC);
    expect(sdk.normalRoundsUntilRelease(l)).to.equal(2);

    await expectFailure(send([sdk.releaseReserveIx({ lease: l })], [mallory.kp]), /ReleaseConditionNotMet/);
  });

  it("4. 2회 연속 정상 입금 뒤 release_reserve로 보관분이 투자자에게 지급된다", async () => {
    await deposit(l, 2, PAYMENT, ON_TIME(2));
    l = await lease(l.address);
    expect(l.consecutiveNormal).to.equal(1);
    await expectFailure(send([sdk.releaseReserveIx({ lease: l })], [mallory.kp]), /ReleaseConditionNotMet/);

    await deposit(l, 3, PAYMENT, ON_TIME(3) - DAY);
    l = await lease(l.address);
    expect(l.consecutiveNormal).to.equal(2);
    expect(sdk.canReleaseReserve(l)).to.equal(true);

    // 권한 없는 크랭크: 리스와 아무 관계 없는 지갑(mallory)이 불러도 된다
    await send([sdk.releaseReserveIx({ lease: l })], [mallory.kp]);
    expect(await usdcBalance(l.reserve)).to.equal(0n);
    l = await lease(l.address);
    expect(l.reserveBalance).to.equal(0n);
    expect(l.totalReserveReleased).to.equal(300n * USDC);

    // 1회차 배당 70% + 2·3회차 100% + 풀린 30%를 보유 비율(6:4)대로
    const aliceBefore = await usdcBalance(alice.usdc);
    const bobBefore = await usdcBalance(bob.usdc);
    await claim(l, alice);
    await claim(l, bob);
    expect((await usdcBalance(alice.usdc)) - aliceBefore).to.equal((420n + 600n + 600n + 180n) * USDC);
    expect((await usdcBalance(bob.usdc)) - bobBefore).to.equal((280n + 400n + 400n + 120n) * USDC);
    expect(await usdcBalance(l.vault)).to.equal(0n);

    await expectFailure(send([sdk.releaseReserveIx({ lease: l })], [mallory.kp]), /NothingToRelease/);
  });

  it("5. 미입금 회차: 배당 0, Reserve는 대신 지급하지 않고 그대로 유지된다", async () => {
    // 지연 회차로 Reserve를 다시 쌓아 둔다(300 USDC)
    await deposit(l, 4, PAYMENT, LATE(4));
    l = await lease(l.address);
    expect(l.reserveBalance).to.equal(300n * USDC);
    const vaultBefore = await usdcBalance(l.vault);
    const accBefore = l.accDividendPerToken;
    const operatorBefore = await usdcBalance(operatorUsdc);

    await deposit(l, 5, 0n, 0);

    const r5 = await paymentRound(l.address, 5);
    expect(r5.status).to.equal("missed");
    expect(r5.amount).to.equal(0n);
    expect(r5.toDividend).to.equal(0n);
    expect(r5.toReserve).to.equal(0n);
    expect(r5.paidAt).to.equal(null);
    expect(await usdcBalance(l.reserve)).to.equal(300n * USDC);
    expect(await usdcBalance(l.vault)).to.equal(vaultBefore);
    expect(await usdcBalance(operatorUsdc)).to.equal(operatorBefore);

    l = await lease(l.address);
    expect(l.reserveBalance).to.equal(300n * USDC);
    expect(l.accDividendPerToken).to.equal(accBefore);
    expect(l.consecutiveNormal).to.equal(0);
    expect(l.nextRound).to.equal(6);
    await expectFailure(send([sdk.releaseReserveIx({ lease: l })], [mallory.kp]), /ReleaseConditionNotMet/);

    // 4회차 배당(70%)만 받을 수 있고, 미입금 회차는 아무것도 더하지 않는다
    const aliceRec = await investorRecord(l.address, alice.kp.publicKey);
    expect(sdk.claimableAmount(l, aliceRec)).to.equal(420n * USDC);
  });

  it("회차 목록을 SDK로 읽으면 데모 순서대로 정상·지연·정상·정상·지연·미입금이다", async () => {
    const rounds = await sdk.fetchPaymentRounds(connection, l.address, l.nextRound, "confirmed");
    expect(rounds.map((r) => r.status)).to.deep.equal(["normal", "late", "normal", "normal", "late", "missed"]);
    expect(rounds.map((r) => r.consecutiveNormal)).to.deep.equal([1, 0, 1, 2, 0, 0]);
  });
});

describe("지키는 것", () => {
  let usdcMint: PublicKey;
  let proceeds: PublicKey;
  let past: sdk.LeaseAssetState; // 마감일이 지난 리스
  let future: sdk.LeaseAssetState; // 0회차 마감이 내일인 리스
  let investor: Investor;
  let stranger: Investor;
  let now: number;

  before(async () => {
    ({ usdcMint, proceeds } = await setupUsdc());
    now = await chainNow();
    past = await createLease({ leaseId: 2n, usdcMint, proceeds, firstDueTs: now - 100 * DAY, totalRounds: 2 });
    future = await createLease({
      leaseId: 3n,
      usdcMint,
      proceeds,
      firstDueTs: now + DAY,
      totalRounds: 3,
      maxSupply: 5n,
    });
    investor = await newInvestor("investor", usdcMint);
    stranger = await newInvestor("stranger", usdcMint);
    for (const l of [past, future]) await register(l, investor.kp.publicKey);
    await subscribe(past, investor, 3n);
  });

  it("모집 한도를 넘는 청약은 거절된다", async () => {
    await expectFailure(subscribe(future, investor, 6n), /ExceedsMaxSupply/);
    await subscribe(future, investor, 5n);
  });

  it("운영자가 아닌 지갑은 투자자를 등록하거나 입금할 수 없다", async () => {
    await expectFailure(
      send(
        [sdk.registerInvestorIx({ authority: stranger.kp.publicKey, leaseAsset: past.address, investor: stranger.kp.publicKey })],
        [stranger.kp],
      ),
      /ConstraintHasOne|has one/i,
    );
    const forged = { ...past, authority: stranger.kp.publicKey };
    await expectFailure(
      send(
        [sdk.depositLeasePaymentIx({ lease: forged, round: 0, amount: PAYMENT, paidAt: now - 100 * DAY, authorityUsdc: stranger.usdc })],
        [stranger.kp],
      ),
      /ConstraintHasOne|has one/i,
    );
  });

  it("회차를 건너뛰거나 미래 입금 시각을 적을 수 없다", async () => {
    await expectFailure(deposit(past, 1, PAYMENT, now - 50 * DAY), /RoundOutOfOrder/);
    await expectFailure(deposit(past, 0, PAYMENT, now + DAY), /PaidAtInFuture/);
  });

  it("마감일 + 7일이 지나기 전에는 미입금으로 적을 수 없다", async () => {
    await expectFailure(deposit(future, 0, 0n, 0), /MissedTooEarly/);
  });

  it("다른 투자자의 배당을 대신 받아 갈 수 없다", async () => {
    // stranger가 investor의 기록으로 claim하려 해도 seeds가 서명자 주소로 묶여 있다
    const ix = sdk.claimIx({ lease: past, investor: stranger.kp.publicKey });
    ix.keys[2] = { ...ix.keys[2]!, pubkey: sdk.findInvestorRecordPda(past.address, investor.kp.publicKey)[0] };
    await expectFailure(send([ix], [stranger.kp]), /ConstraintSeeds|seeds constraint/i);
  });

  it("만기: 마지막 회차 뒤에는 연속 정상 조건 없이 남은 Reserve를 풀 수 있다", async () => {
    // 2회차짜리 리스: 두 회차 모두 지연 → 연속 정상 0, Reserve 600
    await deposit(past, 0, PAYMENT, past.firstDueTs + 8 * DAY);
    past = await lease(past.address);
    await expectFailure(send([sdk.releaseReserveIx({ lease: past })], [stranger.kp]), /ReleaseConditionNotMet/);
    await deposit(past, 1, PAYMENT, sdk.dueTs(past, 1) + 8 * DAY);
    past = await lease(past.address);
    expect(past.reserveBalance).to.equal(600n * USDC);
    expect(sdk.leaseTermEnded(past)).to.equal(true);
    expect(sdk.canReleaseReserve(past)).to.equal(true);
    await expectFailure(deposit(past, 2, PAYMENT, now), /LeaseTermEnded/);

    await send([sdk.releaseReserveIx({ lease: past })], [stranger.kp]);
    past = await lease(past.address);
    expect(past.reserveBalance).to.equal(0n);
    const expected = sdk.claimableAmount(past, await investorRecord(past.address, investor.kp.publicKey));
    const before = await usdcBalance(investor.usdc);
    await claim(past, investor);
    expect((await usdcBalance(investor.usdc)) - before).to.equal(expected);
    // 혼자 3개 전부를 들고 있으므로 거의 2,000 USDC 전부(배당 1,400 + 풀린 600). 1개당 누적을 내림하므로
    // 700/3처럼 나누어떨어지지 않으면 기본 단위 몇 개가 금고에 남고, 넣은 돈보다 많이 나가지는 않는다.
    const dust = 2_000n * USDC - expected;
    expect(dust >= 0n && dust < 3n, `남은 끝전 ${dust}`).to.equal(true);
    expect(await usdcBalance(past.vault)).to.equal(dust);
  });
});
