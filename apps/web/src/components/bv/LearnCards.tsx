// 참고: Kamino 「Learn more about earning」 설명 카드 3개. 우리 「처음이세요?」 튜토리얼 들머리
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface LearnCard {
  icon: LucideIcon;
  title: string;
  body?: ReactNode;
  onOpen?: () => void;
}

export function LearnCards({ title, cards, className }: { title: ReactNode; cards: LearnCard[]; className?: string }) {
  return (
    <section className={cn("grid gap-3", className)} aria-label={typeof title === "string" ? title : undefined}>
      <h2 className="font-heading text-xl">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map(({ icon: Icon, title: t, body, onOpen }) => (
          <button
            key={t}
            type="button"
            onClick={onOpen}
            className={cn(
              "rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              // 부제가 없으면 아이콘과 제목을 한 줄로(빈 자리를 남기지 않는다)
              body ? "grid content-start gap-2" : "flex items-center gap-3",
            )}
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-parchment text-foreground">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="font-medium">{t}</span>
            {body ? <span className="text-sm text-muted-foreground">{body}</span> : null}
          </button>
        ))}
      </div>
    </section>
  );
}
