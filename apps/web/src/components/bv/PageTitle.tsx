// 화면 제목 줄. 참고: Centrifuge 「Products / … / JTRSY」 빵부스러기 + 큰 상품 이름, Kamino 제목 옆 배지
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageTitle({ eyebrow, title, badge, lead, children, className }: { eyebrow?: ReactNode; title: ReactNode; badge?: ReactNode; lead?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-2", className)}>
      {eyebrow ? <div className="text-sm text-muted-foreground">{eyebrow}</div> : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-heading text-3xl leading-tight sm:text-4xl">{title}</h1>
        {badge}
      </div>
      {lead ? <p className="max-w-2xl text-muted-foreground">{lead}</p> : null}
      {children}
    </div>
  );
}
