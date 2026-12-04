use anchor_lang::prelude::*;

use crate::constants::MAX_VESSEL_NAME_LEN;

/// 리스 자산 하나(선박 한 척의 스크러버 리스채권). 운영자(DB증권 역할)가 만든다.
/// PDA: [LEASE_ASSET_SEED, authority, lease_id(le u64)]
#[account]
#[derive(InitSpace)]
pub struct LeaseAsset {
    /// 운영자. 투자자 등록과 리스료 입금을 한다.
    pub authority: Pubkey,
    pub lease_id: u64,
    pub bump: u8,

    // 선박
    #[max_len(MAX_VESSEL_NAME_LEN)]
    pub vessel_name: String,
    pub vessel_imo: u32,

    // 토큰과 계좌
    /// 청약·배당에 쓰는 USDC(SPL Token) 민트.
    pub usdc_mint: Pubkey,
    /// SBL 토큰(Token-2022, NonTransferable) 민트. PDA [SBL_MINT_SEED, lease_asset].
    pub sbl_mint: Pubkey,
    /// 배당 금고(USDC). PDA [VAULT_SEED, lease_asset]. 투자자가 claim으로 받아 간다.
    pub vault: Pubkey,
    /// 유보 금고(USDC). PDA [RESERVE_SEED, lease_asset].
    pub reserve: Pubkey,
    /// 청약 대금을 받는 운영자 USDC 계좌.
    pub proceeds_account: Pubkey,

    // 청약 조건
    /// SBL 1개 가격(USDC 기본 단위).
    pub unit_price: u64,
    /// 모집 한도(SBL 개수).
    pub max_supply: u64,
    pub tokens_sold: u64,

    // 리스 조건: 회차 r의 마감일 = first_due_ts + r * period_secs
    pub first_due_ts: i64,
    pub period_secs: i64,
    pub total_rounds: u32,

    // 규칙(만들 때 constants.rs에서 옮겨 적음)
    pub late_grace_period_secs: i64,
    pub late_reserve_bps: u16,
    pub release_after_normal_rounds: u32,

    // 진행 상태
    /// 다음에 기록할 회차 번호(= 기록된 회차 수). 0이 아니면 청약이 닫힌다.
    pub next_round: u32,
    /// 마지막으로 이어진 정상 입금 횟수. 지연·미입금이면 0으로 돌아간다.
    pub consecutive_normal: u32,
    /// SBL 1개당 누적 배당(USDC 기본 단위 × ACC_PRECISION). 풀린 Reserve도 여기에 더한다.
    pub acc_dividend_per_token: u128,
    /// 유보 금고에 쌓여 아직 풀리지 않은 금액.
    pub reserve_balance: u64,

    // 누계(화면용)
    pub total_subscribed_usdc: u64,
    pub total_deposited: u64,
    pub total_to_dividend: u64,
    pub total_to_reserve: u64,
    pub total_reserve_released: u64,
    pub total_claimed: u64,
}

/// 화이트리스트에 오른 투자자 한 명(리스 자산별).
/// PDA: [INVESTOR_SEED, lease_asset, investor]
#[account]
#[derive(InitSpace)]
pub struct InvestorRecord {
    pub lease_asset: Pubkey,
    pub investor: Pubkey,
    pub bump: u8,
    pub registered_at: i64,
    /// 보유 SBL 개수(청약으로만 늘어난다. 토큰은 옮길 수 없다).
    pub tokens: u64,
    /// 누적 청약 금액(USDC 기본 단위). 연 한도 표시용.
    pub total_subscribed_usdc: u64,
    /// 지금까지 claim한 USDC.
    pub total_claimed: u64,
    /// 마지막 claim 때까지 기록된 회차 수. 이 번호 앞 회차의 배당은 받아 갔다.
    pub claimed_through_round: u32,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum RoundStatus {
    /// 마감일 + 유예 안에 들어옴: 100% 배당.
    Normal,
    /// 유예를 넘겨 들어옴: 70% 배당, 30% 유보.
    Late,
    /// 들어오지 않음: 배당 0, Reserve는 대신 지급하지 않고 그대로 둔다.
    Missed,
}

/// 리스료 회차 하나의 기록. 회차마다 PDA라 화면이 이 주소로 tx를 찾는다.
/// PDA: [ROUND_SEED, lease_asset, round(le u32)]
#[account]
#[derive(InitSpace)]
pub struct PaymentRound {
    pub lease_asset: Pubkey,
    pub round: u32,
    pub bump: u8,
    pub status: RoundStatus,
    pub due_ts: i64,
    /// 선사가 운영자 계좌에 낸 시각(운영자가 기록). 미입금이면 0.
    pub paid_at: i64,
    /// 이 회차를 온체인에 기록한 시각(블록 시계).
    pub recorded_at: i64,
    pub amount: u64,
    pub to_dividend: u64,
    pub to_reserve: u64,
    /// 이 회차를 기록한 뒤의 연속 정상 입금 횟수.
    pub consecutive_normal: u32,
}
