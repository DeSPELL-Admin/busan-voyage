"use client";

// 청약 화면(와이어프레임 B). 원화로 금액을 받아 데모 환율로 시험 USDC(devnet·로컬)로 바꿔 subscribe를 보낸다.
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useId, useState } from "react";
import { DEMO_ASSET, shipLabel } from "@/lib/lease/catalog";
import { ANNUAL_LIMIT_KRW, DEMO_KRW_PER_USDC, formatAmount, krwToUsdcUnits, parseAmount, usdcUnitsToKrw } from "@/lib/money";
import { useAlerts, type ShipStatus } from "./AlertCenter";
import { useLease } from "./LeaseProvider";
import { clusterLabel, solanaConfig } from "@/lib/solana/config";
import { ActionResult, fmtDate, pendingLabel } from "./ui";

/** 결제에 쓰는 시험 USDC가 있는 망(devnet·로컬) */
const NET_USDC = `${clusterLabel(solanaConfig.cluster)} USDC`;

const won = new Intl.NumberFormat("ko-KR");
const QUICK = [100_000, 500_000, 1_000_000];
const RISKS = [
  "선사의 리스료 입금이 늦어지면, 그 기간 배당 일부가 적립금(Reserve)으로 보관될 수 있어요. 입금이 정상화되면 함께 지급돼요.",
  "선사가 리스료를 끝내 내지 못하면 원금 손실이 생길 수 있어요.",
  "중도에 팔고 싶을 때 바로 거래되지 않을 수 있어요.",
];
/** 한 번에 받는 최대 금액(원). 연 한도보다 크게 넣으면 한도 막대가 막는다 */
const MAX_INPUT_KRW = 1_000_000_000n;

