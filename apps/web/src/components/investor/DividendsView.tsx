"use client";

// 배당 타임라인: 회차마다 입금 판정·내 배당·받기 단추.
// 프로그램의 claim은 받지 않은 회차(와 풀린 Reserve 몫)를 모아 한 번에 준다. 그래서 받기 단추는
// 받지 않은 회차 중 가장 최근 회차와 맨 위 요약에만 두고, 몇 회차를 한꺼번에 받는지 적는다.
// 배치는 Kamino 「내 자리」 숫자 칸 3개 + Maple 표(카드 없이 얇은 줄, 오른쪽 기록 ↗)를 따른다.
import { useWallet } from "@solana/wallet-adapter-react";
import { ArrowRight, Info } from "lucide-react";
import Link from "next/link";
import { NoticeBar } from "@/components/bv/NoticeBar";
import { PageTitle } from "@/components/bv/PageTitle";
import { RoundHistoryTable } from "@/components/bv/RoundHistoryTable";
import { StatCard, StatGrid } from "@/components/bv/StatGrid";
import { Pill } from "@/components/bv/StatusBadge";
import { Button } from "@/components/ui/button";
import { DEMO_ASSET } from "@/lib/lease/catalog";
import type { RoundInfo } from "@/lib/lease/types";
import { useAlerts } from "./AlertCenter";
import { useLease } from "./LeaseProvider";
import { TxLink } from "./TxLink";
import { ActionResult, fmtDate, MissingTx, pendingLabel, StatusPill, TxHistoryNote, usd } from "./ui";

const DAY = 86_400_000;

