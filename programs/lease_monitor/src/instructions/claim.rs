use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount};

use crate::{
    constants::*,
    error::LeaseError,
    events::DividendClaimed,
    math,
    state::{InvestorRecord, LeaseAsset},
};

/// 투자자가 쌓인 배당(풀린 Reserve 포함)을 배당 금고에서 받는다.
/// 받을 몫 = 보유 SBL × 1개당 누적 배당 − 이미 받은 것.
#[derive(Accounts)]
pub struct Claim<'info> {
    pub investor: Signer<'info>,

    #[account(
        mut,
        has_one = usdc_mint,
        has_one = vault,
    )]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    #[account(
        mut,
        seeds = [INVESTOR_SEED, lease_asset.key().as_ref(), investor.key().as_ref()],
        bump = investor_record.bump,
    )]
    pub investor_record: Box<Account<'info, InvestorRecord>>,

    pub usdc_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = investor,
    )]
    pub investor_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_claim(ctx: Context<Claim>) -> Result<()> {
    let lease = &ctx.accounts.lease_asset;
    let record = &ctx.accounts.investor_record;
    let amount = math::claimable(
        record.tokens,
        lease.acc_dividend_per_token,
        record.total_claimed,
    )?;
    require!(amount > 0, LeaseError::NothingToClaim);

    let lease_id_bytes = lease.lease_id.to_le_bytes();
    let bump = [lease.bump];
    let seeds: &[&[u8]] = &[
        LEASE_ASSET_SEED,
        lease.authority.as_ref(),
        &lease_id_bytes,
        &bump,
    ];
    token::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            token::TransferChecked {
                from: ctx.accounts.vault.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.investor_usdc.to_account_info(),
                authority: ctx.accounts.lease_asset.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.usdc_mint.decimals,
    )?;

    let next_round = ctx.accounts.lease_asset.next_round;
    let record = &mut ctx.accounts.investor_record;
    record.total_claimed = record
        .total_claimed
        .checked_add(amount)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    record.claimed_through_round = next_round;

    let lease = &mut ctx.accounts.lease_asset;
    lease.total_claimed = lease
        .total_claimed
        .checked_add(amount)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;

    emit!(DividendClaimed {
        lease_asset: lease.key(),
        investor: record.investor,
        amount,
        claimed_through_round: next_round,
    });
    Ok(())
}
