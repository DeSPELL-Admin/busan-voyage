"use client";

// 배당 타임라인: 회차마다 입금 판정·내 배당·받기 단추.
// 프로그램의 claim은 받지 않은 회차(와 풀린 Reserve 몫)를 모아 한 번에 준다. 그래서 받기 단추는
// 받지 않은 회차 중 가장 최근 회차와 맨 위 요약에만 두고, 몇 회차를 한꺼번에 받는지 적는다.
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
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
  const claimBtn = (label: string, testid: string) => (
    <button type="button" className="btn pri" disabled={pending !== null || waiting <= 0n} onClick={claim} data-testid={testid}>
      {busy ? pendingLabel(phase) : label}
    </button>
  );
  const holder = (snap?.investor?.sblBalance ?? 0n) > 0n || rounds.some((r) => r.myPayout > 0n || r.myReserved > 0n);

  return (
    <>
      <div>
        <h1 className="ttl">배당 내역</h1>
        <p className="lead">리스료가 들어온 회차마다 내 배당이 생겨요. 「배당 받기」를 누르면 지갑으로 USDC가 들어와요.</p>
      </div>

      {!connected ? (
        <div className="pn box sky">
          <p>지갑을 연결하면 내 배당이 보여요. 아래는 회차별 입금 기록이에요.</p>
        </div>
      ) : !holder && snap ? (
        <div className="pn box sky">
          <p>
            아직 이 상품의 SBL이 없어요. <Link href="/subscribe">청약</Link>하면 다음 회차부터 배당이 생겨요.
          </p>
        </div>
      ) : null}

      <div className="sum">
        <div className="pn">
          <span className="small mute">받은 배당</span>
          <span className="big" data-testid="claimed-total">
            {usd(got, dec)}
          </span>
        </div>
        <div className="pn">
          <span className="small mute">지금 받을 수 있어요</span>
          <span className="big">{usd(waiting, dec)}</span>
          {waiting > 0n ? claimBtn("모두 받기", "claim-all") : null}
          <ActionResult k="claim" okText="배당을 받았어요" />
        </div>
        <div className="pn">
          <span className="small mute">Reserve에 보관 중</span>
          <span className="big">{usd(held, dec)}</span>
          <Link className="small" href="/reserve">
            언제 돌려받나요? →
          </Link>
        </div>
      </div>

      <section className="pn stack" aria-labelledby="tl-h">
        <h2 id="tl-h" style={{ fontSize: 20 }}>
          회차별 배당
        </h2>
        {loading ? <p className="mute">체인에서 읽는 중…</p> : null}
        {loadError ? <p className="err">읽지 못했어요: {loadError}</p> : null}
        <ol className="tl">
          {[...rounds].reverse().map((r) => {
            const daysLate = r.dueAt && r.paidAt ? Math.floor((r.paidAt.getTime() - r.dueAt.getTime()) / DAY) : null;
            return (
              <li key={r.index} className={r.status} data-testid={`round-${r.index}`}>
                <div className="pn rd" style={{ boxShadow: "0 3px 0 var(--ink)" }}>
                  <div className="top">
                    <h3>{r.index}회차</h3>
                    <StatusPill status={r.status} />
                    <span className="small mute">
                      마감 {fmtDate(r.dueAt)}
                      {r.paidAt ? ` · 입금 ${fmtDate(r.paidAt)}${daysLate !== null && daysLate > 0 ? ` (${daysLate}일 늦음)` : ""}` : ""}
                    </span>
                  </div>
                  {r.status === "open" ? (
                    <p className="mute small" style={{ margin: 0 }}>
                      아직 리스료가 들어오기 전이에요.
                    </p>
                  ) : r.status === "missed" ? (
                    <p className="small" style={{ margin: 0 }}>
                      리스료가 들어오지 않아 이번 회차 배당은 없어요.
                    </p>
                  ) : (
                    <div className="amts">
                      <span>
                        <span className="small mute">내 배당 </span>
                        <span className="big">{usd(r.myPayout, dec)}</span>
                      </span>
                      {r.myReserved > 0n ? (
                        <span className="small">
                          보관 {usd(r.myReserved, dec)} ({asset.reserveBps / 100}%){" "}
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() =>
                              show({
                                kind: "late",
                                key: `late:${asset.address}:${r.index}`,
                                round: r.index,
                                daysLate,
                                myPayout: r.myPayout,
                                myReserved: r.myReserved,
                              })
                            }
                          >
                            왜 보관됐나요?
                          </button>
                        </span>
                      ) : null}
                    </div>
                  )}
                  <div className="act">
                    {r.index === newestOpen ? (
                      claimBtn(open.length > 1 ? `${range} 한 번에 받기` : "배당 받기", `claim-${r.index}`)
                    ) : unclaimed(r) ? (
                      <span className="pill open">받을 수 있어요 · {newestOpen}회차 단추로 같이 받아요</span>
                    ) : r.claimed && r.myPayout > 0n ? (
                      <span className="pill normal">받았어요 ✓</span>
                    ) : null}
                    {r.depositTx ? (
                      <TxLink sig={r.depositTx} label="입금 기록" />
                    ) : r.status !== "open" ? (
                      <MissingTx label="입금 기록" quiet />
                    ) : null}
                    {r.claimTx ? (
                      <TxLink sig={r.claimTx} label="받기 기록" />
                    ) : r.claimed && r.myPayout > 0n ? (
                      <MissingTx label="받기 기록" quiet />
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <TxHistoryNote />
        <p className="note">배당과 보관 비율은 솔라나 프로그램이 입금 기록대로 정해요. 운영사도 임의로 바꿀 수 없어요.</p>
      </section>
    </>
  );
}
