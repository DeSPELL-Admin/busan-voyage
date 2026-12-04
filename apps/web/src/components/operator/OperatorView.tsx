"use client";

// 운영자 리스료 입금 화면(DES-888). 다음 회차를 정상·지연·미입금 중 하나로 기록한다.
// 보내기 전에 회차·판정·배당·Reserve 나누기를 scripts/operator-deposit.mjs --dry-run과 같은 계산(lib/operator/plan.ts)으로 보인다.
// 운영자 키는 브라우저 지갑 안에 있고, 이 화면은 연결한 지갑에 서명만 부탁한다. 리스 운영자(authority)가 아닌 지갑이면 단추를 끈다.
import { dueTs, type PaymentRoundState } from "@busan-voyage/client";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TxLink } from "@/components/investor/TxLink";
import { StatusPill } from "@/components/investor/ui";
import { leaseSourceKind } from "@/lib/lease";
import { formatAmount, parseAmount } from "@/lib/money";
import { findDepositTx, loadOperator, type OperatorSnapshot, parseLeaseAddress, sendDeposit, UnsureTxError, walletBlocker } from "@/lib/operator/chain";
import { type LastResult, retryRound, type UnsureOutcome, unsureOutcome } from "@/lib/operator/guard";
import { DEPOSIT_KINDS, type DepositKind, planAll, type PlanText } from "@/lib/operator/plan";
import { clusterLabel, explorerAddressUrl, shortAddress, solanaConfig, solanaConfigError } from "@/lib/solana/config";
import { describeTxError } from "@/lib/solana/send";

const POLL_MS = 6000;
const DEFAULT_AMOUNT = "30,000";

const timeFmt = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Seoul",
});
const fmtTime = (ts: number) => timeFmt.format(new Date(ts * 1000));
/** 운영자 금액은 소수 6자리까지(입력과 체인 기록이 그 자리까지라 미리보기도 자르지 않는다) */
const usd = (units: bigint) => `${formatAmount(units, 6, 6)} USDC`;

/** 화면 글자: 투자자 화면처럼 회차는 1부터 */
const UI_TEXT: PlanText = { round: (r) => `${r + 1}회차`, time: fmtTime };

const KIND: Record<DepositKind, { label: string; rule: (keepPct: number, graceDays: number) => string }> = {
  normal: { label: "정상 입금", rule: () => "선사가 마감 하루 전에 냈다고 적어요. 리스료 100%가 배당 금고로 가요." },
  late: {
    label: "지연 입금",
    rule: (keep, grace) => `선사가 마감 + 유예 ${grace}일 + 2일에 냈다고 적어요. ${100 - keep}%는 배당, ${keep}%는 Reserve로 보관해요.`,
  },
  missed: { label: "미입금", rule: () => "금액 0으로 적어요. 이번 회차 배당은 없고, 보관 중인 Reserve는 그대로예요." },
};

type Last = LastResult;

export function OperatorView() {
  return (
    <>
      <div>
        <h1 className="ttl">운영자 · 리스료 입금 기록</h1>
        <p className="lead">선사에게 받은 리스료를 회차마다 기록해요. 판정과 배당·Reserve 나누기는 솔라나 프로그램이 해요.</p>
      </div>
      {leaseSourceKind() === "chain" ? (
        <OperatorChain />
      ) : (
        <div className="pn box sky" data-testid="op-demo">
          <p>
            지금은 데모 모드라 운영자 화면을 쓸 수 없어요. 웹을 <span className="mono">NEXT_PUBLIC_LEASE_SOURCE=chain</span>과 리스 주소로 띄워 주세요(README
            「운영자 화면」).
          </p>
        </div>
      )}
    </>
  );
}

