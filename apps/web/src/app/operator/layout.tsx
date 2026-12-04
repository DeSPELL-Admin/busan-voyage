import type { ReactNode } from "react";
import { OperatorHeader } from "@/components/operator/OperatorHeader";
import "@/components/investor/investor.css";
import "@/components/operator/operator.css";

// 운영자 화면 틀. 투자자 화면과 같은 톤(investor.css)이고, 투자자 메뉴에는 링크가 없다(주소를 아는 사람만 연다).
// 지갑·리스 상태는 루트 레이아웃의 Providers가 깐다.
export default function OperatorLayout({ children }: { children: ReactNode }) {
  return (
    <div className="iv">
      <OperatorHeader />
      <main>{children}</main>
    </div>
  );
}
