// 지금은 `anchor init`이 만든 카운터 예시 그대로다(DES-842 뼈대).
// LeaseAsset·Vault·Reserve·InvestorRecord와 subscribe·deposit_lease_payment 등은
// 온체인 프로그램 이슈에서 이 예시를 바꿔 넣는다 (docs/HANDOFF.md 6절).
pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("mq4CWMh5nD5MfBPtBN6HhDczE6FqxRfrR8hqG9sGM5d");

#[program]
pub mod lease_monitor {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        crate::instructions::initialize::handle_initialize(ctx)
    }

    pub fn increment(ctx: Context<Increment>) -> Result<()> {
        crate::instructions::increment::handle_increment(ctx)
    }
}
