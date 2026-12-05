"use client";

// 알림 모달 본문(와이어프레임 C). 「왜? / 지금은? / 내 배당」 세 칸.
// 경제성 알림(ECA·게이지)은 배당이 그대로라 「변화 없어요」, 입금 지연·미입금은 이번 회차 배당이 어떻게 바뀌는지 보인다.
import Link from "next/link";
import { useState } from "react";
import { Pill } from "@/components/bv/StatusBadge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DialogTop } from "./Dialog";
import type { InvestorAlert } from "@/lib/alerts";
import { shipByMapId } from "@/lib/lease/catalog";
import type { AssetInfo } from "@/lib/lease/types";
import { formatAmount } from "@/lib/money";

/** 받침 있으면 a, 없으면 b(이/가, 은/는) */
export function josa(word: string, a: string, b: string): string {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${a}(${b})`;
  return (c - 0xac00) % 28 ? a : b;
}

interface Copy {
  badge: string;
  title: string;
  why: string;
  now: string;
  mine: { changed: boolean; head: string; body: string };
  next: string[];
}

function copyFor(alert: InvestorAlert, asset: AssetInfo): Copy {
  const keep = asset.reserveBps / 100;
  const usd = (u: bigint) => `${formatAmount(u, asset.usdcDecimals)} USDC`;
  const unchanged = { changed: false, head: "변화 없어요.", body: "배당은 실제 리스료 입금 기록으로만 결정돼요." };
  const lateRule = `리스료가 마감 뒤 ${asset.lateAfterDays}일을 넘겨 들어오면, 그때 그 회차 배당의 ${keep}%가 보관돼요.`;
  switch (alert.kind) {
    case "eca": {
      const ship = shipByMapId(alert.shipId)?.name ?? `선박 ${alert.shipId}`;
      return {
        badge: "경보 · 주의",
        title: `${ship}${josa(ship, "이", "가")} 배출규제해역(${alert.zoneName})에 들어갔어요`,
        why: `${alert.zoneName}${josa(alert.zoneName, "은", "는")} 황이 적은 비싼 연료만 써야 하는 바다예요. 여기서는 스크러버를 켤 수 없어 값싼 연료로 아끼던 돈이 0이 돼요. 그래서 오늘 경제성 게이지가 0×예요.`,
        now: "배는 계획한 항로대로 가고 있고, 선사의 리스료 입금 기록에는 변화가 없어요.",
        mine: unchanged,
        next: [
          "해역을 벗어나면 게이지가 다시 올라가요.",
          "이런 날이 오래 이어지면 선사가 스크러버로 아끼는 돈이 줄어, 리스료를 내기 빠듯해질 수 있어요.",
          lateRule,
        ],
      };
    }
    case "gauge": {
      const ship = shipByMapId(alert.shipId)?.name ?? `선박 ${alert.shipId}`;
      return {
        badge: "경보 · 주의",
        title: `${ship}의 경제성 게이지가 위험 구간이에요`,
        why: `스크러버로 아끼는 연료비가 그날 리스료의 ${alert.coverage.toFixed(1)}배에 그쳐요. 연료 값 차이가 줄었거나 배가 덜 움직이면 이래요.`,
        now: "선사의 리스료 입금 기록에는 변화가 없어요. 게이지는 미리 알려 주는 경보예요.",
        mine: unchanged,
        next: ["연료 값 차이가 다시 벌어지거나 배가 더 달리면 게이지가 올라가요.", "위험 구간이 오래 이어지면 리스료를 내기 빠듯해질 수 있어요.", lateRule],
      };
    }
    case "late":
      return {
        badge: "입금 지연",
        title: `${alert.round}회차 리스료가 ${alert.daysLate !== null ? `${alert.daysLate}일 ` : ""}늦게 들어왔어요`,
        why: `선사가 마감일 뒤 ${asset.lateAfterDays}일을 넘겨 리스료를 냈어요. 규칙에 따라 이번 회차 내 배당의 ${keep}%를 Reserve에 보관해요.`,
        now: `리스료는 들어왔어요. 정상 입금이 ${asset.releaseAfterNormal}번 이어지면 보관분이 풀려요.`,
        mine: {
          changed: true,
          head: `이번 회차는 ${usd(alert.myPayout)} 바로 받고, ${usd(alert.myReserved)} 보관돼요.`,
          body: "보관 비율은 솔라나 프로그램이 입금 기록대로 정해요. 운영사도 임의로 바꿀 수 없어요.",
        },
        next: [
          "다음 회차도 늦으면 그 회차 배당도 같은 비율로 보관돼요.",
          `정상 입금이 ${asset.releaseAfterNormal}번 이어지면 누구나 해제를 부를 수 있고, 풀린 몫은 Reserve 화면에서 받아요.`,
          "선사가 리스료를 끝내 내지 못하면 원금 손실이 생길 수 있어요.",
        ],
      };
    case "missed":
      return {
        badge: "미입금",
        title: `${alert.round}회차 리스료가 들어오지 않았어요`,
        // 프로그램은 마감 + 유예가 지난 회차를 금액 0으로 한 번 기록하고 끝낸다. 같은 회차에 나중 입금은 없다(DES-868)
        why: `마감 뒤 ${asset.lateAfterDays}일이 지나도록 선사의 리스료가 들어오지 않아, 이 회차를 미입금으로 기록했어요.`,
        now: `보관 중인 Reserve는 그대로 있어요. 해제에 필요한 연속 정상 입금(${asset.releaseAfterNormal}번)은 처음부터 다시 세요.`,
        mine: { changed: true, head: "이번 회차 배당은 없어요.", body: "배당은 실제로 들어온 리스료에서만 나가요. 이미 받은 배당과 보관 중인 내 몫은 줄지 않아요." },
        next: [`다음 회차부터 정상 입금이 ${asset.releaseAfterNormal}번 이어지면 보관분이 풀려요.`, "선사가 리스료를 끝내 내지 못하면 원금 손실이 생길 수 있어요."],
      };
  }
}

/** 띠에 쓰는 한 줄(입금 알림만 띠로 뜬다) */
export function alertHeadline(alert: InvestorAlert): string {
  if (alert.kind === "late") return `${alert.round}회차 리스료가 ${alert.daysLate !== null ? `${alert.daysLate}일 ` : ""}늦게 들어와 배당 일부가 Reserve에 보관됐어요.`;
  if (alert.kind === "missed") return `${alert.round}회차 리스료가 들어오지 않아 이번 회차 배당은 없어요.`;
  return "선박 경보가 있어요.";
}

export function AlertBody({ alert, asset, titleId, onClose }: { alert: InvestorAlert; asset: AssetInfo; titleId: string; onClose: () => void }) {
  const c = copyFor(alert, asset);
  const [basis, setBasis] = useState(false);
  const econ = alert.kind === "eca" || alert.kind === "gauge";
  const rows = [
    { k: "왜?", v: c.why },
    { k: "지금은?", v: c.now },
  ];
  return (
    <div className="grid gap-4" data-testid="alert-modal" data-alert-kind={alert.kind}>
      <DialogTop onClose={onClose} closeLabel="알림 닫기">
        <Pill tone={alert.kind === "missed" ? "danger" : "warning"} className="justify-self-start">
          {c.badge}
        </Pill>
        <h2 id={titleId} className="font-heading text-2xl leading-snug">
          {c.title}
        </h2>
      </DialogTop>
      <dl className="grid gap-3 text-sm">
        {rows.map((r) => (
          <div key={r.k} className="grid gap-1 sm:grid-cols-[5rem_1fr] sm:gap-3">
            <dt className="font-medium text-muted-foreground">{r.k}</dt>
            <dd>{r.v}</dd>
          </div>
        ))}
        <div className="grid gap-1 sm:grid-cols-[5rem_1fr] sm:gap-3">
          <dt className="font-medium text-muted-foreground">내 배당</dt>
          <dd className={cn("grid gap-1 rounded-xl p-3", c.mine.changed ? "bg-warning-soft" : "bg-success-soft")}>
            <b className={cn("font-semibold", c.mine.changed ? "text-warning" : "text-success")}>{c.mine.head}</b>
            <p>{c.mine.body}</p>
          </dd>
        </div>
      </dl>
      <div className="grid gap-1.5">
        <h3 className="text-sm font-semibold">앞으로 일어날 수 있는 일</h3>
        <ol className="grid list-decimal gap-1 pl-5 text-sm text-muted-foreground marker:text-foreground">
          {c.next.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      </div>
      {econ && basis ? (
        <div className="grid gap-1 rounded-xl bg-muted/60 p-3 text-sm">
          <b className="font-semibold">경제성 게이지 계산</b>
          <p>
            게이지 = 스크러버를 켠 시간 비율 × 하루 연료 사용량 × (저유황유 − 고유황유 값 차이) ÷ 하루치 리스료. 1×면 아낀 연료비로 그날 리스료를 딱 낼 수
            있다는 뜻이에요. 배출규제해역 안에서는 스크러버를 못 켜서 0×예요.
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        {econ ? (
          <>
            <Button type="button" variant="outline" className="h-10 px-4" aria-expanded={basis} onClick={() => setBasis((b) => !b)}>
              계산 근거 {basis ? "접기" : "보기"}
            </Button>
            <Button asChild className="h-10 px-4">
              <Link href="/" onClick={onClose}>
                지도에서 배 보기
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button asChild variant="outline" className="h-10 px-4">
              <Link href="/reserve" onClick={onClose}>
                Reserve 보기
              </Link>
            </Button>
            <Button asChild className="h-10 px-4">
              <Link href="/dividends" onClick={onClose}>
                배당 내역 보기
              </Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
