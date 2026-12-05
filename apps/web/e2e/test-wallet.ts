// Playwright 시험 지갑. 페이지에는 wallet-standard 지갑(공개키만)을 등록하고, 서명은 Node 쪽에서 한다.
// 비밀키는 이 Node 프로세스 메모리에만 있고 페이지·파일·로그로 나가지 않는다.
// 로컬 validator·devnet 전용 시험 키로만 쓴다.
import type { Page } from "@playwright/test";
import { type Keypair, VersionedTransaction } from "@solana/web3.js";

export const TEST_WALLET_NAME = "Busan Test Wallet";

export async function installTestWallet(page: Page, keypair: Keypair): Promise<void> {
  await page.exposeFunction("__bvTestSign", (bytes: number[]) => {
    // VersionedTransaction은 legacy 메시지도 읽는다. 우리 키 자리에만 서명을 넣고 나머지 서명은 그대로 둔다.
    const tx = VersionedTransaction.deserialize(Uint8Array.from(bytes));
    tx.sign([keypair]);
    return Array.from(tx.serialize());
  });

  await page.addInitScript(
    ({ name, address, publicKey }) => {
      const sign = (window as unknown as { __bvTestSign(b: number[]): Promise<number[]> }).__bvTestSign;
      const chains = ["solana:devnet", "solana:localnet", "solana:testnet"] as const;
      const account = {
        address,
        publicKey: Uint8Array.from(publicKey),
        chains,
        features: ["solana:signTransaction"],
      };
      const listeners: Record<string, Set<(p: unknown) => void>> = { change: new Set() };
      const wallet = {
        version: "1.0.0",
        name,
        icon: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><rect width="28" height="28" rx="7" fill="#FFC93C"/><text x="14" y="19" font-size="13" text-anchor="middle" fill="#2E3A59">T</text></svg>'),
        chains,
        accounts: [] as (typeof account)[],
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => {
              wallet.accounts = [account];
              listeners.change!.forEach((l) => l({ accounts: wallet.accounts }));
              return { accounts: wallet.accounts };
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              wallet.accounts = [];
              listeners.change!.forEach((l) => l({ accounts: wallet.accounts }));
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (event: string, l: (p: unknown) => void) => {
              (listeners[event] ??= new Set()).add(l);
              return () => listeners[event]!.delete(l);
            },
          },
          "solana:signTransaction": {
            version: "1.0.0",
            supportedTransactionVersions: ["legacy", 0],
            signTransaction: async (...inputs: { transaction: Uint8Array }[]) =>
              Promise.all(inputs.map(async (i) => ({ signedTransaction: Uint8Array.from(await sign(Array.from(i.transaction))) }))),
          },
        },
      };
      const register = (api: { register(w: unknown): void }) => api.register(wallet);
      const ev = new Event("wallet-standard:register-wallet");
      Object.defineProperty(ev, "detail", { value: register });
      window.dispatchEvent(ev);
      window.addEventListener("wallet-standard:app-ready", (e) => register((e as CustomEvent).detail));
    },
    { name: TEST_WALLET_NAME, address: keypair.publicKey.toBase58(), publicKey: Array.from(keypair.publicKey.toBytes()) },
  );
}

/** 머리글 「지갑 연결」 → 시험 지갑 고르기 */
export async function connectTestWallet(page: Page): Promise<void> {
  await page.getByRole("button", { name: "지갑 연결" }).click();
  await page.getByRole("button", { name: new RegExp(TEST_WALLET_NAME) }).click();
  await page.locator(".wal").first().waitFor();
}
