import { PublicKey, SystemProgram } from "@solana/web3.js";

import { RAW_IDL } from "./idl/index.js";

/** lease_monitor 프로그램 주소(IDL의 address). 로컬·devnet 같은 주소를 쓴다. */
export const LEASE_MONITOR_PROGRAM_ID = new PublicKey(RAW_IDL.address);

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);
export const SYSTEM_PROGRAM_ID = SystemProgram.programId;

/** Circle devnet USDC(SPL Token, 소수 6). */
export const DEVNET_USDC_MINT = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const USDC_DECIMALS = 6;

/** SBL 토큰 소수 자릿수(0: 토큰 1개 = 리스채권 한 단위). programs/lease_monitor/src/constants.rs와 같다. */
export const SBL_DECIMALS = 0;

/** 1개당 누적 배당의 고정소수점 배율. constants.rs의 ACC_PRECISION과 같다. */
export const ACC_PRECISION = 1_000_000_000_000n;
export const BPS_DENOMINATOR = 10_000n;

/** PDA seed. constants.rs와 같다(시험이 IDL 상수와 맞는지 본다). */
export const SEEDS = {
  leaseAsset: "lease_asset",
  sblMint: "sbl_mint",
  vault: "vault",
  reserve: "reserve",
  investor: "investor",
  round: "round",
} as const;
