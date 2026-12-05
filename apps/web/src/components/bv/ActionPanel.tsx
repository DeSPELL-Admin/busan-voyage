// 참고: Centrifuge 오른쪽 투자 칸(탭 · 금액 · 단추 하나만 강조색) + Kamino 예치 칸의 미리보기 줄(「수익률 · 예상 수익 · 볼트」)
// 청약 칸과 운영자 기록 칸이 같이 쓴다.
import type { ComponentProps, ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function ActionPanel({
  title,
  description,
  action,
  children,
  className,
  ...rest
}: {
  title: ReactNode;
  description?: ReactNode;
  /** 제목 오른쪽(배지 등) */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
} & Omit<ComponentProps<"div">, "title">) {
  return (
    <Card className={cn("gap-4 py-5 shadow-sm lg:sticky lg:top-24", className)} {...rest}>
      <CardHeader className="flex items-start justify-between gap-2 px-5">
        <div className="grid gap-1">
          <CardTitle className="font-heading text-xl font-normal">{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {action}
      </CardHeader>
      <CardContent className="grid gap-4 px-5">{children}</CardContent>
    </Card>
  );
}

export interface PreviewRow {
  label: ReactNode;
  value: ReactNode;
  testId?: string;
  tone?: "success" | "warning" | "muted";
}

/** 단추 위 미리보기 줄(작은 회색 라벨 … 값) */
export function ActionPreview({ rows, className }: { rows: (PreviewRow | null | false)[]; className?: string }) {
  return (
    <dl className={cn("grid gap-2 rounded-lg bg-muted/60 px-3 py-3 text-sm", className)}>
      {rows.filter((r): r is PreviewRow => !!r).map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-3">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd
            className={cn(
              "tabular text-right font-medium",
              r.tone === "success" && "text-success",
              r.tone === "warning" && "text-warning",
              r.tone === "muted" && "text-muted-foreground",
            )}
            data-testid={r.testId}
          >
            {r.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
