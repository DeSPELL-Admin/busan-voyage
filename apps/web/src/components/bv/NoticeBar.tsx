"use client";

// 참고: Drift 맨 위 전체 폭 띠(닫기 ×) · 표 바로 위 회색 안내 줄(방패 아이콘 + 한 문장).
// 지연·미입금 알림은 이 띠로 알리고, 큰 창은 「자세히」를 눌렀을 때만 연다.
import { Info, ShieldAlert, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// 「잉크 + 점」(DES-957): 밝은 테마는 회색 면 + 남색 글자, 왼쪽 가는 선과 아이콘만 상태 색. 다크는 예전 색 그대로
const TONE = {
  warning: "bg-muted text-foreground shadow-[inset_3px_0_0_var(--mark-late)] dark:bg-warning-soft dark:text-warning dark:shadow-none",
  danger: "bg-muted text-foreground shadow-[inset_3px_0_0_var(--mark-missed)] dark:bg-danger-soft dark:text-destructive dark:shadow-none",
  info: "bg-muted text-foreground shadow-[inset_3px_0_0_var(--mark-ok)] dark:bg-info-soft dark:text-info dark:shadow-none",
  muted: "bg-muted text-muted-foreground",
} as const;

const ICON = {
  warning: "text-mark-late dark:text-current",
  danger: "text-mark-missed dark:text-current",
  info: "text-mark-ok dark:text-current",
  muted: "",
} as const;

export function NoticeBar({
  tone = "warning",
  variant = "top",
  children,
  onMore,
  moreLabel = "자세히",
  onDismiss,
  className,
  ...rest
}: {
  tone?: keyof typeof TONE;
  /** top: 화면 맨 위 전체 폭 띠 · inline: 표·칸 위 한 줄 */
  variant?: "top" | "inline";
  children: ReactNode;
  onMore?: () => void;
  moreLabel?: string;
  onDismiss?: () => void;
  className?: string;
} & Omit<ComponentProps<"div">, "children">) {
  const Icon = tone === "info" || tone === "muted" ? Info : ShieldAlert;
  return (
    <div
      role="status"
      className={cn(
        "flex items-center gap-2 text-sm",
        TONE[tone],
        variant === "top" ? "w-full justify-center px-4 py-2" : "rounded-[4px] px-3 py-2",
        className,
      )}
      {...rest}
    >
      <Icon className={cn("size-4 shrink-0", ICON[tone])} aria-hidden="true" />
      <span className={cn("min-w-0", variant === "top" && "text-center")}>{children}</span>
      {onMore ? (
        <Button type="button" variant="link" size="sm" className="h-auto shrink-0 px-1 text-current underline" onClick={onMore}>
          {moreLabel}
        </Button>
      ) : null}
      {onDismiss ? (
        <Button type="button" variant="ghost" size="icon-xs" className="ml-auto shrink-0 text-current hover:bg-transparent" aria-label="알림 띠 닫기" onClick={onDismiss}>
          <X />
        </Button>
      ) : null}
    </div>
  );
}
