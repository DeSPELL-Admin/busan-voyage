"use client";

// 운영자 화면 머리글. 투자자 메뉴는 두지 않는다(운영자 화면도 투자자 메뉴에 드러나지 않는다).
import { AppHeader } from "@/components/bv/AppHeader";
import { Pill } from "@/components/bv/StatusBadge";
import { ThemeToggle } from "@/components/bv/ThemeToggle";
import { WalletButton } from "@/components/investor/WalletButton";

export function OperatorHeader() {
  return (
    <AppHeader
      sub="운영자"
      right={
        <>
          <Pill tone="info">운영자 화면</Pill>
          <ThemeToggle />
          <WalletButton />
        </>
      }
    />
  );
}
