import type { Metadata } from "next";
import { ReserveView } from "@/components/investor/ReserveView";

export const metadata: Metadata = { title: "Reserve · Busan Voyage" };

export default function ReservePage() {
  return <ReserveView />;
}
