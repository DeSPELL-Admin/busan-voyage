use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount},
    token_2022::{self, Token2022},
    token_interface,
};

use crate::{
    constants::*,
    error::LeaseError,
    events::Subscribed,
    state::{InvestorRecord, LeaseAsset},
};

/// 등록된 투자자가 USDC를 내고 SBL 토큰을 받는다(판매 주체는 DB증권이라는 가정의 데모).
/// 청약은 첫 회차가 기록되기 전에만 열린다. 그래야 보유량이 배당 기간 내내 고정되어
/// 회차별 배당·유보 몫이 그 회차의 보유자에게 정확히 돌아간다.
#[derive(Accounts)]
pub struct Subscribe<'info> {
    #[account(mut)]
    pub investor: Signer<'info>,

    #[account(
        mut,
        has_one = usdc_mint,
        has_one = sbl_mint,
        has_one = proceeds_account,
    )]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    /// 화이트리스트. 등록되지 않은 지갑은 이 계정이 없어 거절된다(AccountNotInitialized).
    #[account(
        mut,
        seeds = [INVESTOR_SEED, lease_asset.key().as_ref(), investor.key().as_ref()],
        bump = investor_record.bump,
    )]
    pub investor_record: Box<Account<'info, InvestorRecord>>,

    pub usdc_mint: Box<Account<'info, Mint>>,

    #[account(mut, mint::token_program = token_2022_program)]
    pub sbl_mint: Box<InterfaceAccount<'info, token_interface::Mint>>,

    #[account(
        mut,
        token::mint = usdc_mint,
        token::authority = investor,
    )]
    pub investor_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        init_if_needed,
        payer = investor,
        associated_token::mint = sbl_mint,
        associated_token::authority = investor,
        associated_token::token_program = token_2022_program,
    )]
    pub investor_sbl: Box<InterfaceAccount<'info, token_interface::TokenAccount>>,

    #[account(mut)]
    pub proceeds_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_subscribe(ctx: Context<Subscribe>, token_amount: u64) -> Result<()> {
    let lease = &ctx.accounts.lease_asset;
    require!(lease.next_round == 0, LeaseError::SubscriptionClosed);
    require!(token_amount > 0, LeaseError::ZeroAmount);
    let new_sold = lease
        .tokens_sold
        .checked_add(token_amount)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    require!(new_sold <= lease.max_supply, LeaseError::ExceedsMaxSupply);
    let cost = token_amount
        .checked_mul(lease.unit_price)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;

    // 1) USDC: 투자자 → 운영자 청약 대금 계좌
    token::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            token::TransferChecked {
                from: ctx.accounts.investor_usdc.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.proceeds_account.to_account_info(),
                authority: ctx.accounts.investor.to_account_info(),
            },
        ),
        cost,
        ctx.accounts.usdc_mint.decimals,
    )?;

    // 2) SBL: lease_asset PDA가 민트 권한으로 발행
    let lease_id_bytes = lease.lease_id.to_le_bytes();
    let bump = [lease.bump];
    let seeds: &[&[u8]] = &[
        LEASE_ASSET_SEED,
        lease.authority.as_ref(),
        &lease_id_bytes,
        &bump,
    ];
    token_2022::mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_2022_program.key(),
            token_2022::MintTo {
                mint: ctx.accounts.sbl_mint.to_account_info(),
                to: ctx.accounts.investor_sbl.to_account_info(),
                authority: ctx.accounts.lease_asset.to_account_info(),
            },
            &[seeds],
        ),
        token_amount,
    )?;

    let lease = &mut ctx.accounts.lease_asset;
    lease.tokens_sold = new_sold;
    lease.total_subscribed_usdc = lease
        .total_subscribed_usdc
        .checked_add(cost)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;

    let record = &mut ctx.accounts.investor_record;
    record.tokens = record
        .tokens
        .checked_add(token_amount)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    record.total_subscribed_usdc = record
        .total_subscribed_usdc
        .checked_add(cost)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;

    emit!(Subscribed {
        lease_asset: lease.key(),
        investor: record.investor,
        token_amount,
        usdc_paid: cost,
    });
    Ok(())
}
