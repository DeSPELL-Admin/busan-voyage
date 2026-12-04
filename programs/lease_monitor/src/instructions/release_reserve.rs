use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount};

use crate::{
    constants::*,
    error::LeaseError,
    events::ReserveReleased,
    math,
    state::LeaseAsset,
};

/// 정상 입금이 정해진 횟수만큼 이어지면 유보 금고 전부를 배당 금고로 옮기고
/// 보유자 몫(1개당 누적 배당)에 더한다. 투자자는 claim으로 받는다.
/// 리스 만기(마지막 회차까지 기록됨) 뒤에는 연속 조건 없이 풀 수 있다. 더 올 회차가 없어
/// 조건을 채울 길이 없으므로, 남은 유보가 금고에 묶이지 않고 투자자에게 돌아간다.
///
/// 서명 권한이 없는 크랭크다: 조건이 맞은 뒤에는 누구나(투자자 화면의 단추 포함) 부를 수 있어
/// 발행사가 해제를 미루거나 거부할 수 없다(HANDOFF 5-2). 다만 회차 기록(deposit_lease_payment)은
/// 운영자만 하므로, 운영자가 기록을 멈추면 조건도 만기도 오지 않아 Reserve는 금고에 남는다.
#[derive(Accounts)]
pub struct ReleaseReserve<'info> {
    #[account(
        mut,
        has_one = usdc_mint,
        has_one = vault,
        has_one = reserve,
    )]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    pub usdc_mint: Box<Account<'info, Mint>>,

    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub reserve: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handle_release_reserve(ctx: Context<ReleaseReserve>) -> Result<()> {
    let lease = &ctx.accounts.lease_asset;
    let term_ended = lease.next_round >= lease.total_rounds;
    require!(
        lease.consecutive_normal >= lease.release_after_normal_rounds || term_ended,
        LeaseError::ReleaseConditionNotMet
    );
    let amount = lease.reserve_balance;
    require!(amount > 0, LeaseError::NothingToRelease);
    let acc_add = math::acc_increment(amount, lease.tokens_sold)?;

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
                from: ctx.accounts.reserve.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.lease_asset.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        ctx.accounts.usdc_mint.decimals,
    )?;

    let lease = &mut ctx.accounts.lease_asset;
    lease.reserve_balance = 0;
    lease.acc_dividend_per_token = lease
        .acc_dividend_per_token
        .checked_add(acc_add)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    lease.total_reserve_released = lease
        .total_reserve_released
        .checked_add(amount)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;

    emit!(ReserveReleased {
        lease_asset: lease.key(),
        amount,
        consecutive_normal: lease.consecutive_normal,
        term_ended,
    });
    Ok(())
}
