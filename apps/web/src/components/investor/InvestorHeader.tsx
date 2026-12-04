"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLease } from "./LeaseProvider";
import { TutorialButton } from "./Tutorial";
import { WalletButton } from "./WalletButton";

const NAV = [
  { href: "/", label: "항해 지도" },
  { href: "/subscribe", label: "청약" },
  { href: "/dividends", label: "배당" },
  { href: "/reserve", label: "Reserve" },
] as const;

export function InvestorHeader() {
  const path = usePathname();
  const { source } = useLease();
  return (
    <header className="pn hdr">
      <Link className="brand" href="/">
        <b>Busan Voyage</b>
        <small>스크러버 리스 토큰</small>
      </Link>
      <nav aria-label="화면">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="rt">
        {source.kind === "demo" ? (
          <span className="pill demo" title="거래를 체인에 보내지 않는 가짜 구현이에요">
            데모 모드
          </span>
        ) : null}
        <TutorialButton />
        <WalletButton />
      </div>
    </header>
  );
}
