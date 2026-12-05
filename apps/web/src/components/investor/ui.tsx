"use client";

// 세 화면이 같이 쓰는 작은 조각
import { CircleCheck, CircleAlert } from "lucide-react";
import { formatAmount } from "@/lib/money";
import { type ActionKey, useLease } from "./LeaseProvider";
import { TxLink } from "./TxLink";

export { STATUS_LABEL, StatusBadge as StatusPill } from "@/components/bv/StatusBadge";

const dateFmt = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Seoul" });
export const fmtDate = (d: Date | null) => (d ? dateFmt.format(d) : "—");

export const usd = (units: bigint, decimals = 6) => `${formatAmount(units, decimals)} USDC`;

/** 거래 단추가 기다리는 동안의 글자. 서명을 받은 뒤에는 「체인에 기록하는 중」(확정과 새 값 읽기까지) */
export function pendingLabel(phase: "sign" | "record" | null): string {
  return phase === "record" ? "체인에 기록하는 중…" : "지갑 서명을 기다리는 중…";
}

/**
 * 거래 링크가 없을 때 그 자리: 찾는 중인지, 읽지 못했는지. label이 있으면 앞에 붙인다(「입금 기록 · 찾는 중…」).
 * 찾을 것이 없으면 회차표는 「—」, quiet이면 아무것도 그리지 않는다.
 */
export function MissingTx({ label, quiet = false }: { label?: string; quiet?: boolean }) {
  const { snap } = useLease();
  const h = snap?.txHistory;
  const pre = label ? `${label} · ` : "";
  if (h?.error) {
    return (
      <span className="text-xs text-muted-foreground" title={h.error}>
        {pre}못 읽음 · 다시 찾는 중
      </span>
    );
  }
  if (h?.searching) return <span className="text-xs text-muted-foreground">{pre}찾는 중…</span>;
  return quiet ? null : <span className="text-muted-foreground">—</span>;
}

/** 거래 기록을 읽지 못했을 때 표 아래 한 줄(까닭과 다시 찾는다는 말) */
export function TxHistoryNote() {
  const { snap } = useLease();
  const err = snap?.txHistory?.error;
  if (!err) return null;
  return (
    <p className="text-xs text-muted-foreground" role="status" data-testid="tx-history-error">
      온체인 기록 링크를 읽지 못했어요: {err} 잠시 뒤 다시 찾아요.
    </p>
  );
}

/** 단추 아래에 붙는 마지막 거래 결과(거래 링크나 오류) */
export function ActionResult({ k, okText }: { k: ActionKey; okText: string }) {
  const { last } = useLease();
  if (!last || last.key !== k) return null;
  if (!last.ok) {
    return (
      <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {last.message}
      </p>
    );
  }
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
      <span className="inline-flex items-center gap-1.5 text-success">
        <CircleCheck className="size-4" aria-hidden="true" />
        {last.signature.startsWith("demo-") ? "데모로 처리했어요(체인에 안 보냄)" : okText}
      </span>
      <TxLink sig={last.signature} />
    </p>
  );
}
