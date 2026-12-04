"use client";

// 운영자 화면 머리글. 투자자 메뉴는 두지 않는다(운영자 화면도 투자자 메뉴에 드러나지 않는다).
import { WalletButton } from "@/components/investor/WalletButton";

export function OperatorHeader() {
  return (
    <header className="pn hdr">
      <div className="brand">
        <b>Busan Voyage</b>
        <small>운영자</small>
      </div>
      <div className="rt">
        <span className="pill role">운영자 화면</span>
        <WalletButton />
      </div>
    </header>
  );
}
