//! 배당·유보 계산. 계정과 상관없는 순수 함수라 `cargo test`로 바로 시험한다.
//! packages/client의 계산(claimable 등)도 이 식을 그대로 따른다.

use anchor_lang::prelude::*;

use crate::{
    constants::{ACC_PRECISION, BPS_DENOMINATOR},
    error::LeaseError,
    state::RoundStatus,
};

/// 회차 `round`의 마감일.
pub fn due_ts(first_due_ts: i64, period_secs: i64, round: u32) -> Result<i64> {
    i64::from(round)
        .checked_mul(period_secs)
        .and_then(|offset| first_due_ts.checked_add(offset))
        .ok_or_else(|| error!(LeaseError::MathOverflow))
}

/// 회차 판정.
/// - amount == 0: 미입금. 블록 시계가 마감일 + 유예를 넘긴 뒤에만 기록할 수 있다.
/// - amount > 0: 선사가 낸 시각(paid_at)이 마감일 + 유예를 넘기면 지연, 아니면 정상.
///   paid_at은 지금(블록 시계)보다 뒤일 수 없다.
pub fn classify_round(
    amount: u64,
    paid_at: i64,
    due_ts: i64,
    grace_secs: i64,
    now: i64,
) -> Result<RoundStatus> {
    let late_after = due_ts
        .checked_add(grace_secs)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    if amount == 0 {
        require!(now > late_after, LeaseError::MissedTooEarly);
        return Ok(RoundStatus::Missed);
    }
    require!(paid_at <= now, LeaseError::PaidAtInFuture);
    if paid_at > late_after {
        Ok(RoundStatus::Late)
    } else {
        Ok(RoundStatus::Normal)
    }
}

/// 입금액을 (즉시 배당, 유보)로 나눈다. 유보는 내림이라 나머지는 배당 쪽으로 간다.
pub fn split_payment(amount: u64, status: RoundStatus, reserve_bps: u16) -> Result<(u64, u64)> {
    let to_reserve = match status {
        RoundStatus::Late => u64::try_from(
            u128::from(amount)
                .checked_mul(u128::from(reserve_bps))
                .ok_or_else(|| error!(LeaseError::MathOverflow))?
                / u128::from(BPS_DENOMINATOR),
        )
        .map_err(|_| error!(LeaseError::MathOverflow))?,
        RoundStatus::Normal | RoundStatus::Missed => 0,
    };
    let to_dividend = amount
        .checked_sub(to_reserve)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?;
    Ok((to_dividend, to_reserve))
}

/// 회차를 기록한 뒤의 연속 정상 입금 횟수.
pub fn next_consecutive_normal(previous: u32, status: RoundStatus) -> u32 {
    match status {
        RoundStatus::Normal => previous.saturating_add(1),
        RoundStatus::Late | RoundStatus::Missed => 0,
    }
}

/// 배당 `amount`를 SBL `tokens_sold`개에 나눌 때 1개당 누적 배당에 더할 값(내림).
pub fn acc_increment(amount: u64, tokens_sold: u64) -> Result<u128> {
    require!(tokens_sold > 0, LeaseError::NoTokensSold);
    Ok(u128::from(amount)
        .checked_mul(ACC_PRECISION)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?
        / u128::from(tokens_sold))
}

/// 투자자가 지금 claim할 수 있는 USDC.
/// 받을 몫 전체 = floor(tokens × acc / PRECISION). 이미 받은 만큼 뺀다.
/// 모든 투자자의 몫을 더해도 금고에 넣은 배당을 넘지 않는다(내림만 하므로).
pub fn claimable(tokens: u64, acc_dividend_per_token: u128, total_claimed: u64) -> Result<u64> {
    let entitled = u128::from(tokens)
        .checked_mul(acc_dividend_per_token)
        .ok_or_else(|| error!(LeaseError::MathOverflow))?
        / ACC_PRECISION;
    let entitled = u64::try_from(entitled).map_err(|_| error!(LeaseError::MathOverflow))?;
    entitled
        .checked_sub(total_claimed)
        .ok_or_else(|| error!(LeaseError::MathOverflow))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: i64 = 86_400;
    const GRACE: i64 = 7 * DAY;

    #[test]
    fn due_dates_follow_the_schedule() {
        assert_eq!(due_ts(1_000, 30 * DAY, 0).unwrap(), 1_000);
        assert_eq!(due_ts(1_000, 30 * DAY, 3).unwrap(), 1_000 + 90 * DAY);
        assert!(due_ts(i64::MAX, 1, 1).is_err());
    }

    #[test]
    fn normal_up_to_and_including_the_grace_edge() {
        let due = 100 * DAY;
        let now = 1_000 * DAY;
        assert_eq!(
            classify_round(10, due - DAY, due, GRACE, now).unwrap(),
            RoundStatus::Normal
        );
        assert_eq!(
            classify_round(10, due + GRACE, due, GRACE, now).unwrap(),
            RoundStatus::Normal
        );
        assert_eq!(
            classify_round(10, due + GRACE + 1, due, GRACE, now).unwrap(),
            RoundStatus::Late
        );
    }

    #[test]
    fn paid_at_cannot_be_in_the_future() {
        let due = 100 * DAY;
        assert!(classify_round(10, due + 1, due, GRACE, due).is_err());
    }

    #[test]
    fn missed_only_after_grace_by_block_clock() {
        let due = 100 * DAY;
        assert!(classify_round(0, 0, due, GRACE, due + GRACE).is_err());
        assert_eq!(
            classify_round(0, 0, due, GRACE, due + GRACE + 1).unwrap(),
            RoundStatus::Missed
        );
    }

    #[test]
    fn split_is_100_0_when_normal_and_70_30_when_late() {
        assert_eq!(
            split_payment(1_000_000, RoundStatus::Normal, 3_000).unwrap(),
            (1_000_000, 0)
        );
        assert_eq!(
            split_payment(1_000_000, RoundStatus::Late, 3_000).unwrap(),
            (700_000, 300_000)
        );
        // 유보는 내림, 나머지는 배당으로
        assert_eq!(split_payment(7, RoundStatus::Late, 3_000).unwrap(), (5, 2));
        assert_eq!(
            split_payment(u64::MAX, RoundStatus::Late, 3_000).unwrap().1,
            (u128::from(u64::MAX) * 3_000 / 10_000) as u64
        );
        assert_eq!(split_payment(0, RoundStatus::Missed, 3_000).unwrap(), (0, 0));
    }

    #[test]
    fn consecutive_normal_resets_on_late_and_missed() {
        assert_eq!(next_consecutive_normal(1, RoundStatus::Normal), 2);
        assert_eq!(next_consecutive_normal(5, RoundStatus::Late), 0);
        assert_eq!(next_consecutive_normal(5, RoundStatus::Missed), 0);
        assert_eq!(next_consecutive_normal(u32::MAX, RoundStatus::Normal), u32::MAX);
    }

    #[test]
    fn claims_never_exceed_the_deposited_dividend() {
        // 3명이 1·1·1개, 배당 10 → 1개당 3.333…, 각자 3, 금고에 1 남음
        let acc = acc_increment(10, 3).unwrap();
        let each = claimable(1, acc, 0).unwrap();
        assert_eq!(each, 3);
        assert!(each * 3 <= 10);
        // 두 번째 배당(20) 뒤: 1개당 누적 9.999… → 몫 9, 받은 3을 빼고 6
        let acc = acc + acc_increment(20, 3).unwrap();
        assert_eq!(claimable(1, acc, each).unwrap(), 6);
        assert!((each + 6) * 3 <= 30);
        assert!(acc_increment(1, 0).is_err());
    }
}
