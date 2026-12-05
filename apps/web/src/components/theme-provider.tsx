"use client";

// shadcn 문서 「Dark mode · Next.js」의 ThemeProvider(next-themes). <html class="dark">로 다크 테마를 켠다.
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import { useEffect } from "react";
import type * as React from "react";

// layout.tsx viewport.themeColor와 같은 값(밝게 --background, 어둡게 --background)
const BAR = { light: "#faf7f0", dark: "#10142a" } as const;

export function ThemeProvider({ children, ...props }: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider {...props}>
      <ThemeColorSync />
      {children}
    </NextThemesProvider>
  );
}

/** 테마 고르개로 시스템 설정을 덮어쓰면 브라우저 위 띠 색(theme-color)도 따라 바꾼다 */
function ThemeColorSync() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (resolvedTheme !== "light" && resolvedTheme !== "dark") return;
    for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = BAR[resolvedTheme];
  }, [resolvedTheme]);
  return null;
}
