"use client";

// 「지갑 없이 체험하기」(DES-975). 데모 모드에서만 지갑 목록에 체험 지갑이 있어(lib/solana/trial-wallet.ts),
// 그 지갑이 없으면(체인 모드) 단추도 「체험」 표시도 그리지 않는다.
import { useWallet } from "@solana/wallet-adapter-react";
import { CirclePlay } from "lucide-react";
import { Button } from "@/components/ui/button";
import { leaseSourceKind } from "@/lib/lease";
import { isTrialWalletName, TRIAL_WALLET_NAME } from "@/lib/solana/trial-wallet";
import { cn } from "@/lib/utils";
import { useWalletError } from "./wallet-error";

export function useTrialWallet() {
  const { wallets, wallet, connected, connecting, select } = useWallet();
  const { clear } = useWalletError();
  // 체인 모드는 Providers가 체험 지갑을 넣지 않지만, 모드도 함께 본다(두 겹)
  const available = leaseSourceKind() === "demo" && wallets.some((w) => isTrialWalletName(w.adapter.name));
  function start() {
    if (!available) return;
    clear();
    // 이미 체험 지갑을 골라 둔 채 끊겨 보이면 select가 아무것도 하지 않아 어댑터에 직접 연결을 부탁한다.
    // useWallet().connect는 어댑터가 이미 연결돼 있으면(개발 모드 StrictMode가 화면 상태만 지운 때) 그냥 돌아가
    // connect 이벤트가 다시 나지 않는다. 어댑터는 다시 알린다. 실패는 어댑터가 error 이벤트로 알려 onError가 보인다
    if (isTrialWalletName(wallet?.adapter.name)) {
      if (!connected) wallet!.adapter.connect().catch(() => {});
      return;
    }
    select(TRIAL_WALLET_NAME); // autoConnect가 켜져 있어 고르면 바로 연결된다
  }
  return { available, connecting, start };
}

/** 「지갑 없이 체험하기」 단추. button: 테두리 단추 · link: 안내 문장 안 글자 단추 */
export function TrialWalletButton({
  variant = "button",
  className,
  onStart,
  testId = "trial-wallet",
}: {
  variant?: "button" | "link";
  className?: string;
  /** 누른 뒤(지갑 고르기 창 닫기 등) */
  onStart?: () => void;
  testId?: string;
}) {
  const { available, connecting, start } = useTrialWallet();
  if (!available) return null;
  const go = () => {
    start();
    onStart?.();
  };
  if (variant === "link") {
    return (
      <Button type="button" variant="link" size="sm" className={cn("h-auto px-0 text-current underline", className)} onClick={go} disabled={connecting} data-testid={testId}>
        지갑 없이 체험하기
      </Button>
    );
  }
  return (
    <Button type="button" variant="outline" className={cn("h-10 w-full rounded-xl", className)} onClick={go} disabled={connecting} data-testid={testId}>
      <CirclePlay />
      지갑 없이 체험하기
    </Button>
  );
}

/** 연결된 지갑이 체험 지갑이면 붙이는 「체험」 표시(실제 돈이 아님) */
export function TrialMark({ className }: { className?: string }) {
  return (
    <span
      className={cn("rounded-[4px] bg-gold px-1.5 py-0.5 font-sans text-[11px] leading-none font-semibold text-[#0f2140]", className)}
      title="데모용 임시 주소예요. 실제 돈이 아니에요."
      data-testid="trial-mark"
    >
      체험
    </span>
  );
}
