"use client";

// shadcn 문서 「Dark mode · Next.js」의 ThemeProvider(next-themes). <html class="dark">로 다크 테마를 켠다.
import { ThemeProvider as NextThemesProvider } from "next-themes";
import type * as React from "react";

export function ThemeProvider({ children, ...props }: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
