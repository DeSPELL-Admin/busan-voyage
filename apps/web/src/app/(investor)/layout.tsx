import type { ReactNode } from "react";
import { InvestorHeader } from "@/components/investor/InvestorHeader";
import "@/components/investor/investor.css";

// 투자자 화면(청약·배당·Reserve) 공통 틀. 지갑·리스 상태·알림은 루트 레이아웃의 Providers가 깐다.
export default function InvestorLayout({ children }: { children: ReactNode }) {
  return (
    <div className="iv">
      <InvestorHeader />
      <main>{children}</main>
    </div>
  );
}
