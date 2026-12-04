"use client";

// 첫 방문 튜토리얼 3단계(와이어프레임 A). 처음 투자자 화면에 오면 한 번 뜨고, 머리글 「처음이세요?」로 다시 연다.
import Link from "next/link";
import { useId, useState } from "react";
import { DEMO_ASSET } from "@/lib/lease/catalog";
import { Dialog } from "./Dialog";
import { useLease } from "./LeaseProvider";
import { useLocalFlag } from "./useLocalFlag";

const SEEN_KEY = "bv.tutorial.seen";

export function TutorialButton() {
  const [seen, setSeen] = useLocalFlag(SEEN_KEY);
  const [again, setAgain] = useState(false);
  const open = again || !seen;
  const close = () => {
    setSeen(true);
    setAgain(false);
  };
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setAgain(true)}>
        처음이세요?
      </button>
      <Dialog open={open} onClose={close} labelledBy="tut-h">
        <TutorialSteps onDone={close} />
      </Dialog>
    </>
  );
}

function TutorialSteps({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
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
        <div className="two">
          <div style={{ color: "#8A5300", background: "#FFE9C2" }}>
            <b className="j">경제성 게이지</b>
            <span style={{ color: "#2E3A59", fontSize: 15 }}>선사가 스크러버로 연료비를 잘 아끼는지 보여 주는 조기 경보예요. 내 배당은 바뀌지 않아요.</span>
          </div>
          <div style={{ color: "#137A55", background: "#DDF6EA" }}>
            <b className="j">입금 보호 규칙</b>
            <span style={{ color: "#2E3A59", fontSize: 15 }}>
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
    <div className="pn">
      <div className="dh">
        <span className="mute small">
          처음 오셨나요? · {step + 1} / {pages.length}
        </span>
        <button type="button" className="x" aria-label="튜토리얼 닫기" onClick={onDone}>
          ×
        </button>
      </div>
      {pg.ill}
      <h2 id="tut-h" aria-describedby={headId}>
        {pg.h}
      </h2>
      <p id={headId}>{pg.p}</p>
      <div className="row">
        <div className="dots" aria-hidden="true">
          {pages.map((_, i) => (
            <i key={i} className={i === step ? "on" : ""} />
          ))}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {step > 0 ? (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              이전
            </button>
          ) : (
            <button type="button" className="btn" onClick={onDone}>
              건너뛰기
            </button>
          )}
          {last ? (
            <Link className="btn pri" href="/subscribe" onClick={onDone}>
              청약 보러 가기
            </Link>
          ) : (
            <button type="button" className="btn pri" onClick={() => setStep(step + 1)}>
              다음
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ScrubberIll() {
  return (
    <svg className="ill" viewBox="0 0 480 170" role="img" aria-label="배 굴뚝에 달린 스크러버(주황 띠)가 배기가스를 씻어 내는 그림">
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
    <svg className="ill" viewBox="0 0 480 170" role="img" aria-label="선사가 리스료를 내면 발행사 금고를 거쳐 투자자에게 나뉘는 흐름">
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
