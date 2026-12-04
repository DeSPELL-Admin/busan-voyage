import type { Metadata } from "next";
import { DividendsView } from "@/components/investor/DividendsView";

export const metadata: Metadata = { title: "배당 내역 · Busan Voyage" };

export default function DividendsPage() {
  return <DividendsView />;
}
