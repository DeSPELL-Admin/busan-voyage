// 투자자 화면이 보는 리스채권 상태. 온체인 계정(DES-868 packages/client)이나 가짜 구현이 이 꼴로 채운다.
// 금액은 모두 체인 최소 단위(bigint)다.
import type { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";

/** 회차 판정. open은 아직 입금 전(마감 전이거나 판정 전). */
export type RoundStatus = "normal" | "late" | "missed" | "open";

export interface AssetInfo {
  /** LeaseAsset 계정 주소 */
  address: string;
  /** 화면 선박 이름. 지도 목록의 배면 한글 이름, 지도에 없는 선박이면 체인 vessel_name 그대로 */
  shipName: string;
  /** 지도 목록의 선박 코드(SBL-A·SBL-B). null이면 지도에 없는 선박이라 지도 배·항로·ECA 알림과 잇지 않는다 */
  shipCode: string | null;
  /** 선박 종류. 지도에 없는 선박이면 빈 글자 */
  shipKind: string;
  /** 체인 vessel_imo(0은 미기재) */
  shipImo: number;
  sblMint: string;
  sblDecimals: number;
  usdcMint: string;
  usdcDecimals: number;
  /** SBL 토큰 1개 값, USDC 최소 단위(SBL은 소수 0) */
  pricePerToken: bigint;
  /** 청약이 열려 있는지(첫 회차 기록 전에만 열림) */
  subscriptionOpen: boolean;
  /** 팔린 SBL 개수(내 지분 = 내 개수 ÷ 이것) */
  tokensSold: bigint;
  /** 모집 한도(SBL 개수) */
  maxSupply: bigint;
  /** 마감 뒤 며칠 넘기면 지연인지 */
  lateAfterDays: number;
  /** 지연 회차에서 Reserve로 가는 비율(bps). 3000 = 30% */
  reserveBps: number;
  /** 연속 정상 입금 몇 번이면 Reserve 해제 */
  releaseAfterNormal: number;
}

export interface InvestorInfo {
  /** 화이트리스트 등록(register_investor) 여부 */
  registered: boolean;
  /** 가진 SBL 개수 */
  sblBalance: bigint;
  usdcBalance: bigint;
  /** 지금까지 청약한 USDC 합 */
  subscribedTotal: bigint;
  /** 지금 claim하면 받는 USDC(받지 않은 배당 + 풀린 Reserve 몫) */
  claimable: bigint;
  /** 지금까지 받은 USDC */
  totalClaimed: bigint;
}

export interface RoundInfo {
  /** 화면 회차 번호, 1부터(체인 round + 1) */
  index: number;
  dueAt: Date | null;
  paidAt: Date | null;
  status: RoundStatus;
  /** 이 회차에 들어온 리스료 전체 */
  deposited: bigint;
  /** 내 몫 중 바로 받을 수 있는 배당 */
  myPayout: bigint;
  /** 내 몫 중 Reserve에 보관된 금액 */
  myReserved: bigint;
  /** 이 회차 배당을 받아 갔는지(claim은 받지 않은 회차를 모아 한 번에 받는다) */
  claimed: boolean;
  /** 입금 기록 거래 */
  depositTx?: string;
  /** 이 회차를 받아 간 claim 거래 */
  claimTx?: string;
}

export interface ReserveInfo {
  /** 지금 보관 중인 내 몫(보유 비율대로) */
  myHeld: bigint;
  /** 지금까지 풀린 내 몫 누계. 풀리면 배당과 같이 claim으로 받는다 */
  myReleasedTotal: bigint;
  /** 지금까지 연속 정상 입금 횟수 */
  consecutiveNormal: number;
  /** 조건이 맞아 지금 release_reserve를 부를 수 있다 */
  releasable: boolean;
  /** 마지막 해제 거래 */
  releaseTx?: string;
}

export interface LeaseSnapshot {
  asset: AssetInfo;
  /** 지갑을 안 붙였으면 null */
  investor: InvestorInfo | null;
  rounds: RoundInfo[];
  reserve: ReserveInfo | null;
  /** 거래 링크(입금·받기·해제 기록) 찾기 상태. 체인 구현만 채운다(데모는 링크를 바로 안다) */
  txHistory?: TxHistoryState;
}

export interface TxHistoryState {
  /** 아직 찾는 중이거나 다시 찾을 예정 */
  searching: boolean;
  /** 마지막 찾기가 실패한 까닭(사람 말). 잠시 뒤 다시 찾는다 */
  error: string | null;
}

/** 지갑 어댑터에서 받은 서명 수단. 키는 지갑 안에 있고 화면은 서명만 부탁한다(보내기는 우리 RPC로, lib/solana/send.ts). */
export interface TxSigner {
  publicKey: PublicKey;
  /** 없는 지갑은 거래를 보낼 수 없다(지갑이 망을 고르게 두지 않는다) */
  signTransaction?: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
}

export interface TxResult {
  signature: string;
}

export interface LeaseSource {
  /** demo는 가짜 구현(거래를 보내지 않음), chain은 프로그램 호출 */
  kind: "demo" | "chain";
  load(owner: PublicKey | null): Promise<LeaseSnapshot>;
  /** SBL tokenAmount개를 산다(낼 USDC = 개수 × pricePerToken) */
  subscribe(signer: TxSigner, tokenAmount: bigint): Promise<TxResult>;
  /** 받지 않은 배당(풀린 Reserve 몫 포함)을 한 번에 받는다 */
  claim(signer: TxSigner): Promise<TxResult>;
  /** 조건이 맞으면 누구나 부르는 Reserve 해제(권한 없는 크랭크). 풀린 몫은 claim으로 받는다 */
  releaseReserve(signer: TxSigner): Promise<TxResult>;
}
