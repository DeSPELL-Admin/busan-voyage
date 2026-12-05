// 머리글 틀. 참고: Kamino 윗줄(왼쪽 로고 · 가운데 메뉴 · 오른쪽 지갑), 1px 아래 선과 흐린 바탕
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark";

export function AppHeader({ sub, href, nav, right }: { sub?: string; href?: string; nav?: ReactNode; right: ReactNode }) {
  const brand = (
    <>
      <BrandMark className="size-8 shrink-0" />
      <span className="grid leading-tight">
        <b className="font-heading text-lg font-normal">Busan Voyage</b>
        {sub ? <small className="text-[11px] text-muted-foreground max-sm:hidden">{sub}</small> : null}
      </span>
    </>
  );
  return (
    <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
        {href ? (
          <Link href={href} className="flex items-center gap-2 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            {brand}
          </Link>
        ) : (
          <div className="flex items-center gap-2">{brand}</div>
        )}
        {nav ? (
          <nav aria-label="화면" className="flex flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-md:order-3 max-md:basis-full">
            {nav}
          </nav>
        ) : (
          <div className="flex-1" />
        )}
        <div className="ml-auto flex items-center gap-1.5">{right}</div>
      </div>
    </header>
  );
}

export function NavLink({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "inline-flex h-9 items-center rounded-full px-3.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        current && "bg-muted font-medium text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
