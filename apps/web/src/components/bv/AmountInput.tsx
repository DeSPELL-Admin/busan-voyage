// 큰 금액 입력칸(오른쪽에 단위). 참고: Centrifuge 투자 칸·Kamino 예치 칸의 큰 숫자 입력
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function AmountInput({ unit, className, ...rest }: { unit: string; className?: string } & Omit<ComponentProps<"input">, "className">) {
  return (
    <div
      className={cn(
        "flex h-14 items-center gap-2 rounded-xl border border-input bg-background px-4 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive dark:bg-input/30",
        className,
      )}
    >
      <input
        autoComplete="off"
        className="tabular w-full min-w-0 bg-transparent text-2xl font-semibold outline-none placeholder:text-muted-foreground/60"
        {...rest}
      />
      <span className="shrink-0 text-muted-foreground">{unit}</span>
    </div>
  );
}