function OperatorChain() {
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const leaseKey = useMemo(() => parseLeaseAddress(process.env.NEXT_PUBLIC_LEASE_ASSET ?? ""), []);
  const owner = publicKey?.toBase58() ?? null;

  const [loaded, setLoaded] = useState<{ owner: string | null; snap: OperatorSnapshot } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState(DEFAULT_AMOUNT);
  const [pending, setPending] = useState<DepositKind | null>(null);
  const [last, setLast] = useState<Last | null>(null);
  const [depositTxs, setDepositTxs] = useState<ReadonlyMap<number, string>>(new Map());
  // 찾는 중인 회차(읽기마다 다시 부르지 않게. 늦게 끝나도 결과는 버리지 않는다)
  const looking = useRef(new Set<number>());
  const reqId = useRef(0);
  // 한 번에 거래 하나(두 번 눌러 같은 회차를 두 번 보내지 않게). state는 렌더 뒤에야 바뀌어 ref로 막는다
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (solanaConfigError) return;
    const id = ++reqId.current;
    try {
      const snap = await loadOperator(connection, leaseKey, publicKey ?? null);
      if (id !== reqId.current) return;
      setLoaded({ owner: publicKey?.toBase58() ?? null, snap });
      setLoadError(null);
    } catch (e) {
      if (id !== reqId.current) return;
      setLoadError(describeTxError(e));
    }
    // publicKey 객체는 렌더마다 같지 않을 수 있어 주소 글자로 묶는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, leaseKey, owner]);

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

  const snap = loaded && loaded.owner === owner ? loaded.snap : null;
  const rounds = snap?.rounds;

  // 기록 거래 링크(회차마다 찾는다. 못 찾으면(색인이 늦음) 다음 읽기에 다시). 회차 계정은 그 회차 기록 뒤 바뀌지 않아
  // 결과를 버릴 까닭이 없다: 읽기가 6초보다 오래 걸려도 끝난 것은 담는다
  useEffect(() => {
    if (!rounds) return;
    for (const r of rounds) {
      if (depositTxs.has(r.round) || looking.current.has(r.round)) continue;
      looking.current.add(r.round);
      void findDepositTx(connection, r)
        .catch(() => undefined)
        .then((sig) => {
          looking.current.delete(r.round);
          if (sig) setDepositTxs((m) => (m.has(r.round) ? m : new Map([...m, [r.round, sig]])));
        });
    }
  }, [rounds, depositTxs, connection]);

  const amount = parseAmount(amountText);
  const amountError = amount === null ? "금액은 소수 6자리까지의 USDC 숫자예요." : amount === 0n ? "금액은 0보다 커야 해요. 미입금은 따로 적어요." : null;

  const plans = useMemo(() => (snap ? planAll(snap.lease, amount ?? 0n, snap.chainNow, UI_TEXT) : null), [snap, amount]);
  // 결과를 모르는 거래의 지금 상태: 그 회차가 기록됐는지, 기록 거래가 그 서명인지
  const unsure: UnsureOutcome | null = last?.ok === "unsure" && snap ? unsureOutcome(last, snap.lease.nextRound, depositTxs.get(last.round)) : null;

  const record = useCallback(
    async (kind: DepositKind) => {
      if (!publicKey || !snap || busy.current) return;
      busy.current = true;
      const expectRound = retryRound(last, snap.lease.nextRound);
      setPending(kind);
      setLast(null);
      try {
        const res = await sendDeposit(
          connection,
          { publicKey, signTransaction },
          leaseKey,
          { kind, amount: amount ?? 0n, expectRound },
          UI_TEXT,
          usd,
        );
        setLast({ ok: true, kind, round: res.plan.round, signature: res.signature });
        setDepositTxs((m) => new Map([...m, [res.plan.round, res.signature]]));
      } catch (e) {
        if (e instanceof UnsureTxError) setLast({ ok: "unsure", kind, round: e.round, signature: e.signature, message: e.message });
        else setLast({ ok: false, kind, message: describeTxError(e) });
      } finally {
        busy.current = false;
        setPending(null);
        await refresh();
      }
    },
    [publicKey, signTransaction, snap, connection, leaseKey, amount, refresh, last],
  );

  if (solanaConfigError) {
    return (
      <p role="alert" className="err">
        솔라나 설정이 잘못돼 읽지도 보내지도 않아요: {solanaConfigError}
      </p>
    );
  }
  if (!snap) {
    return loadError ? (
      <p role="alert" className="err" data-testid="op-load-error">
        읽지 못했어요: {loadError}
      </p>
    ) : (
      <p className="mute">체인에서 읽는 중…</p>
    );
  }

  const { lease, wallet, chainNow } = snap;
  const ended = lease.nextRound >= lease.totalRounds;
  const nextIndex = lease.nextRound + 1;
  const keepPct = lease.lateReserveBps / 100;
  const graceDays = Math.round(lease.lateGracePeriodSecs / 86_400);
  // 세 단추에 같이 걸리는 까닭(지갑·운영자·청약·계좌·SOL). 금액 부족은 단추마다 본다
  const common = walletBlocker(wallet, lease, null, (u) => usd(u)) ?? (lease.tokensSold === 0n ? "아직 청약된 SBL이 없어요. 투자자가 먼저 청약해야 입금을 적을 수 있어요." : null);

  return (
    <>
      <div className="cols">
        <section className="wide pn stack" aria-labelledby="op-next-h" data-testid="op-next">
          <h2 id="op-next-h" style={{ fontSize: 18 }} className="mute">
            {ended ? "리스 기간이 끝났어요" : "다음에 기록할 회차"}
          </h2>
          <span className="big" data-testid="op-next-round">
            {ended ? `${lease.totalRounds}회차 모두 기록됨` : `${nextIndex}회차`}
            <span className="small mute"> / {lease.totalRounds}회차</span>
          </span>
          <dl className="kv">
            <div>
              <dt>{ended ? "마지막 마감" : "이번 회차 마감"}</dt>
              <dd>{fmtTime(dueTs(lease, ended ? lease.totalRounds - 1 : lease.nextRound))}</dd>
            </div>
            <div>
              <dt>블록 시계(판정 기준)</dt>
              <dd>{fmtTime(chainNow)}</dd>
            </div>
            <div>
              <dt>연속 정상 입금</dt>
              <dd>
                {lease.consecutiveNormal} / {lease.releaseAfterNormalRounds}번
              </dd>
            </div>
            <div>
              <dt>보관 중인 Reserve</dt>
              <dd>{usd(lease.reserveBalance)}</dd>
            </div>
          </dl>
          {!ended ? (
            <label className="fld">
              이번 회차 리스료(정상·지연에 씀)
              <span className="amt">
                <input
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? "op-amt-err" : undefined}
                  data-testid="op-amount"
                />
                <span>USDC</span>
              </span>
              {amountError ? (
                <span id="op-amt-err" className="err">
                  {amountError}
                </span>
              ) : null}
            </label>
          ) : null}
        </section>

        <section className="narrow pn stack" aria-labelledby="op-who-h" data-testid="op-who">
          <h2 id="op-who-h" style={{ fontSize: 18 }} className="mute">
            운영자 확인
          </h2>
          <div className={`box ${wallet?.isAuthority ? "green" : wallet ? "red" : "sky"}`} role="status" data-testid="op-who-status">
            <p>
              {!wallet
                ? "운영자 지갑을 연결하면 기록 단추가 켜져요."
                : wallet.isAuthority
                  ? "연결한 지갑이 이 리스의 운영자예요."
                  : "연결한 지갑은 이 리스의 운영자가 아니에요. 기록할 수 없어요."}
            </p>
          </div>
          <dl className="kv">
            <div>
              <dt>망</dt>
              <dd>{clusterLabel(solanaConfig.cluster)}</dd>
            </div>
            <div>
              <dt>리스 운영자</dt>
              <dd className="mono" title={lease.authority.toBase58()}>
                <a href={explorerAddressUrl(lease.authority.toBase58())} target="_blank" rel="noreferrer">
                  {shortAddress(lease.authority.toBase58())}
                </a>
              </dd>
            </div>
            {wallet ? (
              <>
                <div>
                  <dt>{wallet.isAuthority ? "운영자 USDC" : "연결한 지갑 USDC"}</dt>
                  <dd data-testid="op-usdc">{wallet.usdcBalance === null ? "계좌 없음" : usd(wallet.usdcBalance)}</dd>
                </div>
                <div>
                  <dt>SOL(수수료)</dt>
                  <dd>{(wallet.lamports / LAMPORTS_PER_SOL).toFixed(3)} SOL</dd>
                </div>
              </>
            ) : null}
          </dl>
          <p className="note">
            {lease.vesselName} · 청약된 SBL {lease.tokensSold.toLocaleString("en-US")}개 · 리스 {shortAddress(lease.address.toBase58(), 6, 6)}
          </p>
        </section>
      </div>

      {common && !ended ? (
        <p role="alert" className="pn box red" data-testid="op-blocked" style={{ margin: 0 }}>
          {common}
        </p>
      ) : null}

      {!ended && plans ? (
        <section aria-label={`${nextIndex}회차 기록 고르기`} className="opk">
          {DEPOSIT_KINDS.map((kind) => {
            const p = plans[kind];
            const plan = p.ok ? p.plan : null;
            // 운영자가 아닌 지갑이면 그 지갑 잔액으로 「모자라요」를 보이지 않는다(위 공통 까닭 하나만)
            const short = !common && plan && wallet?.usdcBalance != null && plan.amount > wallet.usdcBalance ? `운영자 USDC가 모자라요(${usd(wallet.usdcBalance)} 있음).` : null;
            const reason = !p.ok ? p.reason : kind !== "missed" && amountError ? amountError : short;
            const disabled = !!common || !!reason || pending !== null;
            return (
              <article key={kind} className={`pn stack opc ${kind}`} data-testid={`op-card-${kind}`}>
                <div className="top">
                  <StatusPill status={kind} />
                  <span className="small mute">{nextIndex}회차</span>
                </div>
                <p className="small" style={{ margin: 0 }}>
                  {KIND[kind].rule(keepPct, graceDays)}
                </p>
                {plan ? (
                  <dl className="split">
                    <div>
                      <dt>선사 입금 시각</dt>
                      <dd>{plan.paidAt ? fmtTime(plan.paidAt) : "없음"}</dd>
                    </div>
                    <div>
                      <dt>리스료</dt>
                      <dd>{usd(plan.amount)}</dd>
                    </div>
                    <div>
                      <dt>→ 배당 금고</dt>
                      <dd data-testid={`op-${kind}-dividend`}>{usd(plan.toDividend)}</dd>
                    </div>
                    <div>
                      <dt>→ Reserve</dt>
                      <dd data-testid={`op-${kind}-reserve`}>{usd(plan.toReserve)}</dd>
                    </div>
                  </dl>
                ) : null}
                <button
                  type="button"
                  className={`btn ${kind === "normal" ? "pri" : ""}`}
                  disabled={disabled}
                  aria-describedby={reason ? `op-why-${kind}` : undefined}
                  onClick={() => void record(kind)}
                  data-testid={`op-record-${kind}`}
                >
                  {pending === kind ? "지갑 서명을 기다리는 중…" : `${nextIndex}회차 ${KIND[kind].label} 기록`}
                </button>
                {reason ? (
                  <p id={`op-why-${kind}`} className="small mute" style={{ margin: 0 }} data-testid={`op-reason-${kind}`}>
                    {reason}
                  </p>
                ) : null}
                <OpResult last={last} kind={kind} unsure={unsure} />
              </article>
            );
          })}
        </section>
      ) : null}
      {ended ? <OpResult last={last} kind={last?.kind ?? "normal"} unsure={unsure} /> : null}

      <p className="note">
        한 번 기록한 회차는 되돌릴 수 없어요. 투자자 화면은 몇 초마다 체인을 다시 읽어 배당·알림·Reserve가 따라 바뀌어요.
      </p>

      <RoundsTable rounds={snap.rounds} txs={depositTxs} />
    </>
  );
}

