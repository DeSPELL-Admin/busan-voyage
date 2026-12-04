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

function read(key: string): boolean {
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
      } catch {
        // 사생활 모드 등에서 저장이 막히면 이번 화면에서만 기억하지 못한다
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set];
}
