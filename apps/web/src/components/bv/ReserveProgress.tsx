// 참고: Maple 유동성 칸(큰 숫자 하나 + 기간별 막대 + 맨 아래 「출금 대기」 한 줄). 우리: 보관 중 금액 → 「정상 입금 n/2」 단계 → 풀린 몫 한 줄
import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function ReserveProgress({
  label,
  value,
  valueTestId,
  sub,
  done,
  total,
  stepLabel,
  stepStatus,
  footer,
  children,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  valueTestId?: string;
  sub?: ReactNode;
  done: number;
  total: number;
  /** 막대 위 글자(「연속 정상 입금」) */
  stepLabel: ReactNode;
  /** 막대 아래 지금 상태 한 줄 */
  stepStatus?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("gap-5 py-6", className)}>
      <CardContent className="grid gap-5 px-6">
        <div className="grid gap-1">
          <span className="text-sm text-muted-foreground">{label}</span>
          <span className="tabular text-4xl font-semibold tracking-tight sm:text-5xl" data-testid={valueTestId}>
            {value}
          </span>
          {sub ? <span className="text-sm text-muted-foreground">{sub}</span> : null}
        </div>
        <div className="grid gap-2" role="group" aria-label={`${typeof stepLabel === "string" ? stepLabel : "단계"} ${done}/${total}`}>
          <div className="flex items-center justify-between text-sm">
            <span>{stepLabel}</span>
            <span className="tabular text-muted-foreground">
              {done}/{total}
            </span>
          </div>
          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={cn("h-2.5 flex-1 rounded-full", i < done ? "bg-teal" : "bg-muted")} />
            ))}
          </div>
          {stepStatus ? <div className="text-sm">{stepStatus}</div> : null}
        </div>
        {children ? <div className="flex flex-wrap items-center gap-3">{children}</div> : null}
      </CardContent>
      {footer ? <div className="mx-6 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-4 py-3 text-sm">{footer}</div> : null}
    </Card>
  );
}
