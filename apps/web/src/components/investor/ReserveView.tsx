"use client";

// Reserve 화면(와이어프레임 D, 입금 지연 기준). 보관 중인 내 몫, 해제 조건(연속 정상 입금), 회차별 기록.
// release_reserve는 조건이 맞으면 누구나 부르는 크랭크라 이 화면에 해제 단추를 둔다. 풀린 몫은 배당과 같이 claim으로 받는다.
// 배치는 Maple 유동성 칸(큰 숫자 + 막대) + 「Proof of reserves」 띠 + 얇은 줄 표를 따른다.
import { LEASE_MONITOR_PROGRAM_ID } from "@busan-voyage/client";
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { NoticeBar } from "@/components/bv/NoticeBar";
import { PageTitle } from "@/components/bv/PageTitle";
import { ProofBanner } from "@/components/bv/ProofBanner";
import { ReserveProgress } from "@/components/bv/ReserveProgress";
import { RoundHistoryTable } from "@/components/bv/RoundHistoryTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DEMO_ASSET } from "@/lib/lease/catalog";
import { cn } from "@/lib/utils";
import { useLease } from "./LeaseProvider";
import { TxLink } from "./TxLink";
import { ActionResult, MissingTx, pendingLabel, StatusPill, TxHistoryNote, usd } from "./ui";

