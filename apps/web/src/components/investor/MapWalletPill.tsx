"use client";

// 지도 시계 패널의 지갑 알약. 연결한 실제 주소를 보인다(연결은 투자자 화면 머리글에서).
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { clusterLabel, shortAddress, solanaConfig } from "@/lib/solana/config";
import { isTrialWalletName } from "@/lib/solana/trial-wallet";

export function MapWalletPill() {
  const { publicKey, wallet } = useWallet();
  const address = publicKey?.toBase58();
  // 체험 지갑(데모)이면 실제 돈이 아님을 알게 「체험」을 붙인다(DES-975)
  const trial = address && isTrialWalletName(wallet?.adapter.name);
  return (
    <Link className="wal" href="/subscribe" title={address ?? "지갑 연결은 청약 화면에서"} style={{ textDecoration: "none" }}>
      {trial ? "체험" : clusterLabel(solanaConfig.cluster)} · {address ? shortAddress(address, 3, 3) : "지갑 연결 전"}
    </Link>
  );
}
