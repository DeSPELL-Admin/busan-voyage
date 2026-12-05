"use client";

// 지갑 연결 단추. 연결 전에는 지갑 고르기 대화상자, 연결 뒤에는 주소 알약(누르면 전체 주소·끊기).
import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { clusterLabel, explorerAddressUrl, shortAddress, solanaConfig } from "@/lib/solana/config";
import { Dialog } from "./Dialog";
import { useWalletError } from "./wallet-error";

export function WalletButton() {
  const { wallets, wallet, publicKey, connecting, connected, select, disconnect } = useWallet();
  const { error, clear } = useWalletError();
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState(false);
  const titleId = useId();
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

  const usable = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  const address = publicKey?.toBase58();

  function pick(name: WalletName) {
    clear();
    select(name); // autoConnect가 켜져 있어 고르면 바로 연결을 부탁한다
    setPicking(false);
  }

  if (connected && address) {
    return (
      <div className="walwrap" ref={wrap}>
        <button type="button" className="wal" aria-expanded={menu} aria-controls={menuId} onClick={() => setMenu((m) => !m)} title={address}>
          <i aria-hidden="true" />
          {clusterLabel(solanaConfig.cluster)} · {shortAddress(address)}
        </button>
        {menu ? (
          <div className="pn walmenu" id={menuId}>
            <div className="small mute">{wallet?.adapter.name ?? "지갑"}으로 연결한 주소</div>
            <div className="mono" data-testid="wallet-address">
              {address}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a className="btn sm" href={explorerAddressUrl(address)} target="_blank" rel="noreferrer">
                탐색기에서 보기
              </a>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setMenu(false);
                  void disconnect();
                }}
              >
                연결 끊기
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <button type="button" className="btn pri sm" onClick={() => setPicking(true)} disabled={connecting}>
        {connecting ? "연결 중…" : "지갑 연결"}
      </button>
      {error ? (
        <span role="alert" className="err" style={{ maxWidth: 220 }}>
          {error}
        </span>
      ) : null}
      <Dialog open={picking} onClose={() => setPicking(false)} labelledBy={titleId}>
        <div className="pn">
          <div className="dh">
            <div>
              <h2 id={titleId}>지갑 고르기</h2>
              <p className="mute small">솔라나 {clusterLabel(solanaConfig.cluster)} 망에 붙어요. 메인넷에는 붙지 않아요.</p>
            </div>
            <button type="button" className="x" aria-label="닫기" onClick={() => setPicking(false)}>
              ×
            </button>
          </div>
          {usable.length ? (
            <div className="wl">
              {usable.map((w) => (
                <button key={w.adapter.name} type="button" onClick={() => pick(w.adapter.name)}>
                  {/* 지갑이 주는 아이콘(data URI). next/image로 최적화할 대상이 아니다 */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" />
                  {w.adapter.name}
                  <small>{w.readyState === WalletReadyState.Installed ? "설치됨" : "열기"}</small>
                </button>
              ))}
            </div>
          ) : (
            <p>
              이 브라우저에 솔라나 지갑이 없어요. <a href="https://phantom.com/download" target="_blank" rel="noreferrer">Phantom</a>이나{" "}
              <a href="https://solflare.com/download" target="_blank" rel="noreferrer">Solflare</a> 확장을 설치하고, 설정에서 devnet(테스트넷 모드)을 켠 뒤
              다시 눌러 주세요.
            </p>
          )}
        </div>
      </Dialog>
    </>
  );
}
