"use client";

// 세 화면이 같이 쓰는 작은 조각
import type { RoundStatus } from "@/lib/lease/types";
import { formatAmount } from "@/lib/money";
import { type ActionKey, useLease } from "./LeaseProvider";
import { TxLink } from "./TxLink";

export const STATUS_LABEL: Record<RoundStatus, string> = {
  normal: "정상 입금",
  late: "지연 입금",
  missed: "미입금",
  open: "입금 전",
};

export function StatusPill({ status }: { status: RoundStatus }) {
  return <span className={`pill ${status}`}>{STATUS_LABEL[status]}</span>;
}

const dateFmt = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Seoul" });
export const fmtDate = (d: Date | null) => (d ? dateFmt.format(d) : "—");

export const usd = (units: bigint, decimals = 6) => `${formatAmount(units, decimals)} USDC`;

/** 단추 아래에 붙는 마지막 거래 결과(거래 링크나 오류) */
export function ActionResult({ k, okText }: { k: ActionKey; okText: string }) {
  const { last } = useLease();
  if (!last || last.key !== k) return null;
  if (!last.ok) {
    return (
      <p role="alert" className="err">
        {last.message}
      </p>
    );
  }
  return (
    <p role="status" className="small" style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
      <span style={{ color: "var(--green)" }}>{last.signature.startsWith("demo-") ? "데모로 처리했어요(체인에 안 보냄)" : okText}</span>
      <TxLink sig={last.signature} />
    </p>
  );
}