export function SubscribeView() {
  const { snap, loadError, pending, phase, act } = useLease();
  const { connected, publicKey } = useWallet();
  const owner = publicKey?.toBase58() ?? null;
  const asset = snap?.asset ?? DEMO_ASSET;
  const ship = shipLabel(asset.shipCode);
  const keep = asset.reserveBps / 100;
  const nextRound = snap?.rounds.find((r) => r.status === "open");

  const [input, setInput] = useState("");
  const [checks, setChecks] = useState<boolean[]>(() => RISKS.map(() => false));
  // 지갑을 바꾸면 옛 지갑의 「청약했어요」를 보이지 않게 주소를 같이 둔다
  const [done, setDone] = useState<{ owner: string; sbl: bigint } | null>(null);
  const received = done && done.owner === owner ? done.sbl : null;
  const amountId = useId();
  const limitId = useId();
  const reasonId = useId();

  // 원화 → 데모 환율로 USDC → SBL 개수(소수 0이라 내림). 실제로 내는 USDC = 개수 × 1개 가격
  const parsed = parseAmount(input, 0);
  const krw = parsed !== null && parsed > 0n && parsed <= MAX_INPUT_KRW ? Number(parsed) : null;
  const tokens = krw !== null && asset.pricePerToken > 0n ? krwToUsdcUnits(krw) / asset.pricePerToken : null;
  const units = tokens !== null ? tokens * asset.pricePerToken : null;
  const inv = snap?.investor ?? null;
  const usedKrw = inv ? usdcUnitsToKrw(inv.subscribedTotal) : 0;
  const orderKrw = units !== null ? usdcUnitsToKrw(units) : 0;
  const minKrw = usdcUnitsToKrw(asset.pricePerToken);
  const soldOut = asset.tokensSold + (tokens ?? 0n) > asset.maxSupply;
  const over = usedKrw + orderKrw > ANNUAL_LIMIT_KRW;
  const short = units !== null && inv !== null && units > inv.usdcBalance;
  const allChecked = checks.every(Boolean);
  const busy = pending === "subscribe";

  const reason = !allChecked
    ? "위 세 가지를 모두 확인하면 결제할 수 있어요."
    : !connected
      ? "오른쪽 위 「지갑 연결」로 지갑을 먼저 연결해 주세요."
      : !snap
        ? "상품 정보를 읽는 중이에요."
        : !asset.subscriptionOpen
          ? "청약이 마감됐어요. 첫 리스료 회차가 기록된 뒤에는 살 수 없어요."
          : inv && !inv.registered
            ? "이 지갑은 아직 투자자 등록(화이트리스트) 전이에요."
            : input.trim() === ""
              ? "투자할 금액을 넣어 주세요."
              : krw === null
                ? parsed === null
                  ? parseAmount(input) !== null
                    ? "원 단위 정수로 넣어 주세요(소수는 안 돼요)."
                    : "금액은 숫자로 넣어 주세요."
                  : parsed === 0n
                    ? "0원보다 큰 금액을 넣어 주세요."
                    : `한 번에 ${won.format(Number(MAX_INPUT_KRW))}원까지 넣을 수 있어요.`
                : tokens === null || tokens <= 0n
                  ? `최소 금액은 SBL 1개 값인 ${won.format(minKrw)}원이에요.`
                  : over
                    ? "연간 투자 한도(1억 원)를 넘어요."
                    : soldOut
                      ? "남은 모집 수량보다 많아요."
                      : short
                        ? `${NET_USDC} 잔액이 모자라요.`
                        : null;

  async function pay() {
    if (reason || tokens === null) return;
    const res = await act("subscribe", (src, signer) => src.subscribe(signer, tokens));
    if (res && owner) {
      setDone({ owner, sbl: tokens });
      setInput("");
      setChecks(RISKS.map(() => false));
    }
  }

  const usedPct = Math.min(100, (usedKrw / ANNUAL_LIMIT_KRW) * 100);
  const orderPct = Math.min(100 - usedPct, (orderKrw / ANNUAL_LIMIT_KRW) * 100);

  return (
    <>
      <div>
        <h1 className="ttl">청약하기</h1>
        <p className="lead">{ship.name}에 단 스크러버의 리스료를 나눠 받는 토큰(SBL)을 사요.</p>
      </div>
      <div className="cols">
        <div className="wide stack">
          <section className="pn stack" aria-labelledby="prod-h">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <h2 id="prod-h" style={{ fontSize: 24 }}>
                {ship.name} 스크러버 리스
              </h2>
              <span className="pill open">SBL 데모 상품</span>
            </div>
            <dl className="kv">
              <div>
                <dt>선박</dt>
                <dd>
                  {ship.kind} · {ship.imo}
                </dd>
              </div>
              <div>
                <dt>항로</dt>
                <dd>{ship.route}</dd>
              </div>
              <div>
                <dt>배당 주기</dt>
                <dd>리스료가 들어올 때마다(월 1회)</dd>
              </div>
              <div>
                <dt>다음 배당일</dt>
                <dd>{nextRound ? fmtDate(nextRound.dueAt) : "정해지면 알려 드려요"}</dd>
              </div>
              <div>
                <dt>토큰 가격</dt>
                <dd>1 SBL = {formatAmount(asset.pricePerToken, asset.usdcDecimals)} USDC</dd>
              </div>
              <div>
                <dt>입금 보호 규칙</dt>
                <dd>
                  {asset.lateAfterDays}일 넘게 늦으면 {keep}% 보관
                </dd>
              </div>
            </dl>
            <ShipNow mapId={ship.mapId} />
          </section>

          <section className="pn stack" aria-labelledby="src-h">
            <h2 id="src-h" style={{ fontSize: 20 }}>
              수익은 어디서 나오나요?
            </h2>
            <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 6 }}>
              <li>선사가 스크러버를 쓰는 대가로 리스료를 DB증권 쪽 계좌에 내요.</li>
              <li>DB증권이 받은 리스료를 솔라나 금고(Vault)에 넣어요. 넣은 기록은 누구나 볼 수 있어요.</li>
              <li>SBL을 가진 만큼 배당이 생기고, 배당 화면에서 지갑으로 받아요.</li>
            </ol>
            <p className="note">경제성 게이지는 미리 알려 주는 경보예요. 배당은 실제로 들어온 리스료로만 정해져요.</p>
          </section>
        </div>

        <section className="narrow pn stack" aria-labelledby="order-h">
          <h2 id="order-h" style={{ fontSize: 22 }}>
            얼마나 투자할까요?
          </h2>
          <label className="fld" htmlFor={amountId}>
            투자 금액
            <span className="amt">
              <input
                id={amountId}
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                aria-describedby={limitId}
                data-testid="amount"
              />
              <span>원</span>
            </span>
          </label>
          <div className="chips" role="group" aria-label="빠른 금액">
            {QUICK.map((q) => (
              <button key={q} type="button" aria-pressed={krw === q} onClick={() => setInput(won.format(q))} data-testid={`quick-${q}`}>
                {q / 10_000}만 원
              </button>
            ))}
          </div>
          <p className="small mute" style={{ margin: 0 }}>
            {tokens !== null && units !== null && tokens > 0n ? (
              <>
                SBL {formatAmount(tokens, 0)}개 = {formatAmount(units, asset.usdcDecimals)} USDC (≈ {won.format(orderKrw)}원)
              </>
            ) : (
              <>
                SBL 1개 = {formatAmount(asset.pricePerToken, asset.usdcDecimals)} USDC. 데모는 1 USDC = {won.format(DEMO_KRW_PER_USDC)}원으로 바꿔 {NET_USDC}로
                결제해요.
              </>
            )}
          </p>

          <div id={limitId} className="stack" style={{ gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14 }}>
              <span>연간 투자 한도</span>
              <span className="num">
                {won.format(usedKrw + orderKrw)} / {won.format(ANNUAL_LIMIT_KRW)}원
              </span>
            </div>
            <div
              className={`bar${over ? " over" : ""}`}
              role="meter"
              aria-label="연간 투자 한도 사용"
              aria-valuemin={0}
              aria-valuemax={ANNUAL_LIMIT_KRW}
              aria-valuenow={Math.min(ANNUAL_LIMIT_KRW, usedKrw + orderKrw)}
            >
              <i style={{ width: `${usedPct}%` }} />
              {orderPct > 0 ? <i style={{ width: `${orderPct}%` }} /> : null}
            </div>
            <span className="small mute">
              {/* 체인에는 이 상품의 누적 청약액만 있다. 여러 상품·해를 묶은 실제 한도는 증권사가 계좌 기준으로 본다 */}
              이 상품에 낸 {won.format(usedKrw)}원{orderKrw ? ` + 이번 ${won.format(orderKrw)}원` : ""}
              {inv ? ` · 내 USDC ${formatAmount(inv.usdcBalance, asset.usdcDecimals)}` : ""}
            </span>
          </div>

          <fieldset className="risk">
            <legend>투자 전 꼭 확인해 주세요</legend>
            {RISKS.map((r, i) => (
              <label key={i}>
                <input
                  type="checkbox"
                  checked={checks[i]}
                  onChange={(e) => setChecks((c) => c.map((v, j) => (j === i ? e.target.checked : v)))}
                  data-testid={`risk-${i + 1}`}
                />
                <span>{r}</span>
              </label>
            ))}
          </fieldset>

          <button
            type="button"
            className="btn pri pay"
            disabled={reason !== null || busy}
            aria-describedby={reason ? reasonId : undefined}
            onClick={pay}
            data-testid="pay"
          >
            {busy ? pendingLabel(phase) : "DB증권 계좌에서 결제"}
          </button>
          {reason ? (
            <p id={reasonId} className="why-off">
              {reason}
            </p>
          ) : null}
          <p className="note" style={{ textAlign: "center" }}>
            DB증권 계좌에서 결제돼요. 데모에서는 {NET_USDC}가 지갑에서 빠져나가요.
          </p>
          {received !== null ? (
            <div className="box green" role="status">
              <p>
                <b>청약했어요!</b> SBL {formatAmount(received, 0)}개를 받았어요.
                {inv ? ` 지금 가진 SBL은 ${formatAmount(inv.sblBalance, 0)}개예요.` : ""}
              </p>
            </div>
          ) : null}
          <ActionResult k="subscribe" okText="체인에 기록됐어요" />
          {loadError ? <p className="err">상품 정보를 읽지 못했어요: {loadError}</p> : null}
          <p className="note">
            청약 뒤 배당은 <Link href="/dividends">배당 화면</Link>에서, 보관된 몫은 <Link href="/reserve">Reserve 화면</Link>에서 봐요.
          </p>
        </section>
      </div>
    </>
  );
}

