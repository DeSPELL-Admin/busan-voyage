// 브라우저가 붙는 솔라나 망. devnet(기본)과 로컬 validator만 허용한다. 메인넷은 막는다(DES-871 범위).
// NEXT_PUBLIC_ 값은 next build 때 번들에 박힌다(Next 환경변수 문서).

export type Cluster = "devnet" | "localnet";

const DEFAULT_RPC: Record<Cluster, string> = {
  devnet: "https://api.devnet.solana.com",
  localnet: "http://127.0.0.1:8899",
};

/** 메인넷 제네시스 해시. 붙은 RPC가 이 해시를 돌려주면 거래를 보내지 않는다. */
export const MAINNET_GENESIS_HASH = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

export interface SolanaConfig {
  cluster: Cluster;
  rpcUrl: string;
}

export function readSolanaConfig(env: { cluster?: string; rpcUrl?: string }): SolanaConfig {
  const raw = (env.cluster ?? "devnet").trim().toLowerCase();
  if (raw !== "devnet" && raw !== "localnet") {
    throw new Error(`NEXT_PUBLIC_SOLANA_CLUSTER는 devnet 또는 localnet만 됩니다: ${raw}`);
  }
  const cluster: Cluster = raw;
  const rpcUrl = (env.rpcUrl ?? "").trim() || DEFAULT_RPC[cluster];
  if (/mainnet/i.test(rpcUrl)) {
    throw new Error("메인넷 RPC에는 붙지 않습니다(devnet·로컬만).");
  }
  return { cluster, rpcUrl };
}

function loadSolanaConfig(): { config: SolanaConfig; error: string | null } {
  try {
    return {
      config: readSolanaConfig({ cluster: process.env.NEXT_PUBLIC_SOLANA_CLUSTER, rpcUrl: process.env.NEXT_PUBLIC_SOLANA_RPC_URL }),
      error: null,
    };
  } catch (e) {
    // 루트 레이아웃이 이 모듈을 읽으므로 여기서 던지면 지도까지 죽는다. 투자자 화면만 막는다
    return { config: { cluster: "devnet", rpcUrl: DEFAULT_RPC.devnet }, error: e instanceof Error ? e.message : String(e) };
  }
}

const loadedConfig = loadSolanaConfig();
/** 설정이 틀렸으면 devnet 기본값으로 읽기만 하고, 거래는 solanaConfigError로 막는다 */
export const solanaConfig: SolanaConfig = loadedConfig.config;
/** 솔라나 환경변수가 틀렸을 때 그 까닭(투자자 화면에 보이고 거래를 막는다) */
export const solanaConfigError: string | null = loadedConfig.error;

export const clusterLabel = (c: Cluster) => (c === "devnet" ? "devnet" : "로컬");

/** 솔라나 탐색기 거래 링크. 로컬 validator는 custom RPC로 연다. */
export function explorerTxUrl(signature: string, cfg: SolanaConfig = solanaConfig): string {
  const base = `https://explorer.solana.com/tx/${encodeURIComponent(signature)}`;
  if (cfg.cluster === "devnet") return `${base}?cluster=devnet`;
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(cfg.rpcUrl)}`;
}

export function explorerAddressUrl(address: string, cfg: SolanaConfig = solanaConfig): string {
  const base = `https://explorer.solana.com/address/${encodeURIComponent(address)}`;
  if (cfg.cluster === "devnet") return `${base}?cluster=devnet`;
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(cfg.rpcUrl)}`;
}

/** 7xKX…9fQa 꼴 */
export function shortAddress(a: string, head = 4, tail = 4): string {
  return a.length <= head + tail + 1 ? a : `${a.slice(0, head)}…${a.slice(-tail)}`;
}
