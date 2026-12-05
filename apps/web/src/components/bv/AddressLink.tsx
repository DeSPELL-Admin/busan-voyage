// 줄인 주소·거래 + ↗. 참고: Maple 대출 표 오른쪽 「0x7f11…5fd6 ↗」, Kamino 「DWSX…7KaP」
import { ArrowUpRight } from "lucide-react";
import { explorerAddressUrl, explorerTxUrl, shortAddress } from "@/lib/solana/config";
import { cn } from "@/lib/utils";

export function AddressLink({
  value,
  kind = "address",
  label,
  head = 4,
  tail = 4,
  className,
  ...rest
}: {
  value: string;
  kind?: "address" | "tx";
  /** 줄인 주소 앞 글자(「입금」, 「거래 보기」) */
  label?: string;
  head?: number;
  tail?: number;
  className?: string;
} & Omit<React.ComponentProps<"a">, "href">) {
  const href = kind === "tx" ? explorerTxUrl(value) : explorerAddressUrl(value);
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={value}
      className={cn("inline-flex items-center gap-1 text-sm whitespace-nowrap text-foreground underline-offset-4 hover:text-teal hover:underline", className)}
      {...rest}
    >
      {label ? <span>{label} ·</span> : null}
      <span className="font-mono text-xs">{shortAddress(value, head, tail)}</span>
      <ArrowUpRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
    </a>
  );
}
