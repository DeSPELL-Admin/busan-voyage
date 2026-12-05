"use client";

// 참고: Drift 맨 위 전체 폭 띠(닫기 ×) · 표 바로 위 회색 안내 줄(방패 아이콘 + 한 문장).
// 지연·미입금 알림은 이 띠로 알리고, 큰 창은 「자세히」를 눌렀을 때만 연다.
import { Info, ShieldAlert, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const TONE = {
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-destructive",
  info: "bg-info-soft text-info",
  muted: "bg-muted text-muted-foreground",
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
        variant === "top" ? "w-full justify-center px-4 py-2" : "rounded-lg px-3 py-2",
        className,
      )}
      {...rest}
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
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
