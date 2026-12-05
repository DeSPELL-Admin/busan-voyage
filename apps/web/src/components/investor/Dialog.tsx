"use client";

// 네이티브 <dialog>(showModal): 포커스 가두기·Esc 닫기를 브라우저가 맡는다.
// 모양은 shadcn Dialog(가운데 카드, 1px 선, 부드러운 그림자, 오른쪽 위 ×)를 따른다. Radix Dialog 대신 네이티브를 남긴 까닭:
// Next가 화면을 숨길 때(Activity) 포털로 뜬 창이 남는 문제를 피하려고.
import { X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Dialog({
  open,
  onClose,
  labelledBy,
  children,
  className,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  className?: string;
  testId?: string;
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
      aria-labelledby={labelledBy}
      data-testid={testId}
      className={cn(
        // Tailwind preflight가 margin:0으로 가운데 맞춤을 지우므로 m-auto. 키가 작은 화면에서는 안에서 스크롤
        "m-auto max-h-[calc(100dvh-24px)] w-full max-w-[min(32rem,calc(100vw-24px))] overflow-auto rounded-2xl border bg-popover p-0 text-popover-foreground shadow-xl backdrop:bg-[#10142a]/55 backdrop:backdrop-blur-[2px]",
        className,
      )}
      onClose={() => open && onClose()}
      onClick={(e) => {
        // 바깥(backdrop)을 누르면 닫는다
        if (e.target === ref.current) onClose();
      }}
    >
      {open ? <div className="grid gap-4 p-5 sm:p-6">{children}</div> : null}
    </dialog>
  );
}

/** 대화상자 윗줄: 작은 머리말이나 제목 + 오른쪽 × */
export function DialogTop({ children, onClose, closeLabel = "닫기" }: { children: ReactNode; onClose: () => void; closeLabel?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="grid min-w-0 gap-1">{children}</div>
      <Button type="button" variant="ghost" size="icon" className="-mt-1 -mr-2 shrink-0 rounded-full" aria-label={closeLabel} onClick={onClose}>
        <X />
      </Button>
    </div>
  );
}
