"use client";

// 운영자 리스료 입금 화면(DES-888). 다음 회차를 정상·지연·미입금 중 하나로 기록한다.
// 보내기 전에 회차·판정·배당·Reserve 나누기를 scripts/operator-deposit.mjs --dry-run과 같은 계산(lib/operator/plan.ts)으로 보인다.
// 운영자 키는 브라우저 지갑 안에 있고, 이 화면은 연결한 지갑에 서명만 부탁한다. 리스 운영자(authority)가 아닌 지갑이면 단추를 끈다.
// 배치는 Kamino 볼트 숫자 칸 + Centrifuge 오른쪽 행동 칸(탭: 정상·지연·미입금, 미리보기, 단추 하나) + Maple 얇은 줄 표.
import { dueTs, type PaymentRoundState } from "@busan-voyage/client";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActionPanel, ActionPreview } from "@/components/bv/ActionPanel";
import { AddressLink } from "@/components/bv/AddressLink";
import { AmountInput } from "@/components/bv/AmountInput";
import { KeyValueList } from "@/components/bv/KeyValueList";
import { NoticeBar } from "@/components/bv/NoticeBar";
import { PageTitle } from "@/components/bv/PageTitle";
import { RoundHistoryTable } from "@/components/bv/RoundHistoryTable";
import { StatCard, StatGrid } from "@/components/bv/StatGrid";
import { TxLink } from "@/components/investor/TxLink";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusPill } from "@/components/investor/ui";
import { leaseSourceKind } from "@/lib/lease";
import { formatAmount, parseAmount } from "@/lib/money";
import { findDepositTx, loadOperator, type OperatorSnapshot, parseLeaseAddress, sendDeposit, UnsureTxError, walletBlocker } from "@/lib/operator/chain";
import { type LastResult, retryRound, type UnsureOutcome, unsureOutcome } from "@/lib/operator/guard";
import { DEPOSIT_KINDS, type DepositKind, planAll, type PlanText } from "@/lib/operator/plan";
import { clusterLabel, solanaConfig, solanaConfigError } from "@/lib/solana/config";
import { cn } from "@/lib/utils";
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
      <PageTitle title="운영자 · 리스료 입금 기록" lead="선사에게 받은 리스료를 회차마다 기록해요. 판정과 배당·Reserve 나누기는 솔라나 프로그램이 해요." />
      {leaseSourceKind() === "chain" ? (
        <OperatorChain />
      ) : (
        <NoticeBar tone="info" variant="inline" data-testid="op-demo">
          지금은 데모 모드라 운영자 화면을 쓸 수 없어요. 웹을 <span className="font-mono text-xs">NEXT_PUBLIC_LEASE_SOURCE=chain</span>과 리스 주소로 띄워
          주세요(README 「운영자 화면」).
        </NoticeBar>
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
      <p role="alert" className="text-sm text-destructive">
        솔라나 설정이 잘못돼 읽지도 보내지도 않아요: {solanaConfigError}
      </p>
    );
  }
  if (!snap) {
    return loadError ? (
      <p role="alert" className="text-sm text-destructive" data-testid="op-load-error">
        읽지 못했어요: {loadError}
      </p>
    ) : (
      <p className="text-sm text-muted-foreground">체인에서 읽는 중…</p>
    );
  }

  const { lease, wallet, chainNow } = snap;
  const ended = lease.nextRound >= lease.totalRounds;
  const nextIndex = lease.nextRound + 1;
  const keepPct = lease.lateReserveBps / 100;
  const graceDays = Math.round(lease.lateGracePeriodSecs / 86_400);
  // 세 단추에 같이 걸리는 까닭(지갑·운영자·청약·계좌·SOL). 금액 부족은 단추마다 본다
  const common = walletBlocker(wallet, lease, null, (u) => usd(u)) ?? (lease.tokensSold === 0n ? "아직 청약된 SBL이 없어요. 투자자가 먼저 청약해야 입금을 적을 수 있어요." : null);

  const who = !wallet ? "none" : wallet.isAuthority ? "ok" : "no";

  return (
    <>
      <div data-testid="op-next">
        <StatGrid>
          <StatCard
            label={ended ? "리스 기간이 끝났어요" : "다음에 기록할 회차"}
            value={
              <span data-testid="op-next-round">
                {ended ? `${lease.totalRounds}회차 모두 기록됨` : `${nextIndex}회차`}
                <span className="text-base font-normal text-muted-foreground"> / {lease.totalRounds}회차</span>
              </span>
            }
          />
          <StatCard
            label={ended ? "마지막 마감" : "이번 회차 마감"}
            value={<span className="text-lg">{fmtTime(dueTs(lease, ended ? lease.totalRounds - 1 : lease.nextRound))}</span>}
            tip={`블록 시계(판정 기준) ${fmtTime(chainNow)}`}
          />
          <StatCard label="연속 정상 입금" value={<>{lease.consecutiveNormal} / {lease.releaseAfterNormalRounds}번</>} />
          <StatCard label="보관 중인 Reserve" value={usd(lease.reserveBalance)} tone={lease.reserveBalance > 0n ? "warning" : undefined} />
        </StatGrid>
      </div>

      {common && !ended ? (
        <NoticeBar tone="danger" variant="inline" role="alert" data-testid="op-blocked">
          {common}
        </NoticeBar>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="grid gap-6">
          <Card className="gap-3 py-5" aria-labelledby="op-who-h" data-testid="op-who">
            <CardHeader className="px-5">
              <CardTitle id="op-who-h" className="font-heading text-xl font-normal">
                운영자 확인
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 px-5">
              <div
                className={cn(
                  "flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm",
                  who === "ok" ? "bg-success-soft text-success" : who === "no" ? "bg-danger-soft text-destructive" : "bg-info-soft text-info",
                )}
                role="status"
                data-testid="op-who-status"
              >
                {who === "ok" ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
                <p>
                  {!wallet
                    ? "운영자 지갑을 연결하면 기록 단추가 켜져요."
                    : wallet.isAuthority
                      ? "연결한 지갑이 이 리스의 운영자예요."
                      : "연결한 지갑은 이 리스의 운영자가 아니에요. 기록할 수 없어요."}
                </p>
              </div>
              <KeyValueList
                dense
                items={[
                  { label: "망", value: clusterLabel(solanaConfig.cluster) },
                  { label: "리스 운영자", value: <AddressLink value={lease.authority.toBase58()} /> },
                  wallet ? { label: wallet.isAuthority ? "운영자 USDC" : "연결한 지갑 USDC", value: wallet.usdcBalance === null ? "계좌 없음" : usd(wallet.usdcBalance), valueTestId: "op-usdc" } : null,
                  wallet ? { label: "SOL(수수료)", value: `${(wallet.lamports / LAMPORTS_PER_SOL).toFixed(3)} SOL` } : null,
                  { label: "블록 시계(판정 기준)", value: fmtTime(chainNow) },
                  { label: "리스", value: <AddressLink value={lease.address.toBase58()} head={6} tail={6} /> },
                ]}
              />
              <p className="text-xs text-muted-foreground">
                {lease.vesselName} · 청약된 SBL {lease.tokensSold.toLocaleString("en-US")}개
              </p>
            </CardContent>
          </Card>
        </div>

        <ActionPanel title={ended ? "기록을 모두 마쳤어요" : `${nextIndex}회차 기록`} description={ended ? undefined : "판정을 고르고 미리보기를 확인한 뒤 기록해요."}>
          {!ended && plans ? (
            <>
              <div className="grid gap-2">
                <label htmlFor="op-amount" className="text-sm text-muted-foreground">
                  이번 회차 리스료(정상·지연에 씀)
                </label>
                <AmountInput
                  id="op-amount"
                  unit="USDC"
                  inputMode="decimal"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? "op-amt-err" : undefined}
                  data-testid="op-amount"
                />
                {amountError ? (
                  <span id="op-amt-err" className="text-sm text-destructive">
                    {amountError}
                  </span>
                ) : null}
              </div>
              <Tabs defaultValue="normal" className="gap-4" aria-label={`${nextIndex}회차 기록 고르기`}>
                <TabsList className="grid h-10! w-full grid-cols-3">
                  {DEPOSIT_KINDS.map((kind) => (
                    <TabsTrigger key={kind} value={kind} data-testid={`op-tab-${kind}`} className="gap-1.5">
                      <span aria-hidden="true" className={cn("size-1.5 rounded-full", kind === "normal" ? "bg-success" : kind === "late" ? "bg-warning" : "bg-destructive")} />
                      {KIND[kind].label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {DEPOSIT_KINDS.map((kind) => {
                  const p = plans[kind];
                  const plan = p.ok ? p.plan : null;
                  // 운영자가 아닌 지갑이면 그 지갑 잔액으로 「모자라요」를 보이지 않는다(위 공통 까닭 하나만)
                  const short = !common && plan && wallet?.usdcBalance != null && plan.amount > wallet.usdcBalance ? `운영자 USDC가 모자라요(${usd(wallet.usdcBalance)} 있음).` : null;
                  const reason = !p.ok ? p.reason : kind !== "missed" && amountError ? amountError : short;
                  const disabled = !!common || !!reason || pending !== null;
                  return (
                    // 미리보기 숫자는 탭을 고르기 전에도 읽히게 늘 그려 두고 고른 탭만 보인다
                    <TabsContent key={kind} value={kind} forceMount className="grid gap-3 data-[state=inactive]:hidden" data-testid={`op-card-${kind}`}>
                      <p className="text-sm text-muted-foreground">{KIND[kind].rule(keepPct, graceDays)}</p>
                      {plan ? (
                        <ActionPreview
                          rows={[
                            { label: "선사 입금 시각", value: plan.paidAt ? fmtTime(plan.paidAt) : "없음" },
                            { label: "리스료", value: usd(plan.amount) },
                            { label: "→ 배당 금고", value: usd(plan.toDividend), testId: `op-${kind}-dividend`, tone: plan.toDividend > 0n ? "success" : "muted" },
                            { label: "→ Reserve", value: usd(plan.toReserve), testId: `op-${kind}-reserve`, tone: plan.toReserve > 0n ? "warning" : "muted" },
                          ]}
                        />
                      ) : null}
                      <Button
                        type="button"
                        variant={kind === "normal" ? "default" : "outline"}
                        className="h-11 w-full rounded-xl text-[0.95rem] font-semibold whitespace-normal"
                        disabled={disabled}
                        aria-describedby={reason ? `op-why-${kind}` : undefined}
                        onClick={() => void record(kind)}
                        data-testid={`op-record-${kind}`}
                      >
                        {pending === kind ? "지갑 서명을 기다리는 중…" : `${nextIndex}회차 ${KIND[kind].label} 기록`}
                      </Button>
                      {reason ? (
                        <p id={`op-why-${kind}`} className="text-sm text-muted-foreground" data-testid={`op-reason-${kind}`}>
                          {reason}
                        </p>
                      ) : null}
                      <OpResult last={last} kind={kind} unsure={unsure} />
                    </TabsContent>
                  );
                })}
              </Tabs>
            </>
          ) : null}
          {ended ? <OpResult last={last} kind={last?.kind ?? "normal"} unsure={unsure} /> : null}
          <p className="border-t pt-3 text-xs text-muted-foreground">
            한 번 기록한 회차는 되돌릴 수 없어요. 투자자 화면은 몇 초마다 체인을 다시 읽어 배당·알림·Reserve가 따라 바뀌어요.
          </p>
        </ActionPanel>
      </div>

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
      <div
        role="alert"
        className={cn("grid gap-1 rounded-lg p-3 text-sm", settled === "mine" ? "bg-success-soft text-success" : "bg-warning-soft text-warning")}
        data-testid="op-unsure"
      >
        <p>{settled ? UNSURE_TEXT[settled](last.round + 1) : last.message}</p>
        <TxLink sig={last.signature} label="보낸 거래" />
      </div>
    );
  }
  if (!last.ok) {
    return (
      <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive" data-testid="op-error">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {last.message}
      </p>
    );
  }
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm" data-testid="op-done">
      <span className="inline-flex items-center gap-1.5 text-success">
        <CircleCheck className="size-4" aria-hidden="true" />
        {last.round + 1}회차 {KIND[last.kind].label}을 기록했어요
      </span>
      <TxLink sig={last.signature} />
    </p>
  );
}

function RoundsTable({ rounds, txs }: { rounds: PaymentRoundState[]; txs: ReadonlyMap<number, string> }) {
  return (
    <RoundHistoryTable
      title="기록한 회차"
      labelledBy="op-rec-h"
      rows={[...rounds].reverse()}
      rowKey={(r) => r.round}
      rowTestId={(r) => `op-round-${r.round + 1}`}
      empty="아직 기록한 회차가 없어요."
      columns={[
        { key: "round", header: "회차", className: "w-24 whitespace-nowrap", cell: (r) => <span className="font-medium">{r.round + 1}회차</span> },
        { key: "status", header: "판정", cell: (r) => <StatusPill status={r.status} /> },
        { key: "amount", header: "리스료", align: "right", cell: (r) => usd(r.amount) },
        { key: "div", header: "배당", align: "right", cell: (r) => usd(r.toDividend) },
        { key: "res", header: "Reserve", align: "right", cell: (r) => <span className={cn(r.toReserve > 0n && "text-warning")}>{usd(r.toReserve)}</span> },
        {
          key: "tx",
          header: "온체인 기록",
          align: "right",
          cell: (r) => (txs.get(r.round) ? <TxLink sig={txs.get(r.round)} label="입금" /> : <span className="text-muted-foreground">—</span>),
        },
      ]}
    />
  );
}
