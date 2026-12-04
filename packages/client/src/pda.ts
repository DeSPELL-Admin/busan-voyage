import { PublicKey } from "@solana/web3.js";

import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  LEASE_MONITOR_PROGRAM_ID,
  SEEDS,
  TOKEN_PROGRAM_ID,
} from "./constants.js";

const utf8 = new TextEncoder();

function u64Le(value: bigint | number): Uint8Array {
  const big = BigInt(value);
  if (big < 0n || big > 0xffff_ffff_ffff_ffffn) {
    throw new RangeError(`u64 범위가 아니다: ${value}`);
  }
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, big, true);
  return out;
}

function u32Le(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new RangeError(`u32 범위가 아니다: ${value}`);
  }
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

/** 리스 자산. seeds = ["lease_asset", authority, lease_id(le u64)] */
export function findLeaseAssetPda(
  authority: PublicKey,
  leaseId: bigint | number,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.leaseAsset), authority.toBytes(), u64Le(leaseId)],
    programId,
  );
}

/** SBL 민트(Token-2022). seeds = ["sbl_mint", lease_asset] */
export function findSblMintPda(
  leaseAsset: PublicKey,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.sblMint), leaseAsset.toBytes()],
    programId,
  );
}

/** 배당 금고(USDC). seeds = ["vault", lease_asset] */
export function findVaultPda(
  leaseAsset: PublicKey,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.vault), leaseAsset.toBytes()],
    programId,
  );
}

/** 유보 금고(USDC). seeds = ["reserve", lease_asset] */
export function findReservePda(
  leaseAsset: PublicKey,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.reserve), leaseAsset.toBytes()],
    programId,
  );
}

/** 투자자 기록(화이트리스트). seeds = ["investor", lease_asset, investor] */
export function findInvestorRecordPda(
  leaseAsset: PublicKey,
  investor: PublicKey,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.investor), leaseAsset.toBytes(), investor.toBytes()],
    programId,
  );
}

/** 회차 기록. seeds = ["round", lease_asset, round(le u32)] */
export function findPaymentRoundPda(
  leaseAsset: PublicKey,
  round: number,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8.encode(SEEDS.round), leaseAsset.toBytes(), u32Le(round)],
    programId,
  );
}

/** 연관 토큰 계좌(ATA). USDC는 TOKEN_PROGRAM_ID, SBL은 TOKEN_2022_PROGRAM_ID를 넘긴다. */
export function getAssociatedTokenAddress(
  mint: PublicKey,
  owner: PublicKey,
  tokenProgramId: PublicKey = TOKEN_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), tokenProgramId.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

/** 운영자 주소와 lease_id로 리스 자산에 딸린 주소를 한 번에 구한다. */
export function deriveLeaseAddresses(
  authority: PublicKey,
  leaseId: bigint | number,
  programId: PublicKey = LEASE_MONITOR_PROGRAM_ID,
): { leaseAsset: PublicKey; sblMint: PublicKey; vault: PublicKey; reserve: PublicKey } {
  const [leaseAsset] = findLeaseAssetPda(authority, leaseId, programId);
  return {
    leaseAsset,
    sblMint: findSblMintPda(leaseAsset, programId)[0],
    vault: findVaultPda(leaseAsset, programId)[0],
    reserve: findReservePda(leaseAsset, programId)[0],
  };
}