export function ReserveView() {
  const { snap, loading, loadError, pending, phase, act } = useLease();
  const { connected } = useWallet();
  const asset = snap?.asset ?? DEMO_ASSET;
  const dec = asset.usdcDecimals;
  const keep = asset.reserveBps / 100;
  const need = asset.releaseAfterNormal;
  const res = snap?.reserve ?? null;
  const held = res?.myHeld ?? 0n;
  const streak = Math.min(need, res?.consecutiveNormal ?? 0);
  const claimable = snap?.investor?.claimable ?? 0n;
  const rounds = (snap?.rounds ?? []).filter((r) => r.status !== "open");
  const anyLate = rounds.some((r) => r.status === "late");

  const state = !res
    ? null
    : res.releasable
      ? { tone: "green", text: "해제 조건을 채웠어요. 아래 단추로 누구나 풀 수 있어요." }
      : held > 0n
        ? { tone: "amber", text: `정상 입금 ${streak}/${need}번 — ${need - streak}번 더 이어지면 풀려요.` }
        : res.myReleasedTotal > 0n
          ? { tone: "green", text: "보관분이 풀렸어요. 풀린 몫은 배당과 함께 받아요." }
          : { tone: "green", text: "지금 보관 중인 몫이 없어요." };

  return (
    <>
      <PageTitle title="Reserve · 보관 중인 내 몫" lead="리스료가 늦게 들어온 회차의 배당 일부를 따로 보관했다가, 입금이 정상으로 돌아오면 돌려줘요." />
      {!connected ? (
        <NoticeBar tone="info" variant="inline">
          지갑을 연결하면 보관 중인 내 몫이 보여요.
        </NoticeBar>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ReserveProgress
          label="보관 중인 내 몫"
          value={usd(held, dec)}
          valueTestId="reserve-held"
          sub={
            <>
              선사가 마감 뒤 {asset.lateAfterDays}일을 넘겨 리스료를 낸 회차는 그 회차 배당의 {keep}%를 이 금고에 보관해요. 사라지는 돈이 아니라, 입금이 정상으로
              돌아오면 돌려받아요.
            </>
          }
          done={streak}
          total={need}
          stepLabel="연속 정상 입금"
          stepStatus={
            state ? (
              <span role="status" className={cn(state.tone === "green" ? "text-success" : "text-warning")}>
                {state.text}
              </span>
            ) : null
          }
          footer={
            res && res.myReleasedTotal > 0n ? (
              <>
                <span className="text-muted-foreground">지금까지 풀린 내 몫</span>
                <span className="tabular font-semibold">{usd(res.myReleasedTotal, dec)}</span>
              </>
            ) : null
          }
        >
          {res?.releasable ? (
            <Button
              type="button"
              className="h-10 px-4"
              disabled={pending !== null}
              onClick={() => act("release", (src, signer) => src.releaseReserve(signer))}
              data-testid="release"
            >
              {pending === "release" ? pendingLabel(phase) : "보관분 해제하기"}
            </Button>
          ) : null}
          {claimable > 0n ? (
            <Button
              type="button"
              variant={res?.releasable ? "outline" : "default"}
              className="h-10 px-4"
              disabled={pending !== null}
              onClick={() => act("claim", (src, signer) => src.claim(signer))}
              data-testid="reserve-claim"
            >
              {pending === "claim" ? pendingLabel(phase) : `${usd(claimable, dec)} 받기`}
            </Button>
          ) : null}
          <Link className="inline-flex items-center gap-1 text-sm text-teal underline-offset-4 hover:underline" href="/dividends">
            배당 내역 보기 <ArrowRight className="size-3.5" />
          </Link>
          <div className="grid w-full gap-1 empty:hidden">
            <ActionResult k="release" okText="보관분이 풀렸어요" />
            <ActionResult k="claim" okText="받았어요" />
            <TxLink sig={res?.releaseTx} label="마지막 해제 기록" />
          </div>
        </ReserveProgress>

        <Card role="region" className="gap-3 py-5" aria-labelledby="when-h">
          <CardHeader className="px-5">
            <CardTitle id="when-h" className="font-heading text-xl font-normal">
              언제 돌려받나요?
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5">
            <ol className="grid gap-3 text-sm">
              {[
                `지연 뒤 리스료가 마감 안에 들어오는 정상 입금이 ${need}번 이어지면,`,
                "누구나 해제를 부를 수 있어요. 운영사 허락이 필요 없어요.",
                "풀린 몫은 지분대로 나뉘어 배당과 함께 「받기」로 받아요.",
              ].map((t, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">{i + 1}</span>
                  <span className="pt-0.5">{t}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>

      <ProofBanner
        title="보관 비율은 솔라나 프로그램이 정해요"
        body="입금 기록에 따라 자동으로 정해지고, 운영사도 임의로 바꿀 수 없어요."
        address={LEASE_MONITOR_PROGRAM_ID.toBase58()}
        addressLabel="프로그램 주소"
      />

      <RoundHistoryTable
        title="배당 회차별 기록"
        labelledBy="rec-h"
        summary={loading ? "체인에서 읽는 중…" : undefined}
        rows={[...rounds].reverse()}
        rowKey={(r) => r.index}
        rowTestId={(r) => `reserve-round-${r.index}`}
        empty={loadError ? <span className="text-destructive">읽지 못했어요: {loadError}</span> : loading ? "체인에서 읽는 중…" : "아직 기록된 회차가 없어요."}
        columns={[
          { key: "round", header: "회차", className: "w-24 whitespace-nowrap", cell: (r) => <span className="font-medium">{r.index}회차</span> },
          { key: "status", header: "리스료 입금", cell: (r) => <StatusPill status={r.status} /> },
          {
            key: "paid",
            header: "지급",
            cell: (r) => {
              const pct = r.status === "normal" ? 100 : r.status === "late" ? 100 - keep : 0;
              return (
                <>
                  {pct}%{connected && r.myPayout > 0n ? <span className="text-xs text-muted-foreground"> · {usd(r.myPayout, dec)}</span> : null}
                </>
              );
            },
          },
          {
            key: "kept",
            header: "보관",
            cell: (r) => {
              const pct = r.status === "late" ? keep : 0;
              return (
                <span className={cn(pct > 0 && "text-warning")}>
                  {pct}%{connected && r.myReserved > 0n ? <span className="text-xs"> · {usd(r.myReserved, dec)}</span> : null}
                </span>
              );
            },
          },
          { key: "tx", header: "온체인 기록", align: "right", cell: (r) => (r.depositTx ? <TxLink sig={r.depositTx} label="입금" /> : <MissingTx />) },
        ]}
        footer={
          <>
            {loadError && rounds.length ? <p className="text-destructive">읽지 못했어요: {loadError}</p> : null}
            <TxHistoryNote />
            {!anyLate && rounds.length ? <p>아직 늦은 회차가 없어 보관된 몫이 없어요.</p> : null}
          </>
        }
      />
    </>
  );
}
