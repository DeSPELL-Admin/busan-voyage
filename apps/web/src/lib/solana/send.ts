// 지갑으로 거래에 서명받아 보내고 확정까지 기다린다. 키는 지갑 안에 있고, 이 모듈은 서명을 부탁만 한다.
import { IDL } from "@busan-voyage/client";
import { type Connection, SendTransactionError, type Transaction } from "@solana/web3.js";
import type { TxSigner } from "../lease/types";
import { MAINNET_GENESIS_HASH, solanaConfigError } from "./config";

const genesisChecked = new Map<string, Promise<void>>();

/** 붙은 RPC가 메인넷이면 거래를 보내기 전에 멈춘다(설정 글자 검사와 따로, 실제 망을 본다). */
export function assertNotMainnet(connection: Connection): Promise<void> {
  const key = connection.rpcEndpoint;
  let p = genesisChecked.get(key);
  if (!p) {
    p = connection.getGenesisHash().then((h) => {
      if (h === MAINNET_GENESIS_HASH) throw new Error("메인넷에는 거래를 보내지 않아요(devnet·로컬만).");
    });
    p.catch(() => genesisChecked.delete(key));
    genesisChecked.set(key, p);
  }
  return p;
}

export class TxFailedError extends Error {
  readonly detail: unknown;
  constructor(
    public readonly signature: string,
    detail: unknown,
  ) {
    super(`거래가 체인에서 실패했어요: ${JSON.stringify(detail)}`);
    this.name = "TxFailedError";
    this.detail = detail;
  }
}

export async function signAndSend(connection: Connection, signer: TxSigner, tx: Transaction): Promise<string> {
  if (solanaConfigError) throw new Error(`솔라나 설정이 잘못돼 거래를 보내지 않아요: ${solanaConfigError}`);
  await assertNotMainnet(connection);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = signer.publicKey;
  let signature: string;
  if (signer.signTransaction) {
    // 서명만 받고 보내기는 우리 RPC로 한다. 지갑이 로컬 validator 망을 몰라도 된다.
    const signed = await signer.signTransaction(tx);
    signature = await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" });
  } else {
    signature = await signer.sendTransaction(tx, connection);
  }
  const res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new TxFailedError(signature, res.value.err);
  return signature;
}

/** lease_monitor 오류 코드(programs/lease_monitor/src/error.rs)와 자주 나는 체인 오류를 사람 말로 */
const PROGRAM_ERRORS: Record<string, string> = {
  SubscriptionClosed: "청약이 마감됐어요. 첫 리스료 회차가 기록된 뒤에는 살 수 없어요.",
  ExceedsMaxSupply: "남은 모집 수량보다 많아요.",
  ZeroAmount: "1개 이상 사야 해요.",
  NothingToClaim: "지금 받을 배당이 없어요.",
  ReleaseConditionNotMet: "아직 해제 조건(연속 정상 입금)을 채우지 못했어요.",
  NothingToRelease: "보관 중인 금액이 없어요.",
  AccountNotInitialized: "필요한 계좌가 없어요. 투자자 등록과 USDC 계좌를 확인해 주세요.",
};

export function describeLogs(logs: readonly string[]): string | null {
  for (const l of logs) {
    const code = /Error Code: (\w+)/.exec(l)?.[1];
    if (code && PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code];
  }
  if (logs.some((l) => /insufficient funds/i.test(l))) return "USDC 잔액이 모자라요.";
  const line = logs.find((l) => /Error Message:|custom program error/i.test(l));
  return line ? `체인이 거래를 거절했어요: ${line.replace(/^Program log: /, "")}` : null;
}

/** 확정 결과의 {InstructionError:[i,{Custom:n}]}에서 lease_monitor 오류 이름을 찾는다 */
export function programErrorName(detail: unknown): string | null {
  const ie = (detail as { InstructionError?: unknown } | null)?.InstructionError;
  if (!Array.isArray(ie)) return null;
  const custom = (ie[1] as { Custom?: unknown } | null)?.Custom;
  if (typeof custom !== "number") return null;
  return IDL.errors.find((e) => e.code === custom)?.name ?? null;
}

/** 사람이 읽을 오류 한 줄 */
export function describeTxError(e: unknown): string {
  if (!(e instanceof Error)) return "알 수 없는 오류가 났어요.";
  const name = e.name ?? "";
  const msg = e.message ?? "";
  if (/WalletSignTransactionError|WalletSendTransactionError/.test(name) && /reject|cancel|denied|declined/i.test(msg)) {
    return "지갑에서 서명을 취소했어요.";
  }
  if (/WalletNotConnectedError/.test(name)) return "지갑을 먼저 연결해 주세요.";
  if (e instanceof TxFailedError) {
    const code = programErrorName(e.detail);
    return (code && PROGRAM_ERRORS[code]) ?? `체인에서 거래가 실패했어요${code ? `(${code})` : ""}.`;
  }
  if (e instanceof SendTransactionError) {
    return describeLogs(e.logs ?? []) ?? "체인이 거래를 거절했어요.";
  }
  if (/Attempt to debit an account but found no record of a prior credit/i.test(msg)) {
    return "지갑에 수수료로 낼 SOL이 없어요.";
  }
  return msg.length > 200 ? msg.slice(0, 200) + "…" : msg;
}
