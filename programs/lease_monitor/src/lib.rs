//! Busan Voyage 리스 프로그램 (DES-868).
//! 스크러버 리스채권 토큰(SBL)의 청약, 리스료 입금(정상/지연/미입금 판정), 배당 claim,
//! 유보(Reserve) 해제를 담는다. 돈 흐름과 규칙은 docs/HANDOFF.md 4·5-2·6절.
//! 규칙 값(지연 7일·유보 30%·해제 N=2)은 constants.rs 한 곳에 있다.
pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d");

#[program]
pub mod lease_monitor {
    use super::*;

    /// 리스 자산과 SBL 민트(Token-2022, 옮길 수 없음), 배당·유보 금고를 만든다. 운영자 서명.
    pub fn init_lease_asset(
        ctx: Context<InitLeaseAsset>,
        lease_id: u64,
        params: InitLeaseAssetParams,
    ) -> Result<()> {
        crate::instructions::init_lease_asset::handle_init_lease_asset(ctx, lease_id, params)
    }

    /// 투자자 지갑을 화이트리스트에 올린다. 운영자 서명.
    pub fn register_investor(ctx: Context<RegisterInvestor>, investor: Pubkey) -> Result<()> {
        crate::instructions::register_investor::handle_register_investor(ctx, investor)
    }

    /// 등록된 투자자가 USDC를 내고 SBL을 받는다. 첫 회차 기록 전에만.
    pub fn subscribe(ctx: Context<Subscribe>, token_amount: u64) -> Result<()> {
        crate::instructions::subscribe::handle_subscribe(ctx, token_amount)
    }

    /// 리스료 한 회차를 기록하고 정상/지연/미입금을 판정해 배당·유보로 나눈다. 운영자 서명.
    pub fn deposit_lease_payment(
        ctx: Context<DepositLeasePayment>,
        round: u32,
        amount: u64,
        paid_at: i64,
    ) -> Result<()> {
        crate::instructions::deposit_lease_payment::handle_deposit_lease_payment(
            ctx, round, amount, paid_at,
        )
    }

    /// 투자자가 쌓인 배당을 받는다.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        crate::instructions::claim::handle_claim(ctx)
    }

    /// 정상 입금 N회 연속이거나 만기면 유보분을 배당으로 푼다. 누구나 부를 수 있다.
    pub fn release_reserve(ctx: Context<ReleaseReserve>) -> Result<()> {
        crate::instructions::release_reserve::handle_release_reserve(ctx)
    }
}
