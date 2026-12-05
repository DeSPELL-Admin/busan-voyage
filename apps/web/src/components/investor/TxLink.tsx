"use client";

// 거래 링크. 가짜 구현(demo-…) 서명은 탐색기에 없으니 링크 대신 「데모 거래」로 적는다.
import { explorerTxUrl, shortAddress } from "@/lib/solana/config";

export function TxLink({ sig, label = "거래 보기" }: { sig: string | undefined; label?: string }) {
  if (!sig) return null;
  if (sig.startsWith("demo-")) {
    return (
      <span className="txl mute" title="데모 모드라 체인에 보내지 않았어요">
        데모 거래 · {sig.slice(5)}
      </span>
    );
  }
  return (
    <a className="txl" href={explorerTxUrl(sig)} target="_blank" rel="noreferrer" data-testid="tx-link" title={sig}>
      {label} · <span className="mono">{shortAddress(sig, 6, 6)}</span> ↗
    </a>
  );
}
