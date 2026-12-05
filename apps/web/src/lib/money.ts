// 돈 값은 체인 최소 단위(bigint)로 다룬다. 화면 글자로 바꿀 때만 소수를 쓴다.
// 이 파일은 다른 모듈을 import하지 않는다(node --test로 바로 돈다).

export const USDC_DECIMALS = 6;

/** 개인 투자 한도 연 1억 원(HANDOFF 2절, STO 초기). 프로그램이 막지 않으므로 화면에서만 본다. */
export const ANNUAL_LIMIT_KRW = 100_000_000;
/** 데모 환율. 원화 결제는 흉내만 내고 실제로는 devnet USDC가 오간다. */
export const DEMO_KRW_PER_USDC = 1_400;

const pow10 = (d: number) => 10n ** BigInt(d);

/**
 * "1,000.5" 같은 입력을 최소 단위로. 음수·지수·소수 자릿수 초과·빈 값은 null.
 */
export function parseAmount(input: string, decimals = USDC_DECIMALS): bigint | null {
  const s = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  const [whole = "", frac = ""] = s.split(".");
  if (frac.length > decimals) return null;
  const units = BigInt(whole || "0") * pow10(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
  return units;
}

/** 최소 단위 → "1,234.56". 소수는 maxFrac 자리에서 버리고 뒤의 0은 지운다. */
export function formatAmount(units: bigint, decimals = USDC_DECIMALS, maxFrac = 2): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const whole = abs / pow10(decimals);
  const frac = abs % pow10(decimals);
  let f = frac.toString().padStart(decimals, "0").slice(0, Math.min(maxFrac, decimals)).replace(/0+$/, "");
  if (maxFrac === 0) f = "";
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${w}${f ? "." + f : ""}`;
}

/** 원화 금액(정수)을 USDC 최소 단위로(데모 환율, 내림). */
export function krwToUsdcUnits(krw: number, rate = DEMO_KRW_PER_USDC): bigint {
  return (BigInt(Math.floor(krw)) * pow10(USDC_DECIMALS)) / BigInt(rate);
}

/** USDC 최소 단위를 원화 정수로(데모 환율, 내림). decimals는 그 USDC 민트의 소수 자릿수 */
export function usdcUnitsToKrw(units: bigint, rate = DEMO_KRW_PER_USDC, decimals = USDC_DECIMALS): number {
  return Number((units * BigInt(rate)) / pow10(decimals));
}

/** a/b를 0~100 정수 퍼센트로(넘치면 100). b가 0이면 0. */
export function percentOf(a: bigint, b: bigint): number {
  if (b <= 0n || a <= 0n) return 0;
  const p = (a * 100n) / b;
  return p > 100n ? 100 : Number(p);
}

/** amount × bps / 10000, 내림 */
export function applyBps(amount: bigint, bps: number): bigint {
  return (amount * BigInt(bps)) / 10_000n;
}
