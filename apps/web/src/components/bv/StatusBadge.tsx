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

const TONE: Record<RoundStatus, string> = {
  normal: "bg-success-soft text-success",
  late: "bg-warning-soft text-warning",
  missed: "bg-danger-soft text-destructive",
  open: "bg-muted text-muted-foreground",
};

const DOT: Record<RoundStatus, string> = {
  normal: "bg-success",
  late: "bg-warning",
  missed: "bg-destructive",
  open: "bg-muted-foreground/50",
};

export function StatusBadge({ status, label, className }: { status: RoundStatus; label?: string; className?: string }) {
  return (
    <Badge variant="secondary" className={cn("h-6 gap-1.5 px-2.5 text-xs", TONE[status], className)} data-status={status}>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", DOT[status])} />
      {label ?? STATUS_LABEL[status]}
    </Badge>
  );
}

/** 상태와 상관없는 작은 알약(받았어요 ✓, 데모 모드 등) */
export function Pill({ tone = "muted", children, className, ...rest }: { tone?: "muted" | "success" | "warning" | "info" | "danger"; children: React.ReactNode; className?: string } & React.ComponentProps<"span">) {
  const t = {
    muted: "bg-muted text-muted-foreground",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-warning",
    info: "bg-info-soft text-info",
    danger: "bg-danger-soft text-destructive",
  }[tone];
  return (
    <Badge variant="secondary" className={cn("h-auto min-h-6 px-2.5 py-0.5 text-xs whitespace-normal", t, className)} {...rest}>
      {children}
    </Badge>
  );
}
