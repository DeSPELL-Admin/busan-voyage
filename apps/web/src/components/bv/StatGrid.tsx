// 참고: Kamino 볼트 숫자 칸 4개(작은 라벨 + 숫자 하나) · Centrifuge 제목 아래 숫자 한 줄(variant="inline")
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

export function StatGrid({ children, variant = "cards", className }: { children: ReactNode; variant?: "cards" | "inline"; className?: string }) {
  return (
    <div
      data-variant={variant}
      className={cn(
        "group/stats grid gap-3",
        variant === "cards" ? "grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]" : "grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-12",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  tip,
  tone,
  valueTestId,
  children,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  /** 라벨 옆 ⓘ 툴팁 */
  tip?: ReactNode;
  /** 숫자만 색을 쓴다(Kamino: 수익률만 초록) */
  tone?: "success" | "warning" | "danger";
  valueTestId?: string;
  /** 숫자 아래 단추·링크 */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1",
        "group-data-[variant=cards]/stats:rounded-xl group-data-[variant=cards]/stats:border group-data-[variant=cards]/stats:bg-card group-data-[variant=cards]/stats:p-4",
        className,
      )}
    >
      <span className="flex items-center gap-1 text-sm text-muted-foreground">
        {label}
        {tip ? <InfoTip>{tip}</InfoTip> : null}
      </span>
      <span
        className={cn(
          "tabular text-2xl font-semibold tracking-tight break-words group-data-[variant=inline]/stats:text-[1.6rem]",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-destructive",
        )}
        data-testid={valueTestId}
      >
        {value}
      </span>
      {children ? <div className="mt-1 flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}
