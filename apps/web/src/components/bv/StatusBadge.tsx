// 판정 배지(정상·지연·미입금·입금 전). 참고: Maple 표의 「Collat. Ratio」 알약 · Kamino 「Balanced」 배지
import type { RoundStatus } from "@/lib/lease/types";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const STATUS_LABEL: Record<RoundStatus, string> = {
  normal: "정상 입금",
  late: "지연 입금",
  missed: "미입금",
  open: "입금 전",
};

// 「잉크 + 점」(DES-957): 밝은 테마는 회색 면 + 남색 글자, 상태는 StatusMark 모양으로만 나눈다. 다크는 예전 색 그대로
const TONE: Record<RoundStatus, string> = {
  normal: "bg-muted text-foreground dark:bg-success-soft dark:text-success",
  late: "bg-muted text-foreground dark:bg-warning-soft dark:text-warning",
  missed: "bg-muted text-foreground dark:bg-danger-soft dark:text-destructive",
  open: "bg-muted text-muted-foreground",
};

export type MarkKind = "ok" | "late" | "missed" | "mid" | "off";

const MARK: Record<MarkKind, string> = {
  ok: "rounded-full bg-mark-ok", // ●
  late: "rotate-45 scale-90 rounded-[1px] bg-mark-late", // ◆
  missed: "rounded-[1px] bg-mark-missed", // ■
  mid: "rotate-45 scale-90 rounded-[1px] bg-mark-mid", // ◆ (지도 주의 띠)
  off: "rounded-full border-[1.5px] border-mark-off", // ○
};

/** 상태 표시 하나(● 정상 · ◆ 지연 · ■ 미입금 · ○ 입금 전/쉬는 중). 색을 못 봐도 모양으로 구분된다. 지도 칩은 voyage.css가 같은 모양을 그린다 */
export function StatusMark({ kind, className }: { kind: MarkKind; className?: string }) {
  return <span aria-hidden="true" data-mark={kind} className={cn("size-[7px] shrink-0", MARK[kind], className)} />;
}

const STATUS_MARK: Record<RoundStatus, MarkKind> = { normal: "ok", late: "late", missed: "missed", open: "off" };

export function StatusBadge({ status, label, className }: { status: RoundStatus; label?: string; className?: string }) {
  return (
    <Badge variant="secondary" className={cn("h-6 gap-1.5 rounded-[6px] px-2.5 text-xs", TONE[status], className)} data-status={status}>
      <StatusMark kind={STATUS_MARK[status]} />
      {label ?? STATUS_LABEL[status]}
    </Badge>
  );
}

/** 상태와 상관없는 작은 알약(받았어요 ✓, 데모 모드 등) */
export function Pill({ tone = "muted", children, className, ...rest }: { tone?: "muted" | "success" | "warning" | "info" | "danger"; children: React.ReactNode; className?: string } & React.ComponentProps<"span">) {
  const t = {
    muted: "bg-muted text-foreground dark:text-muted-foreground",
    success: "bg-muted text-foreground dark:bg-success-soft dark:text-success",
    warning: "bg-muted text-foreground dark:bg-warning-soft dark:text-warning",
    info: "bg-muted text-foreground dark:bg-info-soft dark:text-info",
    danger: "bg-muted text-foreground dark:bg-danger-soft dark:text-destructive",
  }[tone];
  const mark = ({ success: "ok", warning: "late", danger: "missed" } as const)[tone as "success" | "warning" | "danger"];
  return (
    <Badge variant="secondary" className={cn("h-auto min-h-6 gap-1.5 rounded-[6px] px-2.5 py-0.5 text-xs whitespace-normal", t, className)} {...rest}>
      {mark ? <StatusMark kind={mark} /> : null}
      {children}
    </Badge>
  );
}
