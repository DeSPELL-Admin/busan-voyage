// 체험 지갑(DES-975): 지갑 확장이 없는 사람도 데모 모드를 끝까지 눌러 보게 하는 브라우저 안 임시 지갑.
// 데모 모드(lib/lease/demo.ts)는 거래를 보내지 않고 주소만 쓰므로, 이 지갑은 주소만 만들고 서명·전송을 하지 않는다.
//   - 연결할 때마다 새 주소를 만든다. 비밀키는 남기지 않는다(주소만 쓰고 버린다). 새로고침하면 처음부터(데모 기록과 같다).
//   - signTransaction·signMessage를 두지 않아 useWallet().signTransaction이 비고, sendTransaction은 늘 거절한다.
//   - 체인 모드에서는 만들지도 연결하지도 않는다(trialWallets, connect의 kind 검사).
import { BaseWalletAdapter, WalletConnectionError, WalletReadyState, WalletSendTransactionError, type WalletName } from "@solana/wallet-adapter-base";
import { Keypair, type PublicKey } from "@solana/web3.js";

export const TRIAL_WALLET_NAME = "체험 지갑(데모)" as WalletName<"체험 지갑(데모)">;

// 지갑 고르기에 보이는 아이콘(글꼴에 기대지 않는 도형만): 남색 칸에 금색 점 세 개
const ICON =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" rx="7" fill="#2E3A59"/><circle cx="8" cy="14" r="2.4" fill="#FFC93C"/><circle cx="14" cy="14" r="2.4" fill="#FFC93C"/><circle cx="20" cy="14" r="2.4" fill="#FFC93C"/></svg>',
  );

type SourceKind = "demo" | "chain";

export class TrialWalletAdapter extends BaseWalletAdapter<"체험 지갑(데모)"> {
  readonly name = TRIAL_WALLET_NAME;
  readonly url = "https://busan-voyage.despell.io";
  readonly icon = ICON;
  readonly readyState = WalletReadyState.Loadable;
  readonly supportedTransactionVersions = null;
  connecting = false;
  private key: PublicKey | null = null;
  private readonly kind: SourceKind;

  constructor(kind: SourceKind) {
    super();
    this.kind = kind;
  }

  get publicKey(): PublicKey | null {
    return this.key;
  }

  async connect(): Promise<void> {
    // 이미 연결돼 있으면 같은 주소로 connect를 다시 알린다. 개발 모드(StrictMode)는 효과를 두 번 돌리며
    // 첫 연결 뒤 WalletProvider 상태를 지우는데, 그때 알리지 않으면 새로고침 뒤 자동 연결이 끊긴 채로 남는다
    if (this.key) {
      this.emit("connect", this.key);
      return;
    }
    if (this.kind !== "demo") {
      // error 이벤트로도 알려야 WalletProvider의 onError(지갑 단추 옆 글)에 보인다
      const e = new WalletConnectionError("체험 지갑은 데모 모드에서만 써요");
      this.emit("error", e);
      throw e;
    }
    // 주소만 쓴다. 비밀키는 이 함수 밖으로 나가지 않고 버려진다
    this.key = Keypair.generate().publicKey;
    this.emit("connect", this.key);
  }

  async disconnect(): Promise<void> {
    if (!this.key) return;
    this.key = null;
    this.emit("disconnect");
  }

  async sendTransaction(): Promise<never> {
    throw new WalletSendTransactionError("체험 지갑은 거래를 보내지 않아요");
  }
}

/** WalletProvider에 넣을 지갑 목록. 데모 모드에서만 체험 지갑 하나, 체인 모드는 빈 목록 */
export function trialWallets(kind: SourceKind): TrialWalletAdapter[] {
  return kind === "demo" ? [new TrialWalletAdapter(kind)] : [];
}

export const isTrialWalletName = (name: string | null | undefined): boolean => name === TRIAL_WALLET_NAME;
