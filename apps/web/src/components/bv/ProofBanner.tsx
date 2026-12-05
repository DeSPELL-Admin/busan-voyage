// 참고: Maple 「Proof of reserves」 띠(왼쪽 확인 띠 + 오른쪽 확인한 곳 ↗). 우리: 「보관 비율은 솔라나 프로그램이 정함 · 프로그램 주소 ↗」
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { explorerAddressUrl, shortAddress } from "@/lib/solana/config";
import { cn } from "@/lib/utils";

export function ProofBanner({ title, body, address, addressLabel, className }: { title: ReactNode; body?: ReactNode; address: string; addressLabel: ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-3 md:grid-cols-[3fr_2fr]", className)} data-testid="proof-banner">
      <div className="flex items-center gap-3 rounded-xl bg-accent px-4 py-4 text-accent-foreground">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-card text-teal">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <div className="grid gap-0.5">
          <span className="font-medium">{title}</span>
          {body ? <span className="text-sm opacity-80">{body}</span> : null}
        </div>
      </div>
      <a
        href={explorerAddressUrl(address)}
        target="_blank"
        rel="noreferrer"
        title={address}
        className="flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-4 hover:bg-muted/60"
      >
        <span className="grid gap-0.5">
          <span className="text-sm font-medium">{addressLabel}</span>
          <span className="font-mono text-xs text-muted-foreground">{shortAddress(address, 6, 6)}</span>
        </span>
        <ArrowUpRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </a>
    </div>
  );
}