function ShipNow({ mapId }: { mapId: string }) {
  const { ships, shipsDown } = useAlerts();
  const s: ShipStatus | undefined = ships?.find((x) => x.id === mapId);
  if (!s) {
    return (
      <div className="box sky" role="status">
        <p>
          <b>지금 선박 상태</b> ·{" "}
          {shipsDown ? "선박 서버에 연결하지 못했어요. 지도에서 데모 항해를 볼 수 있어요." : ships ? "이 배의 항해 정보가 아직 없어요." : "읽는 중…"}
        </p>
      </div>
    );
  }
  const tone = s.inEca || s.band === "caution" ? "amber" : s.band === "danger" ? "red" : "green";
  const where = s.arrived ? "도착했어요" : s.inEca ? `배출규제해역(${s.zoneName ?? "ECA"})을 지나는 중` : "정상 항해 중";
  return (
    <div className={`box ${tone}`} role="status" data-testid="ship-now">
      <p>
        <b>지금 선박 상태</b> · {where}
        {s.sogKn !== null && !s.arrived ? ` · ${s.sogKn.toFixed(1)}노트` : ""}
      </p>
      <p style={{ color: "var(--ink)", fontSize: 15 }}>
        경제성 게이지 {s.coverage.toFixed(1)}× {s.inEca ? "— 해역 안에서는 스크러버를 못 켜요. 배당은 입금 기준이라 그대로예요." : "— 알림용이라 배당과는 따로예요."}
      </p>
    </div>
  );
}
