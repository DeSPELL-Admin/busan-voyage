"use client";

import { usePathname } from "next/navigation";
import { AppHeader, NavLink } from "@/components/bv/AppHeader";
import { Pill } from "@/components/bv/StatusBadge";
import { ThemeToggle } from "@/components/bv/ThemeToggle";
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
    <AppHeader
      sub="스크러버 리스 토큰"
      href="/"
      nav={NAV.map((n) => (
        <NavLink key={n.href} href={n.href} current={path === n.href}>
          {n.label}
        </NavLink>
      ))}
      right={
        <>
          {source.kind === "demo" ? (
            <Pill tone="info" title="거래를 체인에 보내지 않는 가짜 구현이에요">
              데모<span className="max-sm:hidden"> 모드</span>
            </Pill>
          ) : null}
          <TutorialButton />
          <ThemeToggle />
          <WalletButton />
        </>
      }
    />
  );
}
