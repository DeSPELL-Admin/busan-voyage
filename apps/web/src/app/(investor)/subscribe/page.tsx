import type { Metadata } from "next";
import { SubscribeView } from "@/components/investor/SubscribeView";

export const metadata: Metadata = { title: "청약 · Busan Voyage" };

export default function SubscribePage() {
  return <SubscribeView />;
}
