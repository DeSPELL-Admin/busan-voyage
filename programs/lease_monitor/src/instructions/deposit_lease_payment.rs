use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount};

use crate::{
    constants::*,
    error::LeaseError,
    events::LeasePaymentDeposited,
    math,
    state::{LeaseAsset, PaymentRound, RoundStatus},
};

/// 운영자가 선사에게 받은 리스료 한 회차를 금고에 넣는다(HANDOFF 4절 3단계).
/// 판정과 나누기는 프로그램이 한다:
/// - 정상(선사 입금일 ≤ 마감일 + 유예): 100% 배당 금고
/// - 지연(선사 입금일 > 마감일 + 유예): 70% 배당 금고, 30% 유보 금고
/// - 미입금(amount = 0, 블록 시계가 마감일 + 유예를 넘긴 뒤에만): 배당 0, 유보는 그대로
///
/// paid_at(선사가 운영자 계좌에 낸 시각)은 운영자가 기록한다. 선사는 오프체인 계좌로 내므로
/// 프로그램이 직접 볼 수 없다. 대신 미래 시각은 거절하고, 회차마다 PaymentRound에 공개로 남긴다.
#[derive(Accounts)]
#[instruction(round: u32)]
pub struct DepositLeasePayment<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        mut,
        has_one = authority,
        has_one = usdc_mint,
        has_one = vault,
        has_one = reserve,
    )]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    #[account(
        init,
        payer = authority,
        space = 8 + PaymentRound::INIT_SPACE,
        seeds = [ROUND_SEED, lease_asset.key().as_ref(), &round.to_le_bytes()],
        bump,
    )]
    pub payment_round: Box<Account<'info, PaymentRound>>,

    pub usdc_mint: Box<Account<'info, Mint>>,

    /// 운영자 USDC 계좌(리스료를 여기서 꺼낸다). 미입금 회차에서는 쓰지 않는다.
    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = authority,
    )]
    pub authority_usdc: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(mut)]
    pub reserve: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_deposit_lease_payment(
    ctx: Context<DepositLeasePayment>,
    round: u32,
    amount: u64,
    paid_at: i64,
) -> Result<()> {
    let lease = &ctx.accounts.lease_asset;
    require!(round == lease.next_round, LeaseError::RoundOutOfOrder);
    require!(round < lease.total_rounds, LeaseError::LeaseTermEnded);
    require!(lease.tokens_sold > 0, LeaseError::NoTokensSold);

    let now = Clock::get()?.unix_timestamp;
    let due_ts = math::due_ts(lease.first_due_ts, lease.period_secs, round)?;
    let status = math::classify_round(amount, paid_at, due_ts, lease.late_grace_period_secs, now)?;
    let (to_dividend, to_reserve) = math::split_payment(amount, status, lease.late_reserve_bps)?;
    let acc_add = math::acc_increment(to_dividend, lease.tokens_sold)?;
    let consecutive_normal = math::next_consecutive_normal(lease.consecutive_normal, status);

    let decimals = ctx.accounts.usdc_mint.decimals;
    for (amount, to) in [
        (to_dividend, ctx.accounts.vault.to_account_info()),
        (to_reserve, ctx.accounts.reserve.to_account_info()),
    ] {
        if amount == 0 {
            continue;
        }
        token::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                token::TransferChecked {
                    from: ctx.accounts.authority_usdc.to_account_info(),
                    mint: ctx.accounts.usdc_mint.to_account_info(),
                    to,
                    authority: ctx.accounts.authority.to_account_info(),
                },
            ),
            amount,
            decimals,
        )?;
    }

    let lease = &mut ctx.accounts.lease_asset;
    lease.next_round = round
        .checked_add(1)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    lease.consecutive_normal = consecutive_normal;
    lease.acc_dividend_per_token = lease
        .acc_dividend_per_token
        .checked_add(acc_add)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    lease.reserve_balance = checked_add(lease.reserve_balance, to_reserve)?;
    lease.total_deposited = checked_add(lease.total_deposited, amount)?;
    lease.total_to_dividend = checked_add(lease.total_to_dividend, to_dividend)?;
    lease.total_to_reserve = checked_add(lease.total_to_reserve, to_reserve)?;

    let record = &mut ctx.accounts.payment_round;
    record.lease_asset = lease.key();
    record.round = round;
    record.bump = ctx.bumps.payment_round;
    record.status = status;
    record.due_ts = due_ts;
    record.paid_at = if status == RoundStatus::Missed { 0 } else { paid_at };
    record.recorded_at = now;
    record.amount = amount;
    record.to_dividend = to_dividend;
    record.to_reserve = to_reserve;
    record.consecutive_normal = consecutive_normal;

    emit!(LeasePaymentDeposited {
        lease_asset: record.lease_asset,
        round,
        status,
        amount,
        to_dividend,
        to_reserve,
        consecutive_normal,
        reserve_balance: lease.reserve_balance,
    });
    Ok(())
}

fn checked_add(a: u64, b: u64) -> Result<u64> {
    a.checked_add(b)
        .ok_or_else(|| error!(LeaseError::MathOverflow))
}
