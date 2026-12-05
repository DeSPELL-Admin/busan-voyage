"use client";

// 거래 링크. 가짜 구현(demo-…) 서명은 탐색기에 없으니 링크 대신 「데모 거래」로 적는다.
import { AddressLink } from "@/components/bv/AddressLink";

export function TxLink({ sig, label = "거래 보기" }: { sig: string | undefined; label?: string }) {
  if (!sig) return null;
  if (sig.startsWith("demo-")) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground" title="데모 모드라 체인에 보내지 않았어요">
        데모 거래 · {sig.slice(5)}
      </span>
    );
  }
  return <AddressLink kind="tx" value={sig} label={label} head={6} tail={6} data-testid="tx-link" />;
}
