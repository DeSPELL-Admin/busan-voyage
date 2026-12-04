import type { Metadata } from "next";
import { OperatorView } from "@/components/operator/OperatorView";

// 검색에 걸리지 않게 한다. 서명은 리스 운영자 지갑만 할 수 있어 주소가 알려져도 기록은 못 한다.
export const metadata: Metadata = { title: "운영자 · Busan Voyage", robots: { index: false, follow: false } };

export default function OperatorPage() {
  return <OperatorView />;
}
