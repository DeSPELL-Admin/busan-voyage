use anchor_lang::prelude::*;

// ── 배당·유보 규칙 (DES-868 기본안, 나중에 확인) ─────────────────────────────
// 사람이 값을 바꾸면 여기만 고친다. init_lease_asset이 이 값을 LeaseAsset에 적어 두므로,
// 이미 만든 리스 자산의 규칙은 나중에 상수를 바꿔도 달라지지 않는다(규칙을 임의로 못 바꾼다).

/// 회차 마감일 뒤 이 시간(초)을 넘겨 입금되면 「지연」이다. 7일.
#[constant]
pub const LATE_GRACE_PERIOD_SECS: i64 = 7 * 24 * 60 * 60;

/// 지연 회차에서 Reserve로 유보하는 비율(bp). 3000 = 30%, 즉시 배당 70%.
#[constant]
pub const LATE_RESERVE_BPS: u16 = 3_000;

/// 이 횟수만큼 정상 입금이 이어지면 누구나 release_reserve를 부를 수 있다.
#[constant]
pub const RELEASE_AFTER_NORMAL_ROUNDS: u32 = 2;

pub const BPS_DENOMINATOR: u64 = 10_000;

// ── 토큰 ────────────────────────────────────────────────────────────────────

/// SBL 토큰 소수 자릿수. 0이면 토큰 1개가 리스채권 한 단위다(가격은 USDC 기본 단위).
#[constant]
pub const SBL_DECIMALS: u8 = 0;

/// 토큰 1개당 누적 배당(acc_dividend_per_token)의 고정소수점 배율.
pub const ACC_PRECISION: u128 = 1_000_000_000_000;

pub const MAX_VESSEL_NAME_LEN: usize = 32;

// ── PDA seed ────────────────────────────────────────────────────────────────

#[constant]
pub const LEASE_ASSET_SEED: &[u8] = b"lease_asset";
#[constant]
pub const SBL_MINT_SEED: &[u8] = b"sbl_mint";
#[constant]
pub const VAULT_SEED: &[u8] = b"vault";
#[constant]
pub const RESERVE_SEED: &[u8] = b"reserve";
#[constant]
pub const INVESTOR_SEED: &[u8] = b"investor";
#[constant]
pub const ROUND_SEED: &[u8] = b"round";
