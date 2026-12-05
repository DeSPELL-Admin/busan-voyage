"use client";

// 메인 지도: 작은 3D 지구 위의 리스 선박. 패널 뼈대는 여기서 그리고, 내용과 캔버스는 engine.ts가 채운다.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { MapWalletPill } from "../investor/MapWalletPill";
import "./voyage.css";

export function VoyageMap() {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // 선박 패널의 「추가 청약」(engine.ts가 그림)을 청약 화면으로 잇는다
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const go = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("#sub")) router.push("/subscribe");
    };
    el.addEventListener("click", go);
    return () => el.removeEventListener("click", go);
  }, [router]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    // three.js는 첫 화면 묶음에서 빼고 따로 불러온다
    import("./engine").then(({ startVoyage }) => {
      if (!cancelled) stop = startVoyage(el);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <div className="vm" ref={root}>
      <div id="load">작은 지구에 물을 채우는 중…</div>
      <div id="stage" />
      <div id="labels" />
      <div id="frame" />

      <header id="hdr" className="fp">
        <h1>
          Busan Voyage<small>스크러버 리스 모니터</small>
        </h1>
        <nav aria-label="화면">
          <Link className="on" href="/" aria-current="page">항해 지도</Link>
          <Link href="/subscribe">청약</Link>
          <Link href="/dividends">배당 내역</Link>
          <Link href="/reserve">Reserve</Link>
        </nav>
      </header>

      <div id="clk" className="fp">
        <div className="t">
          <span id="simT">—</span>
          <small>
            예시 항적 · 실제 AIS 아님<span className="kst"> · KST · 부산은 <span id="phase">낮</span></span>
          </small>
        </div>
        <div className="seg" id="spd" role="group" aria-label="재생 속도">
          <button data-r="0" aria-label="일시정지">❚❚</button>
          <button data-r="60" aria-label="1분/초">▶<span className="u"> 1분/초</span></button>
          <button data-r="600" className="on" aria-label="10분/초">▶▶<span className="u"> 10분/초</span></button>
          <button data-r="3600" aria-label="1시간/초">▶▶▶<span className="u"> 1시간/초</span></button>
        </div>
        <MapWalletPill />
      </div>

      <aside id="fleet" className="fp">
        <div className="ttl">내 리스 선박</div>
        <div className="list" id="fleetList" />
        <label className="tg">
          <input type="checkbox" id="ghosts" defaultChecked /> 주변 선박 표시
        </label>
        <button className="btn pri" id="tourBtn">▶ 항해 투어 보기</button>
        <div className="note">항적은 지도 항로를 이어 만든 예시예요(실제 AIS 기록 아님). 보유·배당도 데모용 샘플이에요.</div>
      </aside>

      <aside id="ship" className="fp" />

      <div id="tick" className="fp">
        <b>항해 일지</b>
        <span id="tickTxt">항적 리플레이를 시작했어요.</span>
      </div>

      <div id="leg" className="fp">
        <div>
          <svg viewBox="0 0 24 12">
            <line x1="2" y1="6" x2="22" y2="6" stroke="#2E3A59" strokeWidth="7" strokeLinecap="round" />
            <line x1="2" y1="6" x2="22" y2="6" stroke="#FFC93C" strokeWidth="4" strokeLinecap="round" />
          </svg>
          지나온 항적
        </div>
        <div>
          <svg viewBox="0 0 24 12">
            <rect width="24" height="12" rx="6" fill="#55B8EE" />
            <circle cx="6" cy="6" r="3" fill="#fff" stroke="#2E3A59" strokeWidth="1.5" />
            <circle cx="18" cy="6" r="3" fill="#fff" stroke="#2E3A59" strokeWidth="1.5" />
          </svg>
          남은 항로
        </div>
        <div>
          <svg viewBox="0 0 24 12">
            <defs>
              <pattern id="hp" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill="#FFE3DF" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="#F0544F" strokeWidth="2.4" />
              </pattern>
            </defs>
            <rect x="1" y="1" width="22" height="10" rx="3" fill="url(#hp)" stroke="#F0544F" strokeWidth="1.5" />
          </svg>
          배출규제해역(ECA)
        </div>
        <div>
          <svg viewBox="0 0 24 12">
            <rect x="2" y="2" width="20" height="8" rx="4" fill="#FF8A3D" stroke="#2E3A59" strokeWidth="1.5" />
          </svg>
          스크러버(주황 띠)
        </div>
      </div>

      <div id="nav" className="fp">
        <div id="pos">—</div>
        <div className="zb">
          <button id="zin" aria-label="확대">+</button>
          <button id="zout" aria-label="축소">−</button>
          <button id="zhome" aria-label="동아시아 전체">⌂</button>
        </div>
      </div>

      <div id="toast" className="fp" role="status" />
      <div id="cap" className="fp">
        <svg className="mas" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="36" r="24" fill="#fff" stroke="#2E3A59" strokeWidth="3" />
          <path d="M12 22 Q32 6 52 22 L50 27 Q32 19 14 27 Z" fill="#2E3A59" />
          <rect x="13" y="24" width="38" height="5" rx="2.5" fill="#FFC93C" stroke="#2E3A59" strokeWidth="2" />
          <circle cx="32" cy="16" r="3" fill="#FFC93C" />
          <circle cx="23" cy="37" r="3.2" fill="#2E3A59" />
          <circle cx="41" cy="37" r="3.2" fill="#2E3A59" />
          <circle cx="24" cy="36" r="1" fill="#fff" />
          <circle cx="42" cy="36" r="1" fill="#fff" />
          <path d="M26 43 L38 43 L32 51 Z" fill="#FF9F1C" stroke="#2E3A59" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="16" cy="44" r="3.5" fill="#FFB4A8" opacity=".8" />
          <circle cx="48" cy="44" r="3.5" fill="#FFB4A8" opacity=".8" />
        </svg>
        <div className="bd">
          <h3 id="capH" />
          <p id="capP" />
          <div className="row">
            <div className="dots" id="capD" />
            <div style={{ display: "flex", gap: 6 }}>
              <button className="btn" id="capX">건너뛰기</button>
              <button className="btn pri" id="capN">다음</button>
            </div>
          </div>
        </div>
      </div>
      <div id="fps" hidden />
    </div>
  );
}
