"use client";

// Reserve 화면(와이어프레임 D, 입금 지연 기준). 보관 중인 내 몫, 해제 조건(연속 정상 입금), 회차별 기록.
// release_reserve는 조건이 맞으면 누구나 부르는 크랭크라 이 화면에 해제 단추를 둔다. 풀린 몫은 배당과 같이 claim으로 받는다.
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { DEMO_ASSET } from "@/lib/lease/catalog";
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
      <div>
        <h1 className="ttl">Reserve · 보관 중인 내 몫</h1>
        <p className="lead">리스료가 늦게 들어온 회차의 배당 일부를 따로 보관했다가, 입금이 정상으로 돌아오면 돌려줘요.</p>
      </div>
      {!connected ? (
        <div className="pn box sky">
          <p>지갑을 연결하면 보관 중인 내 몫이 보여요.</p>
        </div>
      ) : null}

      <div className="cols">
        <section className="wide pn stack" aria-labelledby="held-h">
          <h2 id="held-h" style={{ fontSize: 18 }} className="mute">
            보관 중인 내 몫
          </h2>
          <span className="big" data-testid="reserve-held" style={{ fontSize: 40 }}>
            {usd(held, dec)}
          </span>
          <p style={{ margin: 0 }}>
            선사가 마감 뒤 {asset.lateAfterDays}일을 넘겨 리스료를 낸 회차는 그 회차 배당의 {keep}%를 이 금고에 보관해요. 사라지는 돈이 아니라, 입금이
            정상으로 돌아오면 돌려받아요.
          </p>
          {res && res.myReleasedTotal > 0n ? (
            <div className="box green">
              <p>
                지금까지 풀린 내 몫 <b>{usd(res.myReleasedTotal, dec)}</b> · 풀린 몫은 배당과 같은 「받기」로 지갑에 들어와요.
              </p>
            </div>
          ) : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            {claimable > 0n ? (
              <button
                type="button"
                className="btn pri"
                disabled={pending !== null}
                onClick={() => act("claim", (src, signer) => src.claim(signer))}
                data-testid="reserve-claim"
              >
                {pending === "claim" ? pendingLabel(phase) : `${usd(claimable, dec)} 받기`}
              </button>
            ) : null}
            <Link className="small" href="/dividends">
              배당 내역 보기 →
            </Link>
          </div>
          <ActionResult k="claim" okText="받았어요" />
        </section>

        <section className="narrow pn stack box green" style={{ color: "var(--ink)" }} aria-labelledby="when-h">
          <h2 id="when-h" style={{ fontSize: 20, color: "var(--green)" }}>
            언제 돌려받나요?
          </h2>
          <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
            <li>지연 뒤 리스료가 마감 안에 들어오는 정상 입금이 {need}번 이어지면,</li>
            <li>누구나 해제를 부를 수 있어요. 운영사 허락이 필요 없어요.</li>
            <li>풀린 몫은 지분대로 나뉘어 배당과 함께 「받기」로 받아요.</li>
          </ol>
          <div className="steps" aria-label={`연속 정상 입금 ${streak}/${need}번`}>
            {Array.from({ length: need }, (_, i) => (
              <i key={i} className={i < streak ? "on" : ""}>
                {i + 1}
              </i>
            ))}
            <span className="small">
              연속 정상 입금 {streak}/{need}
            </span>
          </div>
          {state ? (
            <span className={`pill ${state.tone === "green" ? "normal" : "late"}`} style={{ whiteSpace: "normal" }} role="status">
              {state.text}
            </span>
          ) : null}
          {res?.releasable ? (
            <button
              type="button"
              className="btn pri"
              disabled={pending !== null}
              onClick={() => act("release", (src, signer) => src.releaseReserve(signer))}
              data-testid="release"
            >
              {pending === "release" ? pendingLabel(phase) : "보관분 해제하기"}
            </button>
          ) : null}
          <ActionResult k="release" okText="보관분이 풀렸어요" />
          <TxLink sig={res?.releaseTx} label="마지막 해제 기록" />
        </section>
      </div>

      <section className="pn stack" aria-labelledby="rec-h">
        <h2 id="rec-h" style={{ fontSize: 20 }}>
          배당 회차별 기록
        </h2>
        {loading ? <p className="mute">체인에서 읽는 중…</p> : null}
        {loadError ? <p className="err">읽지 못했어요: {loadError}</p> : null}
        {!loading && rounds.length === 0 ? <p className="mute">아직 기록된 회차가 없어요.</p> : null}
        {rounds.length ? (
          <div className="tbl">
            <table>
              <thead>
                <tr>
                  <th scope="col">회차</th>
                  <th scope="col">리스료 입금</th>
                  <th scope="col">지급</th>
                  <th scope="col">보관</th>
                  <th scope="col">온체인 기록</th>
                </tr>
              </thead>
              <tbody>
                {[...rounds].reverse().map((r) => {
                  const paidPct = r.status === "normal" ? 100 : r.status === "late" ? 100 - keep : 0;
                  const keptPct = r.status === "late" ? keep : 0;
                  return (
                    <tr key={r.index} data-testid={`reserve-round-${r.index}`}>
                      <td>{r.index}회차</td>
                      <td>
                        <StatusPill status={r.status} />
                      </td>
                      <td>
                        {paidPct}%{connected && r.myPayout > 0n ? <span className="small mute"> · {usd(r.myPayout, dec)}</span> : null}
                      </td>
                      <td>
                        {keptPct}%{connected && r.myReserved > 0n ? <span className="small mute"> · {usd(r.myReserved, dec)}</span> : null}
                      </td>
                      <td>{r.depositTx ? <TxLink sig={r.depositTx} label="입금" /> : <MissingTx />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        <TxHistoryNote />
        {!anyLate && rounds.length ? <p className="note">아직 늦은 회차가 없어 보관된 몫이 없어요.</p> : null}
        <p className="note">보관 비율은 솔라나 프로그램이 입금 기록에 따라 자동으로 정해요. 운영사도 임의로 바꿀 수 없어요.</p>
      </section>
    </>
  );
}
