use anchor_lang::prelude::*;

#[error_code]
pub enum LeaseError {
    #[msg("Vessel name is longer than 32 bytes")]
    VesselNameTooLong,
    #[msg("Lease parameters are invalid (price, supply, period and rounds must be positive)")]
    InvalidLeaseParams,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Subscription is closed once the first lease round has been recorded")]
    SubscriptionClosed,
    #[msg("Subscription would exceed the offering size")]
    ExceedsMaxSupply,
    #[msg("Rounds must be recorded in order")]
    RoundOutOfOrder,
    #[msg("All rounds of the lease term are already recorded")]
    LeaseTermEnded,
    #[msg("No SBL tokens have been sold yet")]
    NoTokensSold,
    #[msg("paid_at cannot be in the future")]
    PaidAtInFuture,
    #[msg("A round can be marked missed only after its due date plus the grace period")]
    MissedTooEarly,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Reserve can be released only after the required consecutive normal rounds or at lease maturity")]
    ReleaseConditionNotMet,
    #[msg("Reserve is empty")]
    NothingToRelease,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
