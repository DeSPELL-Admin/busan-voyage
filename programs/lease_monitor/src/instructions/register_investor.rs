use anchor_lang::prelude::*;

use crate::{
    constants::*,
    events::InvestorRegistered,
    state::{InvestorRecord, LeaseAsset},
};

/// 운영자가 KYC를 마친 지갑을 이 리스 자산의 화이트리스트에 올린다.
/// 등록된 지갑만 subscribe할 수 있다(InvestorRecord가 없으면 subscribe가 거절된다).
#[derive(Accounts)]
#[instruction(investor: Pubkey)]
pub struct RegisterInvestor<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(has_one = authority)]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    #[account(
        init,
        payer = authority,
        space = 8 + InvestorRecord::INIT_SPACE,
        seeds = [INVESTOR_SEED, lease_asset.key().as_ref(), investor.as_ref()],
        bump,
    )]
    pub investor_record: Box<Account<'info, InvestorRecord>>,

    pub system_program: Program<'info, System>,
}

pub fn handle_register_investor(ctx: Context<RegisterInvestor>, investor: Pubkey) -> Result<()> {
    let record = &mut ctx.accounts.investor_record;
    record.lease_asset = ctx.accounts.lease_asset.key();
    record.investor = investor;
    record.bump = ctx.bumps.investor_record;
    record.registered_at = Clock::get()?.unix_timestamp;
    record.tokens = 0;
    record.total_subscribed_usdc = 0;
    record.total_claimed = 0;
    record.claimed_through_round = 0;

    emit!(InvestorRegistered {
        lease_asset: record.lease_asset,
        investor,
    });
    Ok(())
}