const UNSURE_TEXT: Record<Exclude<UnsureOutcome, "pending">, (round: number) => string> = {
  mine: (r) => `확인은 늦었지만 이 거래로 ${r}회차가 체인에 기록됐어요. 다음 회차는 새로 고른 뒤 보내요.`,
  other: (r) => `${r}회차는 다른 거래(다른 창이나 스크립트)로 기록됐어요. 이 거래는 들어가지 않았어요. 아래 기록한 회차 표를 보세요.`,
  landed: (r) => `${r}회차가 체인에 기록됐어요. 어느 거래로 기록됐는지 찾는 중이에요.`,
};

function OpResult({ last, kind, unsure }: { last: Last | null; kind: DepositKind; unsure: UnsureOutcome | null }) {
  if (!last || last.kind !== kind) return null;
  if (last.ok === "unsure") {
    const settled = unsure && unsure !== "pending" ? unsure : null;
    return (
      <div role="alert" className={`box ${settled === "mine" ? "green" : "amber"} small`} data-testid="op-unsure">
        <p>{settled ? UNSURE_TEXT[settled](last.round + 1) : last.message}</p>
        <TxLink sig={last.signature} label="보낸 거래" />
      </div>
    );
  }
  if (!last.ok) {
    return (
      <p role="alert" className="err" data-testid="op-error">
        {last.message}
      </p>
    );
  }
  return (
    <p role="status" className="small" style={{ margin: 0, display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }} data-testid="op-done">
      <span style={{ color: "var(--green)" }}>
        {last.round + 1}회차 {KIND[last.kind].label}을 기록했어요
      </span>
      <TxLink sig={last.signature} />
    </p>
  );
}

