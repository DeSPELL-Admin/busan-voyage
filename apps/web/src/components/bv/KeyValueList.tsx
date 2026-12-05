// 참고: Centrifuge 「이름 … 값」 조건 줄(라벨 회색 왼쪽, 값 오른쪽, 줄 사이 얇은 선) · Kamino 정보 칸
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./InfoTip";

export interface KeyValueItem {
  label: ReactNode;
  value: ReactNode;
  tip?: ReactNode;
  valueTestId?: string;
  mono?: boolean;
}

export function KeyValueList({ items, dense = false, className }: { items: (KeyValueItem | null | false)[]; dense?: boolean; className?: string }) {
  return (
    <dl className={cn("divide-y", className)}>
      {items.filter((x): x is KeyValueItem => !!x).map((it, i) => (
        <div key={i} className={cn("flex items-start justify-between gap-4", dense ? "py-2" : "py-3")}>
          <dt className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
            {it.label}
            {it.tip ? <InfoTip>{it.tip}</InfoTip> : null}
          </dt>
          <dd className={cn("tabular min-w-0 text-right text-sm font-medium break-words", it.mono && "font-mono text-xs")} data-testid={it.valueTestId}>
            {it.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
