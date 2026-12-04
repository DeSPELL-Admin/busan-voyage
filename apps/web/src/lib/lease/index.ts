// 화면이 부르는 리스채권 창구. NEXT_PUBLIC_LEASE_SOURCE로 고른다(빌드 때 박힌다).
//   demo(기본): 가짜 구현. 거래를 보내지 않는다.
//   chain: lease_monitor 프로그램(DES-868 @busan-voyage/client). NEXT_PUBLIC_LEASE_ASSET에 리스 자산 주소.
import type { Connection } from "@solana/web3.js";
import { createChainSource } from "./chain";
import { createDemoSource } from "./demo";
import type { LeaseSource } from "./types";

export type LeaseSourceKind = LeaseSource["kind"];

export function leaseSourceKind(): LeaseSourceKind {
  return process.env.NEXT_PUBLIC_LEASE_SOURCE === "chain" ? "chain" : "demo";
}

export function createLeaseSource(connection: Connection): LeaseSource {
  if (leaseSourceKind() === "chain") return createChainSource(connection, process.env.NEXT_PUBLIC_LEASE_ASSET ?? "");
  return createDemoSource();
}

export type * from "./types";