function RoundsTable({ rounds, txs }: { rounds: PaymentRoundState[]; txs: ReadonlyMap<number, string> }) {
  return (
    <section className="pn stack" aria-labelledby="op-rec-h">
      <h2 id="op-rec-h" style={{ fontSize: 20 }}>
        기록한 회차
      </h2>
      {rounds.length === 0 ? (
        <p className="mute">아직 기록한 회차가 없어요.</p>
      ) : (
        <div className="tbl">
          <table>
            <thead>
              <tr>
                <th scope="col">회차</th>
                <th scope="col">판정</th>
                <th scope="col">리스료</th>
                <th scope="col">배당</th>
                <th scope="col">Reserve</th>
                <th scope="col">온체인 기록</th>
              </tr>
            </thead>
            <tbody>
              {[...rounds].reverse().map((r) => (
                <tr key={r.round} data-testid={`op-round-${r.round + 1}`}>
                  <td>{r.round + 1}회차</td>
                  <td>
                    <StatusPill status={r.status} />
                  </td>
                  <td>{usd(r.amount)}</td>
                  <td>{usd(r.toDividend)}</td>
                  <td>{usd(r.toReserve)}</td>
                  <td>{txs.get(r.round) ? <TxLink sig={txs.get(r.round)} label="입금" /> : <span className="mute">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
