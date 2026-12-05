"use client";

import { useEffect, useState } from "react";
import type { HealthResponse } from "@busan-voyage/shared";

type State = { kind: "loading" } | { kind: "ok"; body: HealthResponse } | { kind: "error" };

/** 서버 /api/health를 불러 연결 상태를 보여 준다. */
export function HealthBadge() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<HealthResponse>) : Promise.reject(r.status)))
      .then((body) => alive && setState({ kind: "ok", body }))
      .catch(() => alive && setState({ kind: "error" }));
    return () => {
      alive = false;
    };
  }, []);

  const text =
    state.kind === "loading"
      ? "서버 확인 중…"
      : state.kind === "error"
        ? "서버 연결 안 됨"
        : `서버 ok · DB ${state.body.db === "up" ? "연결됨" : "연결 안 됨"}`;
  const dot = state.kind === "ok" && state.body.db === "up" ? "bg-success" : state.kind === "loading" ? "bg-gold" : "bg-destructive";

  return (
    <p role="status" className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      {text}
    </p>
  );
}
