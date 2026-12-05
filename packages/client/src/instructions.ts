// instruction 빌더. 모두 web3.js v1 TransactionInstruction을 돌려준다.
// RPC를 부르지 않고 Keypair·AnchorProvider도 쓰지 않으므로 브라우저 지갑 어댑터가
// `new Transaction().add(ix)`에 넣어 서명하면 된다.
import { BN } from "@anchor-lang/core";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";

import { coder } from "./accounts.js";
import { LEASE_MONITOR_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "./constants.js";
import { IDL } from "./idl/index.js";
import {
  deriveLeaseAddresses,
  findInvestorRecordPda,
  findPaymentRoundPda,
  getAssociatedTokenAddress,
} from "./pda.js";

type IxName = (typeof IDL)["instructions"][number]["name"];

/** IDL의 계정 순서·서명·쓰기 표시대로 keys를 만든다. 고정 주소(프로그램 등)는 IDL 값을 쓴다. */
function buildInstruction(
  name: IxName,
  args: Record<string, unknown>,
  accounts: Record<string, PublicKey>,
): TransactionInstruction {
  const def = IDL.instructions.find((ix) => ix.name === name);
  if (!def) throw new Error(`IDL에 ${name} instruction이 없다`);
  const keys = def.accounts.map((acc) => {
    const fixed = "address" in acc ? (acc.address as string) : undefined;
    const pubkey = accounts[acc.name] ?? (fixed ? new PublicKey(fixed) : undefined);
    if (!pubkey) throw new Error(`${name}: ${acc.name} 계정이 빠졌다`);
    return {
      pubkey,
      isSigner: "signer" in acc && acc.signer === true,
      isWritable: "writable" in acc && acc.writable === true,
    };
  });
  return new TransactionInstruction({
    programId: LEASE_MONITOR_PROGRAM_ID,
    keys,
    data: coder.instruction.encode(name, args),
  });
}

/** 빌더가 쓰는 리스 자산 주소들. fetchLeaseAsset 결과를 그대로 넘겨도 된다. */
export interface LeaseRef {
  address: PublicKey;
  authority: PublicKey;
  usdcMint: PublicKey;
  sblMint: PublicKey;
  vault: PublicKey;
  reserve: PublicKey;
  proceedsAccount: PublicKey;
}

export interface InitLeaseAssetParams {
  vesselName: string;
  vesselImo: number;
  /** SBL 1개 가격(USDC 기본 단위). */
  unitPrice: bigint;
  /** 모집 한도(SBL 개수). */
  maxSupply: bigint;
  /** 0회차 마감일(유닉스 초). */
  firstDueTs: number;
  /** 회차 간격(초). */
  periodSecs: number;
  totalRounds: number;
}

/** 운영자: 리스 자산·SBL 민트·금고를 만든다. 돌려준 주소들은 PDA라 다시 구할 수도 있다. */
export function initLeaseAssetIx(input: {
  authority: PublicKey;
  leaseId: bigint | number;
  usdcMint: PublicKey;
  /** 청약 대금을 받을 운영자 USDC 계좌. */
  proceedsAccount: PublicKey;
  params: InitLeaseAssetParams;
}): { ix: TransactionInstruction; leaseAsset: PublicKey; sblMint: PublicKey; vault: PublicKey; reserve: PublicKey } {
  const addrs = deriveLeaseAddresses(input.authority, input.leaseId);
  const p = input.params;
  const ix = buildInstruction(
    "initLeaseAsset",
    {
      leaseId: new BN(input.leaseId.toString()),
      params: {
        vesselName: p.vesselName,
        vesselImo: p.vesselImo,
        unitPrice: new BN(p.unitPrice.toString()),
        maxSupply: new BN(p.maxSupply.toString()),
        firstDueTs: new BN(p.firstDueTs),
        periodSecs: new BN(p.periodSecs),
        totalRounds: p.totalRounds,
      },
    },
    {
      authority: input.authority,
      leaseAsset: addrs.leaseAsset,
      usdcMint: input.usdcMint,
      sblMint: addrs.sblMint,
      vault: addrs.vault,
      reserve: addrs.reserve,
      proceedsAccount: input.proceedsAccount,
    },
  );
  return { ix, ...addrs };
}

/** 운영자: 투자자 지갑을 화이트리스트에 올린다. */
export function registerInvestorIx(input: {
  authority: PublicKey;
  leaseAsset: PublicKey;
  investor: PublicKey;
}): TransactionInstruction {
  return buildInstruction(
    "registerInvestor",
    { investor: input.investor },
    {
      authority: input.authority,
      leaseAsset: input.leaseAsset,
      investorRecord: findInvestorRecordPda(input.leaseAsset, input.investor)[0],
    },
  );
}

/**
 * 투자자: USDC를 내고 SBL을 받는다. 낼 USDC = tokenAmount × lease.unitPrice.
 * SBL 연관 토큰 계좌가 없으면 프로그램이 만든다(투자자가 rent를 낸다).
 */
export function subscribeIx(input: {
  lease: LeaseRef;
  investor: PublicKey;
  tokenAmount: bigint;
  /** 기본값: 투자자의 USDC 연관 토큰 계좌. */
  investorUsdc?: PublicKey;
}): TransactionInstruction {
  const { lease, investor } = input;
  return buildInstruction(
    "subscribe",
    { tokenAmount: new BN(input.tokenAmount.toString()) },
    {
      investor,
      leaseAsset: lease.address,
      investorRecord: findInvestorRecordPda(lease.address, investor)[0],
      usdcMint: lease.usdcMint,
      sblMint: lease.sblMint,
      investorUsdc: input.investorUsdc ?? getAssociatedTokenAddress(lease.usdcMint, investor, TOKEN_PROGRAM_ID),
      investorSbl: getAssociatedTokenAddress(lease.sblMint, investor, TOKEN_2022_PROGRAM_ID),
      proceedsAccount: lease.proceedsAccount,
    },
  );
}

/**
 * 운영자: 리스료 한 회차를 기록한다. round는 lease.nextRound여야 한다.
 * amount = 0이면 미입금(마감일 + 유예가 지난 뒤에만). paidAt은 선사가 낸 시각(유닉스 초).
 */
export function depositLeasePaymentIx(input: {
  lease: LeaseRef;
  round: number;
  amount: bigint;
  paidAt: number;
  /** 기본값: 운영자의 USDC 연관 토큰 계좌. */
  authorityUsdc?: PublicKey;
}): TransactionInstruction {
  const { lease } = input;
  return buildInstruction(
    "depositLeasePayment",
    {
      round: input.round,
      amount: new BN(input.amount.toString()),
      paidAt: new BN(input.paidAt),
    },
    {
      authority: lease.authority,
      leaseAsset: lease.address,
      paymentRound: findPaymentRoundPda(lease.address, input.round)[0],
      usdcMint: lease.usdcMint,
      authorityUsdc:
        input.authorityUsdc ?? getAssociatedTokenAddress(lease.usdcMint, lease.authority, TOKEN_PROGRAM_ID),
      vault: lease.vault,
      reserve: lease.reserve,
    },
  );
}

/** 투자자: 쌓인 배당(풀린 Reserve 포함)을 받는다. */
export function claimIx(input: {
  lease: LeaseRef;
  investor: PublicKey;
  /** 기본값: 투자자의 USDC 연관 토큰 계좌. */
  investorUsdc?: PublicKey;
}): TransactionInstruction {
  const { lease, investor } = input;
  return buildInstruction(
    "claim",
    {},
    {
      investor,
      leaseAsset: lease.address,
      investorRecord: findInvestorRecordPda(lease.address, investor)[0],
      usdcMint: lease.usdcMint,
      vault: lease.vault,
      investorUsdc: input.investorUsdc ?? getAssociatedTokenAddress(lease.usdcMint, investor, TOKEN_PROGRAM_ID),
    },
  );
}

/** 누구나: 정상 입금 N회 연속이거나 만기면 유보분을 배당으로 푼다. 서명 계정이 없다(수수료 낸 지갑만 서명). */
export function releaseReserveIx(input: { lease: LeaseRef }): TransactionInstruction {
  const { lease } = input;
  return buildInstruction(
    "releaseReserve",
    {},
    {
      leaseAsset: lease.address,
      usdcMint: lease.usdcMint,
      vault: lease.vault,
      reserve: lease.reserve,
    },
  );
}
