"use client";

// 네이티브 <dialog>(showModal): 포커스 가두기·Esc 닫기를 브라우저가 맡는다.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import "./investor.css";

export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  // 렌더마다 맞춘다. Esc로 브라우저가 먼저 닫은 뒤 다음 알림이 이어지면(open이 계속 true) 다시 연다.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  });

  // Next가 화면을 숨길 때(Activity) 열린 대화상자를 닫는다
  useLayoutEffect(() => {
    const d = ref.current;
    return () => d?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="ivd"
      aria-labelledby={labelledBy}
      onClose={() => open && onClose()}
      onClick={(e) => {
        // 바깥(backdrop)을 누르면 닫는다
        if (e.target === ref.current) onClose();
      }}
    >
      {open ? children : null}
    </dialog>
  );
}
