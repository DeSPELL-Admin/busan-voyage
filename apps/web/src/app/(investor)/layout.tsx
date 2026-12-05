import type { ReactNode } from "react";
import { DepositNotice } from "@/components/investor/AlertCenter";
import { InvestorHeader } from "@/components/investor/InvestorHeader";

// 투자자 화면(청약·배당·Reserve) 공통 틀. 지갑·리스 상태·알림은 루트 레이아웃의 Providers가 깐다.
// 입금 지연·미입금 알림은 머리글 위 띠로 알린다(지도 화면에는 띠를 두지 않는다).
export default function InvestorLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <DepositNotice />
      <InvestorHeader />
      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-4 pt-8 pb-20">{children}</main>
    </div>
  );
}
