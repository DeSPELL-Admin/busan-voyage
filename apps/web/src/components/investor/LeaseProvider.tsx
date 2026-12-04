"use client";

// 리스채권 상태를 한곳에서 읽고(주기적으로 다시 읽고), 거래 단추가 부르는 동작을 모은다.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createLeaseSource } from "@/lib/lease";
import type { LeaseSnapshot, LeaseSource, TxResult, TxSigner } from "@/lib/lease/types";
import { solanaConfigError } from "@/lib/solana/config";
import { describeTxError } from "@/lib/solana/send";

const POLL_MS = 6000;

export type ActionKey = "subscribe" | "claim" | "release";

interface LeaseCtx {
  source: LeaseSource;
  snap: LeaseSnapshot | null;
  /** 첫 읽기 전 */
  loading: boolean;
  loadError: string | null;
  refresh(): Promise<void>;
  /** 지금 서명·확정을 기다리는 동작 */
  pending: ActionKey | null;
  /** 마지막 동작 결과(화면이 tx 링크나 오류를 보인다) */
  last: { key: ActionKey; ok: true; signature: string } | { key: ActionKey; ok: false; message: string } | null;
  act(key: ActionKey, run: (source: LeaseSource, signer: TxSigner) => Promise<TxResult>): Promise<TxResult | null>;
}

const Ctx = createContext<LeaseCtx | null>(null);

export function useLease(): LeaseCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLease는 LeaseProvider 안에서만 씁니다");
  return v;
}

export function LeaseProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const { publicKey, signTransaction, sendTransaction } = useWallet();
  const source = useMemo(() => createLeaseSource(connection), [connection]);
  // 어느 지갑으로 읽은 상태인지 같이 둔다. 지갑이 바뀌면 다시 읽을 때까지 옛 지갑 값을 보이지 않는다.
  const [loaded, setLoaded] = useState<{ owner: string | null; snap: LeaseSnapshot } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<ActionKey | null>(null);
  const [last, setLast] = useState<{ owner: string; result: NonNullable<LeaseCtx["last"]> } | null>(null);
  const owner = publicKey?.toBase58() ?? null;
  // 지갑이 바뀐 뒤 늦게 도착한 옛 지갑 결과를 버린다
  const reqId = useRef(0);
  // 거래는 한 번에 하나만(두 번 눌러 청약이 두 번 나가지 않게). state는 렌더 뒤에야 바뀌어 ref로 막는다.
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (solanaConfigError) return; // 설정이 틀리면 읽지도 보내지도 않는다(아래 loadError로 보인다)
    const id = ++reqId.current;
    try {
      const s = await source.load(publicKey ?? null);
      if (id !== reqId.current) return;
      setLoaded({ owner: publicKey?.toBase58() ?? null, snap: s });
      setLoadError(null);
    } catch (e) {
      if (id !== reqId.current) return;
      setLoadError(describeTxError(e));
    }
    // publicKey 객체는 렌더마다 같지 않을 수 있어 주소 글자로 묶는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, owner]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (alive) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  const act = useCallback<LeaseCtx["act"]>(
    async (key, run) => {
      if (!publicKey || busy.current) return null;
      busy.current = true;
      const who = publicKey.toBase58();
      setPending(key);
      setLast(null);
      try {
        const res = await run(source, { publicKey, signTransaction, sendTransaction });
        setLast({ owner: who, result: { key, ok: true, signature: res.signature } });
        await refresh();
        return res;
      } catch (e) {
        setLast({ owner: who, result: { key, ok: false, message: describeTxError(e) } });
        return null;
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [publicKey, signTransaction, sendTransaction, source, refresh],
  );

  const snap = loaded && loaded.owner === owner ? loaded.snap : null;
  const lastForOwner = last && last.owner === owner ? last.result : null;
  const value = useMemo<LeaseCtx>(
    () => {
      const err = solanaConfigError ? `솔라나 설정이 잘못됐어요: ${solanaConfigError}` : loadError;
      return { source, snap, loading: snap === null && err === null, loadError: err, refresh, pending, last: lastForOwner, act };
    },
    [source, snap, loadError, refresh, pending, lastForOwner, act],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
