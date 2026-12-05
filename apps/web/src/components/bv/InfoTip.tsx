"use client";

// 칸마다 붙던 긴 설명을 ⓘ로 줄인다(참고 화면 공통: Centrifuge·Kamino 라벨 옆 ⓘ). 휴대폰에서도 열리게 툴팁 대신 눌러 여는 팝오버
import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function InfoTip({ children, label = "설명 보기" }: { children: ReactNode; label?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-72 p-3 text-sm text-pretty">{children}</PopoverContent>
    </Popover>
  );
}