export function DividendsView() {
  const { snap, loading, loadError, pending, phase, act } = useLease();
  const { connected } = useWallet();
  const { show } = useAlerts();
  const asset = snap?.asset ?? DEMO_ASSET;
  const dec = asset.usdcDecimals;
  const rounds = snap?.rounds ?? [];
  const unclaimed = (r: RoundInfo) => (r.status === "normal" || r.status === "late") && r.myPayout > 0n && !r.claimed;
  const open = rounds.filter(unclaimed);
  const newestOpen = open.at(-1)?.index ?? null;
  const range = open.length > 1 ? `${open[0]!.index}~${newestOpen}회차` : newestOpen !== null ? `${newestOpen}회차` : "";
  const got = snap?.investor?.totalClaimed ?? 0n;
  const waiting = snap?.investor?.claimable ?? 0n;
  const held = snap?.reserve?.myHeld ?? 0n;
  const busy = pending === "claim";
  const claim = () => act("claim", (src, signer) => src.claim(signer));
  const claimBtn = (label: string, testid: string, small = false) => (
    <Button type="button" className={small ? "h-8 px-3" : "h-9 px-4"} disabled={pending !== null || waiting <= 0n} onClick={claim} data-testid={testid}>
      {busy ? pendingLabel(phase) : label}
    </Button>
  );
  const holder = (snap?.investor?.sblBalance ?? 0n) > 0n || rounds.some((r) => r.myPayout > 0n || r.myReserved > 0n);

  const daysLateOf = (r: RoundInfo) => (r.dueAt && r.paidAt ? Math.floor((r.paidAt.getTime() - r.dueAt.getTime()) / DAY) : null);

  return (
    <>
      <PageTitle title="배당 내역" lead="리스료가 들어온 회차마다 내 배당이 생겨요. 「배당 받기」를 누르면 지갑으로 USDC가 들어와요." />

      {!connected ? (
        <NoticeBar tone="info" variant="inline">
          지갑을 연결하면 내 배당이 보여요. 아래는 회차별 입금 기록이에요.
        </NoticeBar>
      ) : !holder && snap ? (
        <NoticeBar tone="info" variant="inline">
          아직 이 상품의 SBL이 없어요.{" "}
          <Link className="underline underline-offset-4" href="/subscribe">
            청약
          </Link>
          하면 다음 회차부터 배당이 생겨요.
        </NoticeBar>
      ) : null}

      <StatGrid>
        <StatCard label="받은 배당" value={usd(got, dec)} valueTestId="claimed-total" />
        <StatCard label="지금 받을 수 있어요" value={usd(waiting, dec)} tone={waiting > 0n ? "success" : undefined}>
          {waiting > 0n ? claimBtn("모두 받기", "claim-all") : null}
          <ActionResult k="claim" okText="배당을 받았어요" />
        </StatCard>
        <StatCard label="Reserve에 보관 중" value={usd(held, dec)} tip="늦게 들어온 회차의 배당 일부예요. 정상 입금이 이어지면 풀려요.">
          <Link className="inline-flex items-center gap-1 text-sm text-teal underline-offset-4 hover:underline" href="/reserve">
            언제 돌려받나요? <ArrowRight className="size-3.5" />
          </Link>
        </StatCard>
      </StatGrid>

      <RoundHistoryTable
        title="회차별 배당"
        labelledBy="tl-h"
        summary={loading ? "체인에서 읽는 중…" : rounds.length ? `${rounds.length}회차` : undefined}
        rows={[...rounds].reverse()}
        rowKey={(r) => r.index}
        rowTestId={(r) => `round-${r.index}`}
        empty={loadError ? <span className="text-destructive">읽지 못했어요: {loadError}</span> : loading ? "체인에서 읽는 중…" : "아직 회차가 없어요."}
        columns={[
          {
            key: "round",
            header: "회차",
            className: "w-28",
            cell: (r) => (
              <div className="grid">
                <span className="font-medium">{r.index}회차</span>
                <span className="text-xs text-muted-foreground">마감 {fmtDate(r.dueAt)}</span>
              </div>
            ),
          },
          {
            key: "status",
            header: "입금",
            cell: (r) => {
              const late = daysLateOf(r);
              return (
                <div className="grid justify-items-start gap-1">
                  <StatusPill status={r.status} />
                  {r.paidAt ? (
                    <span className="text-xs text-muted-foreground">
                      {fmtDate(r.paidAt)}
                      {late !== null && late > 0 ? ` (${late}일 늦음)` : ""}
                    </span>
                  ) : null}
                </div>
              );
            },
          },
          {
            key: "mine",
            header: "내 배당",
            cell: (r) =>
              r.status === "open" ? (
                <span className="text-muted-foreground">—</span>
              ) : r.status === "missed" ? (
                <span className="text-sm text-muted-foreground">이번 회차 배당 없음</span>
              ) : (
                <div className="grid justify-items-start gap-0.5">
                  <span className="font-semibold">{usd(r.myPayout, dec)}</span>
                  {r.myReserved > 0n ? (
                    <span className="flex flex-wrap items-center gap-x-1 text-xs text-warning">
                      보관 {usd(r.myReserved, dec)} ({asset.reserveBps / 100}%)
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="h-auto px-0 text-xs text-warning underline"
                        onClick={() =>
                          show({
                            kind: "late",
                            key: `late:${asset.address}:${r.index}`,
                            round: r.index,
                            daysLate: daysLateOf(r),
                            myPayout: r.myPayout,
                            myReserved: r.myReserved,
                          })
                        }
                      >
                        <Info className="size-3" />
                        왜 보관됐나요?
                      </Button>
                    </span>
                  ) : null}
                </div>
              ),
          },
          {
            key: "claim",
            header: "받기",
            cell: (r) =>
              r.index === newestOpen ? (
                claimBtn(open.length > 1 ? `${range} 한 번에 받기` : "배당 받기", `claim-${r.index}`, true)
              ) : unclaimed(r) ? (
                <Pill title={`${newestOpen}회차 단추로 같이 받아요`}>받을 수 있어요 · {newestOpen}회차와 같이</Pill>
              ) : r.claimed && r.myPayout > 0n ? (
                <Pill tone="success">받았어요 ✓</Pill>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
          {
            key: "tx",
            header: "온체인 기록",
            align: "right",
            cell: (r) => (
              <div className="grid justify-items-end gap-1">
                {r.depositTx ? <TxLink sig={r.depositTx} label="입금" /> : r.status !== "open" ? <MissingTx label="입금" quiet /> : <span className="text-muted-foreground">—</span>}
                {r.claimTx ? <TxLink sig={r.claimTx} label="받기" /> : r.claimed && r.myPayout > 0n ? <MissingTx label="받기" quiet /> : null}
              </div>
            ),
          },
        ]}
        footer={
          <>
            {loadError && rounds.length ? <p className="text-destructive">읽지 못했어요: {loadError}</p> : null}
            <TxHistoryNote />
            <p>배당과 보관 비율은 솔라나 프로그램이 입금 기록대로 정해요. 운영사도 임의로 바꿀 수 없어요.</p>
          </>
        }
      />
    </>
  );
}
