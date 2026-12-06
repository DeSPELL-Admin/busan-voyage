"use client";

// 리스채권 상태를 한곳에서 읽고(주기적으로 다시 읽고), 거래 단추가 부르는 동작을 모은다.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createLeaseSource } from "@/lib/lease";
import type { LeaseSnapshot, LeaseSource, TxResult, TxSigner } from "@/lib/lease/types";
import { solanaConfigError } from "@/lib/solana/config";
import { describeTxError } from "@/lib/solana/send";

const POLL_MS = 6000;
/** 거래 확정 뒤 읽은 값이 그대로면(RPC 노드가 한발 늦음) 이만큼 쉬고 다시 읽는다 */
const SETTLE_RETRY_MS = 700;
const SETTLE_RETRIES = 2;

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
  /** pending 동작의 단계: 지갑 서명을 기다림(sign) → 서명 뒤 체인에 보내고 확정·새 값 읽기를 기다림(record) */
  phase: "sign" | "record" | null;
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
  const { publicKey, signTransaction } = useWallet();
  const source = useMemo(() => createLeaseSource(connection), [connection]);
  // 어느 지갑으로 읽은 상태인지 같이 둔다. 지갑이 바뀌면 다시 읽을 때까지 옛 지갑 값을 보이지 않는다.
  const [loaded, setLoaded] = useState<{ owner: string | null; snap: LeaseSnapshot } | null>(null);
  // 읽기 실패도 어느 지갑으로 읽다 난 것인지 같이 둔다. 지갑이 바뀌면 옛 실패를 보이지 않는다(읽는 중으로 보인다)
  const [loadError, setLoadError] = useState<{ owner: string | null; message: string } | null>(null);
  const [pending, setPending] = useState<ActionKey | null>(null);
  const [phase, setPhase] = useState<LeaseCtx["phase"]>(null);
  const [last, setLast] = useState<{ owner: string; result: NonNullable<LeaseCtx["last"]> } | null>(null);
  const owner = publicKey?.toBase58() ?? null;
  // 지갑이 바뀐 뒤 늦게 도착한 옛 지갑 결과를 버린다
  const reqId = useRef(0);
  // 거래는 한 번에 하나만(두 번 눌러 청약이 두 번 나가지 않게). state는 렌더 뒤에야 바뀌어 ref로 막는다.
  const busy = useRef(false);

  // 마지막으로 그린 상태(거래 뒤 새 값이 들어왔는지 견준다)
  const loadedRef = useRef(loaded);
  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  /** 읽어서 화면에 넣고, 읽은 상태를 돌려준다(실패하거나 더 새 읽기에 밀리면 null) */
  const loadNow = useCallback(async (): Promise<LeaseSnapshot | null> => {
    if (solanaConfigError) return null; // 설정이 틀리면 읽지도 보내지도 않는다(아래 loadError로 보인다)
    const id = ++reqId.current;
    try {
      const s = await source.load(publicKey ?? null);
      if (id !== reqId.current) return null;
      setLoaded({ owner: publicKey?.toBase58() ?? null, snap: s });
      setLoadError(null);
      return s;
    } catch (e) {
      if (id !== reqId.current) return null;
      setLoadError({ owner: publicKey?.toBase58() ?? null, message: describeTxError(e) });
      return null;
    }
    // publicKey 객체는 렌더마다 같지 않을 수 있어 주소 글자로 묶는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, owner]);

  const refresh = useCallback(async () => {
    await loadNow();
  }, [loadNow]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      // 거래 중에는 act가 직접 읽는다(정기 읽기가 끼어들어 확정 뒤 읽기를 밀어내지 않게)
      if (document.visibilityState === "visible" && !busy.current) await refresh();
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
      const before = loadedRef.current?.owner === who ? fingerprint(loadedRef.current.snap) : null;
      setPending(key);
      setPhase("sign");
      setLast(null);
      // 지갑이 서명을 돌려주면 단추를 「서명 기다림」에서 「체인에 기록 중」으로 바꾼다
      const signer: TxSigner = {
        publicKey,
        signTransaction: signTransaction
          ? async (tx) => {
              const signed = await signTransaction(tx);
              setPhase("record");
              return signed;
            }
          : undefined,
      };
      try {
        const res = await run(source, signer);
        setPhase("record");
        // 결과 문구와 새 숫자를 한 번에 보인다: 확정된 뒤 다시 읽고, 값이 그대로면(RPC 노드가 늦음) 조금 쉬고 한두 번 더 읽는다
        // (읽기가 실패해도 쉬고 다시 읽는다. 끝내 못 읽으면 결과만 보이고 정기 읽기가 이어 받는다)
        let s = await loadNow();
        for (let i = 0; i < SETTLE_RETRIES && (s === null || (before !== null && fingerprint(s) === before)); i++) {
          await new Promise((r) => setTimeout(r, SETTLE_RETRY_MS));
          s = await loadNow();
        }
        setLast({ owner: who, result: { key, ok: true, signature: res.signature } });
        return res;
      } catch (e) {
        setLast({ owner: who, result: { key, ok: false, message: describeTxError(e) } });
        return null;
      } finally {
        busy.current = false;
        setPending(null);
        setPhase(null);
      }
    },
    [publicKey, signTransaction, source, loadNow],
  );

  const snap = loaded && loaded.owner === owner ? loaded.snap : null;
  const lastForOwner = last && last.owner === owner ? last.result : null;
  const errorForOwner = loadError && loadError.owner === owner ? loadError.message : null;
  const value = useMemo<LeaseCtx>(
    () => {
      const err = solanaConfigError ? `솔라나 설정이 잘못됐어요: ${solanaConfigError}` : errorForOwner;
      return { source, snap, loading: snap === null && err === null, loadError: err, refresh, pending, phase, last: lastForOwner, act };
    },
    [source, snap, errorForOwner, refresh, pending, phase, lastForOwner, act],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * 거래로 바뀌는 계정 값(내 잔액·받은 배당·Reserve·회차 진행)만 모은 글자. 거래 뒤 새 값을 읽었는지 견준다.
 * 거래 링크(releaseTx 등)는 뒤에서 따로 찾아 채우므로 넣지 않는다(링크만 바뀌어도 새 값으로 착각하지 않게)
 */
function fingerprint(s: LeaseSnapshot): string {
  const r = s.reserve;
  return JSON.stringify(
    [
      s.investor,
      r && [r.myHeld, r.myReleasedTotal, r.consecutiveNormal, r.releasable],
      s.asset.tokensSold,
      s.asset.subscriptionOpen,
      s.rounds.map((x) => [x.status, x.claimed]),
    ],
    (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v),
  );
}
