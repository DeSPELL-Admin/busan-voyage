"use client";

// 지갑(wallet-standard 지갑 어댑터) · 리스채권 상태 · 알림 모달을 앱 전체에 깐다.
// 지도에서도 ECA 알림이 떠야 해서 루트 레이아웃에 둔다.
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import type { WalletError } from "@solana/wallet-adapter-base";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { leaseSourceKind } from "@/lib/lease";
import { solanaConfig } from "@/lib/solana/config";
import { trialWallets } from "@/lib/solana/trial-wallet";
import { AlertCenter } from "./AlertCenter";
import { LeaseProvider } from "./LeaseProvider";
import { WalletErrorContext } from "./wallet-error";

export function Providers({ children }: { children: ReactNode }) {
  // Phantom·Solflare·Backpack 등은 wallet-standard로 스스로 등록되므로 따로 넣지 않는다.
  // 데모 모드에서만 지갑 확장 없이 쓰는 체험 지갑을 함께 넣는다(DES-975). 체인 모드는 빈 목록
  const wallets = useMemo(() => trialWallets(leaseSourceKind()), []);
  const [walletError, setWalletError] = useState<string | null>(null);
  const onError = useCallback((e: WalletError) => {
    // 콘솔에 찍지 않고 지갑 단추 옆에 보인다
    const m = e.message || e.name;
    setWalletError(/reject|cancel|denied|declined/i.test(m) ? "지갑에서 연결을 취소했어요." : `지갑 오류: ${m}`);
  }, []);
  const errCtx = useMemo(() => ({ error: walletError, clear: () => setWalletError(null) }), [walletError]);

  return (
    <ConnectionProvider endpoint={solanaConfig.rpcUrl} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={wallets} autoConnect onError={onError} localStorageKey="bv.walletName">
        <WalletErrorContext.Provider value={errCtx}>
          <TooltipProvider delayDuration={150}>
            <LeaseProvider>
              <AlertCenter>{children}</AlertCenter>
            </LeaseProvider>
          </TooltipProvider>
        </WalletErrorContext.Provider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
