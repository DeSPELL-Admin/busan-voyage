"use client";

// 지도 시계 패널의 지갑 알약. 연결한 실제 주소를 보인다(연결은 투자자 화면 머리글에서).
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { clusterLabel, shortAddress, solanaConfig } from "@/lib/solana/config";

export function MapWalletPill() {
  const { publicKey } = useWallet();
  const address = publicKey?.toBase58();
  return (
    <Link className="wal" href="/subscribe" title={address ?? "지갑 연결은 청약 화면에서"} style={{ textDecoration: "none" }}>
      {clusterLabel(solanaConfig.cluster)} · {address ? shortAddress(address, 3, 3) : "지갑 연결 전"}
    </Link>
  );
}
