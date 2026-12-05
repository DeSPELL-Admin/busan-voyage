use anchor_lang::prelude::*;

use crate::state::RoundStatus;

#[event]
pub struct LeaseAssetInitialized {
    pub lease_asset: Pubkey,
    pub authority: Pubkey,
    pub sbl_mint: Pubkey,
    pub usdc_mint: Pubkey,
}

#[event]
pub struct InvestorRegistered {
    pub lease_asset: Pubkey,
    pub investor: Pubkey,
}

#[event]
pub struct Subscribed {
    pub lease_asset: Pubkey,
    pub investor: Pubkey,
    pub token_amount: u64,
    pub usdc_paid: u64,
}

#[event]
pub struct LeasePaymentDeposited {
    pub lease_asset: Pubkey,
    pub round: u32,
    pub status: RoundStatus,
    pub amount: u64,
    pub to_dividend: u64,
    pub to_reserve: u64,
    pub consecutive_normal: u32,
    pub reserve_balance: u64,
}

#[event]
pub struct DividendClaimed {
    pub lease_asset: Pubkey,
    pub investor: Pubkey,
    pub amount: u64,
    pub claimed_through_round: u32,
}

#[event]
pub struct ReserveReleased {
    pub lease_asset: Pubkey,
    pub amount: u64,
    pub consecutive_normal: u32,
    /// 만기라서 풀렸는지(연속 정상 조건 대신).
    pub term_ended: bool,
}
