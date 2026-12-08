"use client";

// 지갑 연결 단추. 연결 전에는 지갑 고르기 대화상자, 연결 뒤에는 주소 알약(누르면 전체 주소·끊기).
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, LogOut, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clusterLabel, explorerAddressUrl, shortAddress, solanaConfig } from "@/lib/solana/config";
import { isTrialWalletName } from "@/lib/solana/trial-wallet";
import { Dialog, DialogTop } from "./Dialog";
import { TrialMark, TrialWalletButton, useTrialWallet } from "./TrialWallet";
import { useWalletError } from "./wallet-error";

export function WalletButton() {
  const { wallet, publicKey, connecting, connected, disconnect } = useWallet();
  const { error } = useWalletError();
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  // 화면을 떠날 때 열린 메뉴를 닫는다(Activity)
  useLayoutEffect(() => () => setMenu(false), []);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [menu]);

  const address = publicKey?.toBase58();
  const trial = isTrialWalletName(wallet?.adapter.name);

  if (connected && address) {
    return (
      <div className="relative" ref={wrap}>
        {/* .wal: e2e가 연결된 알약을 찾는 이름 */}
        <Button
          type="button"
          variant="outline"
          className="wal h-9 gap-2 rounded-full px-3 font-mono text-xs"
          aria-expanded={menu}
          aria-controls={menuId}
          onClick={() => setMenu((m) => !m)}
          title={address}
        >
          <i aria-hidden="true" className="size-2 rounded-full bg-success" />
          {trial ? <TrialMark /> : <span className="font-sans max-sm:hidden">{clusterLabel(solanaConfig.cluster)}</span>}
          {shortAddress(address)}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
        {menu ? (
          <div
            className="absolute top-[calc(100%+8px)] right-0 z-50 grid w-[min(20rem,calc(100vw-24px))] gap-3 rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
            id={menuId}
          >
            <div className="text-xs text-muted-foreground">{wallet?.adapter.name ?? "지갑"}으로 연결한 주소</div>
            {trial ? (
              <p className="text-xs text-muted-foreground" data-testid="trial-note">
                데모용 임시 주소예요. 실제 돈이 아니고, 새로고침하면 처음부터 다시 시작해요.
              </p>
            ) : null}
            <div className="rounded-lg bg-muted/60 p-2 font-mono text-xs break-all" data-testid="wallet-address">
              {address}
            </div>
            <div className="flex flex-wrap gap-2">
              {trial ? null : (
                <Button asChild variant="outline" size="sm">
                  <a href={explorerAddressUrl(address)} target="_blank" rel="noreferrer">
                    탐색기에서 보기 <ArrowUpRight />
                  </a>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMenu(false);
                  void disconnect();
                }}
              >
                <LogOut /> 연결 끊기
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <Button type="button" className="h-9 rounded-full px-4" onClick={() => setPicking(true)} disabled={connecting}>
        <Wallet />
        {connecting ? "연결 중…" : "지갑 연결"}
      </Button>
      {error ? (
        <span role="alert" className="max-w-56 text-xs text-destructive">
          {error}
        </span>
      ) : null}
      <WalletPicker open={picking} onClose={() => setPicking(false)} />
    </>
  );
}

/** 지갑 고르기 대화상자. 머리글 연결 단추와 지도 패널의 「지갑 연결」(DES-940)이 같이 쓴다 */
export function WalletPicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wallets, select } = useWallet();
  const { clear } = useWalletError();
  const titleId = useId();
  // 체험 지갑(데모 모드만)은 설치한 지갑 목록과 따로 아래에 둔다
  const usable = wallets.filter(
    (w) => !isTrialWalletName(w.adapter.name) && (w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable),
  );

  function pick(name: WalletName) {
    clear();
    select(name); // autoConnect가 켜져 있어 고르면 바로 연결을 부탁한다
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId} className="max-w-[min(26rem,calc(100vw-24px))]">
      <DialogTop onClose={onClose}>
        <h2 id={titleId} className="font-heading text-2xl">
          지갑 고르기
        </h2>
        <p className="text-sm text-muted-foreground">솔라나 {clusterLabel(solanaConfig.cluster)} 망에 붙어요. 메인넷에는 붙지 않아요.</p>
      </DialogTop>
      {usable.length ? (
        <div className="grid gap-2">
          {usable.map((w) => (
            <button
              key={w.adapter.name}
              type="button"
              onClick={() => pick(w.adapter.name)}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border bg-card px-3 py-2 text-left font-medium transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {/* 지갑이 주는 아이콘(data URI). next/image로 최적화할 대상이 아니다 */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.adapter.icon} alt="" className="size-7 rounded-lg" />
              {w.adapter.name}
              <small className="ml-auto text-xs font-normal text-muted-foreground">{w.readyState === WalletReadyState.Installed ? "설치됨" : "열기"}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm">
          이 브라우저에 솔라나 지갑이 없어요.{" "}
          <a className="text-teal underline underline-offset-4" href="https://phantom.com/download" target="_blank" rel="noreferrer">
            Phantom
          </a>
          이나{" "}
          <a className="text-teal underline underline-offset-4" href="https://solflare.com/download" target="_blank" rel="noreferrer">
            Solflare
          </a>{" "}
          확장을 설치하고, 설정에서 devnet(테스트넷 모드)을 켠 뒤 다시 눌러 주세요.
        </p>
      )}
      <TrialWalletChoice onStart={onClose} />
    </Dialog>
  );
}

/** 지갑 고르기 창 아래 「지갑 없이 체험하기」(데모 모드만, DES-975) */
function TrialWalletChoice({ onStart }: { onStart: () => void }) {
  const { available } = useTrialWallet();
  if (!available) return null;
  return (
    <div className="grid gap-2 border-t pt-4" data-testid="trial-choice">
      <p className="text-sm text-muted-foreground">지갑이 없어도 데모를 끝까지 눌러 볼 수 있어요. 브라우저 안에서 임시 주소를 만들고, 실제 돈은 오가지 않아요.</p>
      <TrialWalletButton onStart={onStart} testId="trial-wallet-picker" />
    </div>
  );
}
