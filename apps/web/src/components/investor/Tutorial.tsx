"use client";

// 첫 방문 튜토리얼 3단계(와이어프레임 A). 처음 투자자 화면에 오면 한 번 뜨고, 머리글 「처음이세요?」로 다시 연다.
import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { DEMO_ASSET } from "@/lib/lease/catalog";
import { cn } from "@/lib/utils";
import { Dialog, DialogTop } from "./Dialog";
import { useLease } from "./LeaseProvider";
import { useLocalFlag } from "./useLocalFlag";

const SEEN_KEY = "bv.tutorial.seen";
const OPEN_EVENT = "bv:tutorial";

/** 화면 어디서든 튜토리얼을 그 단계로 연다(청약 화면 설명 카드). 머리글의 TutorialButton이 받는다 */
export function openTutorial(step = 0) {
  window.dispatchEvent(new CustomEvent<number>(OPEN_EVENT, { detail: step }));
}

export function TutorialButton() {
  const [seen, setSeen] = useLocalFlag(SEEN_KEY);
  const [again, setAgain] = useState<number | null>(null);
  const open = again !== null || !seen;
  const close = () => {
    setSeen(true);
    setAgain(null);
  };
  useEffect(() => {
    const on = (e: Event) => setAgain((e as CustomEvent<number>).detail ?? 0);
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
  return (
    <>
      <Button type="button" variant="ghost" className="h-9 px-3 max-sm:px-2" onClick={() => setAgain(0)}>
        <CircleHelp className="sm:hidden" aria-hidden="true" />
        <span className="max-sm:sr-only">처음이세요?</span>
      </Button>
      <Dialog open={open} onClose={close} labelledBy="tut-h">
        <TutorialSteps key={again ?? 0} start={again ?? 0} onDone={close} />
      </Dialog>
    </>
  );
}

function TutorialSteps({ start, onDone }: { start: number; onDone: () => void }) {
  const [step, setStep] = useState(start);
  const { snap } = useLease();
  const a = snap?.asset ?? DEMO_ASSET;
  const keep = a.reserveBps / 100;
  const headId = useId();
  const pages = [
    {
      h: "배에 다는 배기가스 세탁기",
      p: "스크러버를 달면 배가 값싼 연료를 쓰면서도 환경 규제를 지킬 수 있어요. 대신 한 대에 약 20억 원이라, 금융사가 대신 사서 선사에 빌려줘요.",
      ill: <ScrubberIll />,
    },
    {
      h: "정수기 렌탈과 같은 구조예요",
      p: "선사는 스크러버를 쓰는 대가로 매달 리스료를 내고, 그 돈을 토큰(SBL)을 가진 투자자가 지분만큼 나눠 받아요. 소액으로도 참여할 수 있어요.",
      ill: <FlowIll />,
    },
    {
      h: "경보는 미리, 보호는 규칙대로",
      p: "게이지가 떨어져도 당장 돈이 묶이지 않아요. 배당 보관은 실제 입금 기록으로만 정해지고, 규칙과 기록은 모두 솔라나에 남아요.",
      ill: (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1 rounded-xl bg-warning-soft p-3">
            <b className="font-heading font-normal text-warning">경제성 게이지</b>
            <span className="text-sm">선사가 스크러버로 연료비를 잘 아끼는지 보여 주는 조기 경보예요. 내 배당은 바뀌지 않아요.</span>
          </div>
          <div className="grid gap-1 rounded-xl bg-success-soft p-3">
            <b className="font-heading font-normal text-success">입금 보호 규칙</b>
            <span className="text-sm">
              리스료가 마감 뒤 {a.lateAfterDays}일을 넘겨 들어오면 그 회차 배당의 {keep}%를 보관했다가, 정상 입금이 {a.releaseAfterNormal}번 이어지면 돌려줘요.
            </span>
          </div>
        </div>
      ),
    },
  ];
  const pg = pages[step]!;
  const last = step === pages.length - 1;
  return (
    <>
      <DialogTop onClose={onDone} closeLabel="튜토리얼 닫기">
        <span className="text-sm text-muted-foreground">
          처음 오셨나요? · {step + 1} / {pages.length}
        </span>
      </DialogTop>
      {pg.ill}
      <div className="grid gap-2">
        <h2 id="tut-h" className="font-heading text-2xl" aria-describedby={headId}>
          {pg.h}
        </h2>
        <p id={headId} className="text-muted-foreground">
          {pg.p}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5" aria-hidden="true">
          {pages.map((_, i) => (
            <i key={i} className={cn("h-2 rounded-full transition-all", i === step ? "w-5 bg-teal" : "w-2 bg-muted-foreground/25")} />
          ))}
        </div>
        <div className="flex gap-2">
          {step > 0 ? (
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => setStep(step - 1)}>
              이전
            </Button>
          ) : (
            <Button type="button" variant="ghost" className="h-10 px-4" onClick={onDone}>
              건너뛰기
            </Button>
          )}
          {last ? (
            <Button asChild className="h-10 px-4">
              <Link href="/subscribe" onClick={onDone}>
                청약 보러 가기
              </Link>
            </Button>
          ) : (
            <Button type="button" className="h-10 px-4" onClick={() => setStep(step + 1)}>
              다음
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function ScrubberIll() {
  return (
    <svg className="h-auto w-full rounded-xl bg-[#d8eff6]" viewBox="0 0 480 170" role="img" aria-label="배 굴뚝에 달린 스크러버(주황 띠)가 배기가스를 씻어 내는 그림">
      <path d="M0 132 Q40 122 80 132 T160 132 T240 132 T320 132 T400 132 T480 132 V170 H0 Z" fill="#55B8EE" />
      <path d="M70 108 H390 L360 146 H100 Z" fill="#fff" stroke="#2E3A59" strokeWidth="4" strokeLinejoin="round" />
      <rect x="130" y="80" width="150" height="30" rx="8" fill="#FFF1D2" stroke="#2E3A59" strokeWidth="4" />
      <rect x="290" y="44" width="40" height="66" rx="6" fill="#fff" stroke="#2E3A59" strokeWidth="4" />
      <rect x="284" y="62" width="52" height="16" rx="8" fill="#FF8A3D" stroke="#2E3A59" strokeWidth="3.5" />
      <circle cx="312" cy="30" r="11" fill="#fff" stroke="#2E3A59" strokeWidth="3" />
      <circle cx="334" cy="16" r="8" fill="#fff" stroke="#2E3A59" strokeWidth="3" />
      <text x="352" y="74" fontSize="18" fill="#2E3A59" style={{ fontFamily: "var(--font-jua)" }}>
        스크러버
      </text>
      <text x="350" y="22" fontSize="15" fill="#2E3A59" style={{ fontFamily: "var(--font-jua)" }}>
        깨끗해진 배기가스
      </text>
    </svg>
  );
}

function FlowIll() {
  const box = (x: number, label: string, fill: string) => (
    <g>
      <rect x={x} y="56" width="124" height="56" rx="14" fill={fill} stroke="#2E3A59" strokeWidth="4" />
      <text x={x + 62} y="91" fontSize="18" textAnchor="middle" fill="#2E3A59" style={{ fontFamily: "var(--font-jua)" }}>
        {label}
      </text>
    </g>
  );
  const arrow = (x: number) => (
    <path d={`M${x} 84 H${x + 26} M${x + 18} 76 L${x + 27} 84 L${x + 18} 92`} fill="none" stroke="#2E3A59" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
  );
  return (
    <svg className="h-auto w-full rounded-xl bg-[#d8eff6]" viewBox="0 0 480 170" role="img" aria-label="선사가 리스료를 내면 발행사 금고를 거쳐 투자자에게 나뉘는 흐름">
      {box(14, "선사", "#fff")}
      {arrow(142)}
      {box(178, "발행사 금고", "#FFC93C")}
      {arrow(306)}
      {box(342, "투자자 (나)", "#DDF6EA")}
      <text x="160" y="140" fontSize="15" textAnchor="middle" fill="#2E3A59">
        매달 리스료
      </text>
      <text x="324" y="140" fontSize="15" textAnchor="middle" fill="#2E3A59">
        지분만큼 배당
      </text>
    </svg>
  );
}
