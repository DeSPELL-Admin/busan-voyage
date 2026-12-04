"use client";

// 브라우저에 남기는 켬/끔 표시(튜토리얼을 봤는지 등). 서버 렌더에서는 serverValue로 본다.
import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};

/** 저장이 막힌 key의 값(사생활 모드·사이트 데이터 차단·용량 초과). 이 탭에서만 기억한다 */
const memory = new Map<string, boolean>();

function read(key: string): boolean {
  const m = memory.get(key);
  if (m !== undefined) return m;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function useLocalFlag(key: string, serverValue = true): [boolean, (v: boolean) => void] {
  const value = useSyncExternalStore(subscribe, () => read(key), () => serverValue);
  const set = useCallback(
    (v: boolean) => {
      try {
        if (v) window.localStorage.setItem(key, "1");
        else window.localStorage.removeItem(key);
        memory.delete(key);
      } catch {
        memory.set(key, v); // 저장이 막혀도 이 탭에서는 닫힌 채로 둔다
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set];
}
