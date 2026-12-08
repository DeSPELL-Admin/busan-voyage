"use client";

// 청약 화면(와이어프레임 B). 원화로 금액을 받아 데모 환율로 시험 USDC(devnet·로컬)로 바꿔 subscribe를 보낸다.
// 배치는 Centrifuge 상품 화면(제목 아래 숫자 한 줄 · 왼쪽 조건과 설명 · 오른쪽 붙어 있는 투자 칸)을 따른다.
import { useWallet } from "@solana/wallet-adapter-react";
import { CircleCheck, Coins, Ship, ShieldCheck } from "lucide-react";
import { useId, useState } from "react";
import { ActionPanel, ActionPreview } from "@/components/bv/ActionPanel";
import { AmountInput } from "@/components/bv/AmountInput";
import { InfoTip } from "@/components/bv/InfoTip";
import { KeyValueList } from "@/components/bv/KeyValueList";
import { LearnCards } from "@/components/bv/LearnCards";
import { PageTitle } from "@/components/bv/PageTitle";
import { StatCard, StatGrid } from "@/components/bv/StatGrid";
import { Pill, StatusMark } from "@/components/bv/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { covBadge } from "@/components/voyage/data";
import { cn } from "@/lib/utils";
import { DEMO_ASSET, imoText, shipLabel } from "@/lib/lease/catalog";
import { ANNUAL_LIMIT_KRW, DEMO_KRW_PER_USDC, formatAmount, krwToUsdcUnits, parseAmount, usdcUnitsToKrw } from "@/lib/money";
import { useAlerts, type ShipStatus } from "./AlertCenter";
import { useLease } from "./LeaseProvider";
import { clusterLabel, solanaConfig } from "@/lib/solana/config";
import { TrialWalletButton, useTrialWallet } from "./TrialWallet";
import { openTutorial } from "./Tutorial";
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
  const { source, snap, loadError, pending, phase, act } = useLease();
  const { connected, publicKey } = useWallet();
  const trial = useTrialWallet();
  const owner = publicKey?.toBase58() ?? null;
  const asset = snap?.asset ?? DEMO_ASSET;
  // 체인 모드에서 리스를 읽기 전(또는 못 읽었을 때)에는 데모 자산의 배를 보이지 않는다. 다른 배로 보일 수 있다(DES-935)
  const shipKnown = source.kind === "demo" || !!snap;
  // 지도 목록의 배. null이면 지도에 없는 선박(또는 아직 모름)이라 항로·지금 선박 상태를 잇지 않는다
  const ship = shipKnown ? shipLabel(asset.shipCode) : null;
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
      ? trial.available
        ? "오른쪽 위 「지갑 연결」로 지갑을 연결하거나, 「지갑 없이 체험하기」를 눌러 주세요."
        : "오른쪽 위 「지갑 연결」로 지갑을 먼저 연결해 주세요."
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

  const soldPct = asset.maxSupply > 0n ? Number((asset.tokensSold * 1000n) / asset.maxSupply) / 10 : 0;

  return (
    <>
      <div className="grid gap-6">
        <PageTitle
          title={shipKnown ? <>{asset.shipName} 스크러버 리스</> : "스크러버 리스"}
          badge={
            <>
              <Pill tone={asset.subscriptionOpen ? "success" : "muted"}>{asset.subscriptionOpen ? "모집 중" : "모집 마감"}</Pill>
              {shipKnown && !ship ? <Pill tone="muted">지도에 없는 선박</Pill> : null}
            </>
          }
          lead={<>{shipKnown ? asset.shipName : "배"}에 단 스크러버의 리스료를 나눠 받는 토큰(SBL)을 사요.</>}
        />
        <StatGrid variant="inline">
          <StatCard label="토큰 가격" value={<>{formatAmount(asset.pricePerToken, asset.usdcDecimals)} USDC</>} tip="SBL 1개 값이에요." />
          <StatCard label="다음 배당일" value={nextRound ? fmtDate(nextRound.dueAt) : "—"} tip="리스료가 들어올 때마다(월 1회) 배당이 생겨요." />
          <StatCard label="모집" value={<>{soldPct.toLocaleString("ko-KR")}%</>} tip={`${formatAmount(asset.tokensSold, 0)} / ${formatAmount(asset.maxSupply, 0)} SBL`} />
          <StatCard label="지연 때 보관" value={<>{keep}%</>} tip={`리스료가 마감 뒤 ${asset.lateAfterDays}일을 넘겨 들어오면 그 회차 배당의 ${keep}%를 Reserve에 보관해요.`} />
        </StatGrid>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid gap-6">
          <Card role="region" className="gap-2 py-5" aria-labelledby="prod-h">
            <CardHeader className="px-5">
              <CardTitle id="prod-h" className="font-heading text-xl font-normal">
                상품 조건
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <KeyValueList
                items={[
                  ship
                    ? { label: "선박", value: <>{ship.kind} · {ship.imo}</> }
                    : !shipKnown
                      ? { label: "선박", value: loadError ? "읽지 못했어요" : "읽는 중…" }
                      : {
                          label: "선박",
                          value: <>{imoText(asset.shipImo)} · 지도에 없는 선박</>,
                          tip: "체인에 적힌 IMO가 지도의 배 목록에 없어서, 지도의 배·항로와 잇지 않았어요.",
                        },
                  ship ? { label: "항로", value: ship.route } : null,
                  { label: "배당 주기", value: "리스료가 들어올 때마다(월 1회)" },
                  {
                    label: "입금 보호 규칙",
                    value: <>{asset.lateAfterDays}일 넘게 늦으면 {keep}% 보관</>,
                    tip: `정상 입금이 ${asset.releaseAfterNormal}번 이어지면 보관분이 풀려요. 규칙은 솔라나 프로그램에 있어요.`,
                  },
                ]}
              />
            </CardContent>
          </Card>

          {ship ? <ShipNow mapId={ship.mapId} /> : shipKnown ? <NotOnMap /> : null}

          <section className="grid gap-3" aria-labelledby="src-h">
            <h2 id="src-h" className="font-heading text-xl">
              수익은 어디서 나오나요?
            </h2>
            <ol className="grid gap-px overflow-hidden rounded-xl border bg-border">
              {[
                "선사가 스크러버를 쓰는 대가로 리스료를 발행 측 계좌에 내요.",
                "운영자가 받은 리스료를 솔라나 금고(Vault)에 넣어요. 넣은 기록은 누구나 볼 수 있어요.",
                "SBL을 가진 만큼 배당이 생기고, 배당 화면에서 지갑으로 받아요.",
              ].map((t, i) => (
                <li key={i} className="flex items-start gap-3 bg-card px-4 py-3 text-sm">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">{i + 1}</span>
                  <span className="pt-0.5">{t}</span>
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted-foreground">경제성 게이지는 미리 알려 주는 경보예요. 배당은 실제로 들어온 리스료로만 정해져요.</p>
          </section>

          <LearnCards
            title="처음이세요?"
            cards={[
              { icon: Ship, title: "스크러버가 뭐예요?", onOpen: () => openTutorial(0) },
              { icon: Coins, title: "배당은 어떻게 받나요?", onOpen: () => openTutorial(1) },
              { icon: ShieldCheck, title: "늦게 들어오면요?", onOpen: () => openTutorial(2) },
            ]}
          />
        </div>

        <ActionPanel title="얼마나 투자할까요?">
          <div className="grid gap-2">
            <label htmlFor={amountId} className="text-sm text-muted-foreground">
              투자 금액
            </label>
            <AmountInput
              id={amountId}
              unit="원"
              inputMode="numeric"
              placeholder="0"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-describedby={limitId}
              data-testid="amount"
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label="빠른 금액">
              {QUICK.map((q) => (
                <Button
                  key={q}
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-pressed={krw === q}
                  onClick={() => setInput(won.format(q))}
                  data-testid={`quick-${q}`}
                  className="h-8 rounded-full px-3 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  {q / 10_000}만 원
                </Button>
              ))}
            </div>
          </div>

          {tokens !== null && units !== null && tokens > 0n ? (
            <ActionPreview
              rows={[
                { label: "받는 SBL", value: <>{formatAmount(tokens, 0)}개</> },
                { label: "내는 금액", value: <>{formatAmount(units, asset.usdcDecimals)} USDC</> },
                { label: "원화로", value: <>≈ {won.format(orderKrw)}원</>, tone: "muted" },
              ]}
            />
          ) : null}

          <div id={limitId} className="grid gap-1.5">
            <div className="flex justify-between gap-2 text-sm">
              <span className="text-muted-foreground">연간 투자 한도</span>
              <span className="tabular">
                {won.format(usedKrw + orderKrw)} / {won.format(ANNUAL_LIMIT_KRW)}원
              </span>
            </div>
            <div
              className="flex h-2 overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label="연간 투자 한도 사용"
              aria-valuemin={0}
              aria-valuemax={ANNUAL_LIMIT_KRW}
              aria-valuenow={Math.min(ANNUAL_LIMIT_KRW, usedKrw + orderKrw)}
            >
              <i className="block h-full bg-teal" style={{ width: `${usedPct}%` }} />
              {orderPct > 0 ? <i className={cn("block h-full", over ? "bg-destructive" : "bg-gold")} style={{ width: `${orderPct}%` }} /> : null}
            </div>
            <span className="text-xs text-muted-foreground">
              {/* 체인에는 이 상품의 누적 청약액만 있다. 여러 상품·해를 묶은 실제 한도는 증권사가 계좌 기준으로 본다 */}
              이 상품에 낸 {won.format(usedKrw)}원{orderKrw ? ` + 이번 ${won.format(orderKrw)}원` : ""}
              {inv ? ` · 내 USDC ${formatAmount(inv.usdcBalance, asset.usdcDecimals)}` : ""}
            </span>
          </div>

          <fieldset className="grid gap-3 rounded-xl border p-4">
            <legend className="px-1 text-sm font-medium">투자 전 꼭 확인해 주세요</legend>
            {RISKS.map((r, i) => (
              <label key={i} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
                <Checkbox
                  checked={checks[i]}
                  onCheckedChange={(v) => setChecks((c) => c.map((x, j) => (j === i ? v === true : x)))}
                  data-testid={`risk-${i + 1}`}
                  className="mt-0.5 size-5"
                />
                <span>{r}</span>
              </label>
            ))}
          </fieldset>

          <div className="grid gap-2">
            <Button
              type="button"
              className="h-12 w-full rounded-xl text-base font-semibold"
              disabled={reason !== null || busy}
              aria-describedby={reason ? reasonId : undefined}
              onClick={pay}
              data-testid="pay"
            >
              {busy ? pendingLabel(phase) : "증권 계좌에서 결제"}
            </Button>
            {reason ? (
              <p id={reasonId} className="text-center text-sm text-muted-foreground">
                {reason}
              </p>
            ) : null}
            {/* 데모 모드에서 지갑이 없으면 바로 체험 지갑으로(DES-975). 체인 모드는 그리지 않는다 */}
            {!connected ? <TrialWalletButton /> : null}
            <p className="text-center text-xs text-balance text-muted-foreground">
              데모: 1 USDC = {won.format(DEMO_KRW_PER_USDC)}원으로 바꿔 지갑의 {NET_USDC}로 결제해요.
            </p>
          </div>
          {received !== null ? (
            <div className="flex items-start gap-2 rounded-xl bg-success-soft p-3 text-sm" role="status">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <p>
                <b className="font-semibold text-success">청약했어요!</b> SBL {formatAmount(received, 0)}개를 받았어요.
                {inv ? ` 지금 가진 SBL은 ${formatAmount(inv.sblBalance, 0)}개예요.` : ""}
              </p>
            </div>
          ) : null}
          <ActionResult k="subscribe" okText="체인에 기록됐어요" />
          {loadError ? <p className="text-sm text-destructive">상품 정보를 읽지 못했어요: {loadError}</p> : null}
        </ActionPanel>
      </div>
    </>
  );
}

/** 지도에 없는 선박: 항해 정보를 잇지 않는다는 한 줄 */
function NotOnMap() {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm" data-testid="ship-not-on-map">
      <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-muted-foreground/40" />
      <p>
        <b className="font-semibold">지금 선박 상태</b> · 지도에 없는 선박이라 항해 정보를 보여 줄 수 없어요.
      </p>
    </div>
  );
}

function ShipNow({ mapId }: { mapId: string }) {
  const { ships, shipsDown } = useAlerts();
  const s: ShipStatus | undefined = ships?.find((x) => x.id === mapId);
  if (!s) {
    return (
      <div className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm" role="status">
        <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-muted-foreground/40" />
        <p>
          <b className="font-semibold">지금 선박 상태</b> ·{" "}
          {shipsDown ? "선박 서버에 연결하지 못했어요." : ships ? "이 배의 항해 정보가 아직 없어요." : "읽는 중…"}
        </p>
      </div>
    );
  }
  // ECA 안은 설계대로 스크러버를 쉬는 때라 경보 표시 대신 ○ 회색 「ECA 안 · 쉬는 중」(지도 배지와 같은 말·같은 표시, DES-920·922·957)
  const mark = s.inEca ? "off" : s.band === "caution" ? "mid" : s.band === "danger" ? "missed" : "ok";
  const where = s.arrived ? "도착했어요" : s.inEca ? `배출규제해역(${s.zoneName ?? "ECA"})을 지나는 중` : "정상 항해 중";
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm" data-testid="ship-now">
      <StatusMark kind={mark} className="mt-[7px]" />
      {/* 바뀌는 글만 알린다(ⓘ 단추는 알림 영역 밖) */}
      <div className="grid gap-0.5">
        <p role="status">
          <b className="font-semibold">지금 선박 상태</b> · {where}
          {s.sogKn !== null && !s.arrived ? ` · ${s.sogKn.toFixed(1)}노트` : ""}
        </p>
        <p className="flex flex-wrap items-center gap-x-1 text-muted-foreground">
          <span role="status">
            경제성 게이지{" "}
            <span className={cn("tabular font-medium", s.inEca ? "text-muted-foreground" : "text-foreground")} data-testid="ship-now-gauge">
              {covBadge(s).label}
            </span>
          </span>
          <InfoTip label="경제성 게이지 설명">
            스크러버로 아낀 연료비가 그날 리스료의 몇 배인지 보여 주는 경보예요. 배출규제해역 안에서는 스크러버를 켤 수 없어 쉬어요(0×). 배당은 게이지가 아니라 실제
            리스료 입금으로 정해져요.
          </InfoTip>
        </p>
      </div>
    </div>
  );
}
