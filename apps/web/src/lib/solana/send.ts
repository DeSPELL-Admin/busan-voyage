// 지갑으로 거래에 서명받아 보내고 확정까지 기다린다. 키는 지갑 안에 있고, 이 모듈은 서명을 부탁만 한다.
import { type Connection, SendTransactionError, type Transaction } from "@solana/web3.js";
import type { TxSigner } from "../lease/types";
import { MAINNET_GENESIS_HASH } from "./config";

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
  constructor(
    public readonly signature: string,
    detail: unknown,
  ) {
    super(`거래가 체인에서 실패했어요: ${JSON.stringify(detail)}`);
    this.name = "TxFailedError";
  }
}

export async function signAndSend(connection: Connection, signer: TxSigner, tx: Transaction): Promise<string> {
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

/** 사람이 읽을 오류 한 줄 */
export function describeTxError(e: unknown): string {
  if (!(e instanceof Error)) return "알 수 없는 오류가 났어요.";
  const name = e.name ?? "";
  const msg = e.message ?? "";
  if (/WalletSignTransactionError|WalletSendTransactionError/.test(name) && /reject|cancel|denied|declined/i.test(msg)) {
    return "지갑에서 서명을 취소했어요.";
  }
  if (/WalletNotConnectedError/.test(name)) return "지갑을 먼저 연결해 주세요.";
  if (e instanceof SendTransactionError) {
    const logs = e.logs ?? [];
    const line = logs.find((l) => /Error Message:|custom program error|insufficient/i.test(l));
    return `체인이 거래를 거절했어요${line ? `: ${line.replace(/^Program log: /, "")}` : "."}`;
  }
  return msg.length > 200 ? msg.slice(0, 200) + "…" : msg;
}
