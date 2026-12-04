use anchor_lang::{prelude::*, system_program};
use anchor_spl::{
    token::{Mint, Token, TokenAccount},
    token_2022::{self, Token2022},
    token_interface::{
        find_mint_account_size, non_transferable_mint_initialize,
        spl_token_2022::extension::ExtensionType, NonTransferableMintInitialize,
    },
};

use crate::{constants::*, error::LeaseError, events::LeaseAssetInitialized, state::LeaseAsset};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitLeaseAssetParams {
    pub vessel_name: String,
    pub vessel_imo: u32,
    /// SBL 1개 가격(USDC 기본 단위).
    pub unit_price: u64,
    /// 모집 한도(SBL 개수).
    pub max_supply: u64,
    /// 0회차 마감일(유닉스 초).
    pub first_due_ts: i64,
    /// 회차 간격(초).
    pub period_secs: i64,
    pub total_rounds: u32,
}

#[derive(Accounts)]
#[instruction(lease_id: u64)]
pub struct InitLeaseAsset<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = 8 + LeaseAsset::INIT_SPACE,
        seeds = [LEASE_ASSET_SEED, authority.key().as_ref(), &lease_id.to_le_bytes()],
        bump,
    )]
    pub lease_asset: Box<Account<'info, LeaseAsset>>,

    /// USDC 민트. SPL Token(클래식) 민트만 받는다(전송 수수료 같은 확장이 없어야 금고 계산이 맞다).
    pub usdc_mint: Box<Account<'info, Mint>>,

    /// CHECK: 핸들러에서 Token-2022 NonTransferable 민트로 만든다. 주소는 seeds로 묶인다.
    #[account(
        mut,
        seeds = [SBL_MINT_SEED, lease_asset.key().as_ref()],
        bump,
    )]
    pub sbl_mint: UncheckedAccount<'info>,

    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED, lease_asset.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = lease_asset,
        token::token_program = token_program,
    )]
    pub vault: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = authority,
        seeds = [RESERVE_SEED, lease_asset.key().as_ref()],
        bump,
        token::mint = usdc_mint,
        token::authority = lease_asset,
        token::token_program = token_program,
    )]
    pub reserve: Box<Account<'info, TokenAccount>>,

    /// 청약 대금을 받을 운영자 USDC 계좌.
    #[account(token::mint = usdc_mint)]
    pub proceeds_account: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub token_2022_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_lease_asset(
    ctx: Context<InitLeaseAsset>,
    lease_id: u64,
    params: InitLeaseAssetParams,
) -> Result<()> {
    require!(
        params.vessel_name.len() <= MAX_VESSEL_NAME_LEN,
        LeaseError::VesselNameTooLong
    );
    require!(
        params.unit_price > 0
            && params.max_supply > 0
            && params.period_secs > 0
            && params.total_rounds > 0,
        LeaseError::InvalidLeaseParams
    );
    // 마지막 회차 마감일 + 유예가 i64를 넘지 않아야 판정이 늘 계산된다.
    crate::math::due_ts(params.first_due_ts, params.period_secs, params.total_rounds)?
        .checked_add(LATE_GRACE_PERIOD_SECS)
        .ok_or_else(|| error!(LeaseError::InvalidLeaseParams))?;
    params
        .max_supply
        .checked_mul(params.unit_price)
        .ok_or_else(|| error!(LeaseError::InvalidLeaseParams))?;

    let lease_key = ctx.accounts.lease_asset.key();
    create_sbl_mint(&ctx, lease_key)?;

    let lease = &mut ctx.accounts.lease_asset;
    lease.authority = ctx.accounts.authority.key();
    lease.lease_id = lease_id;
    lease.bump = ctx.bumps.lease_asset;
    lease.vessel_name = params.vessel_name;
    lease.vessel_imo = params.vessel_imo;
    lease.usdc_mint = ctx.accounts.usdc_mint.key();
    lease.sbl_mint = ctx.accounts.sbl_mint.key();
    lease.vault = ctx.accounts.vault.key();
    lease.reserve = ctx.accounts.reserve.key();
    lease.proceeds_account = ctx.accounts.proceeds_account.key();
    lease.unit_price = params.unit_price;
    lease.max_supply = params.max_supply;
    lease.tokens_sold = 0;
    lease.first_due_ts = params.first_due_ts;
    lease.period_secs = params.period_secs;
    lease.total_rounds = params.total_rounds;
    lease.late_grace_period_secs = LATE_GRACE_PERIOD_SECS;
    lease.late_reserve_bps = LATE_RESERVE_BPS;
    lease.release_after_normal_rounds = RELEASE_AFTER_NORMAL_ROUNDS;
    lease.next_round = 0;
    lease.consecutive_normal = 0;
    lease.acc_dividend_per_token = 0;
    lease.reserve_balance = 0;
    lease.total_subscribed_usdc = 0;
    lease.total_deposited = 0;
    lease.total_to_dividend = 0;
    lease.total_to_reserve = 0;
    lease.total_reserve_released = 0;
    lease.total_claimed = 0;

    emit!(LeaseAssetInitialized {
        lease_asset: lease_key,
        authority: lease.authority,
        sbl_mint: lease.sbl_mint,
        usdc_mint: lease.usdc_mint,
    });
    Ok(())
}

/// SBL 민트(Token-2022, NonTransferable, 소수 0, 민트 권한 = lease_asset PDA, 동결 권한 없음)를 만든다.
/// Anchor의 mint 제약은 NonTransferable 확장을 켜지 못해 직접 만든다.
fn create_sbl_mint(ctx: &Context<InitLeaseAsset>, lease_key: Pubkey) -> Result<()> {
    let mint_info = ctx.accounts.sbl_mint.to_account_info();
    let token_2022_id = ctx.accounts.token_2022_program.key();
    let space = find_mint_account_size(Some(&vec![ExtensionType::NonTransferable]))?;
    let lamports = Rent::get()?.minimum_balance(space);

    let bump = [ctx.bumps.sbl_mint];
    let mint_seeds: &[&[u8]] = &[SBL_MINT_SEED, lease_key.as_ref(), &bump];
    let signer: &[&[&[u8]]] = &[mint_seeds];

    // 누가 이 PDA에 미리 lamports를 보내 두었어도 막히지 않게 Anchor init과 같은 방식으로 만든다.
    let current_lamports = mint_info.lamports();
    if current_lamports == 0 {
        system_program::create_account(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.key(),
                system_program::CreateAccount {
                    from: ctx.accounts.authority.to_account_info(),
                    to: mint_info.clone(),
                },
                signer,
            ),
            lamports,
            space as u64,
            &token_2022_id,
        )?;
    } else {
        system_program::create_account_allow_prefund(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.key(),
                system_program::CreateAccountAllowPrefund {
                    from: ctx.accounts.authority.to_account_info(),
                    to: mint_info.clone(),
                },
                signer,
            ),
            lamports.max(1).saturating_sub(current_lamports),
            space as u64,
            &token_2022_id,
        )?;
    }

    non_transferable_mint_initialize(CpiContext::new(
        token_2022_id,
        NonTransferableMintInitialize {
            token_program_id: ctx.accounts.token_2022_program.to_account_info(),
            mint: mint_info.clone(),
        },
    ))?;

    token_2022::initialize_mint2(
        CpiContext::new(
            token_2022_id,
            token_2022::InitializeMint2 { mint: mint_info },
        ),
        SBL_DECIMALS,
        &lease_key,
        None,
    )?;
    Ok(())
}
