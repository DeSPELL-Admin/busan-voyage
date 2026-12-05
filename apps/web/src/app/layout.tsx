import type { Metadata, Viewport } from "next";
import { Gowun_Dodum, Jua, Noto_Sans_KR } from "next/font/google";
import { Providers } from "@/components/investor/Providers";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const sans = Noto_Sans_KR({
  variable: "--font-noto-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

// 귀여운 포인트: 제목·브랜드는 둥근 Jua, 지도 패널 본문은 Gowun
const jua = Jua({
  variable: "--font-jua",
  subsets: ["latin"],
  weight: "400",
});

const gowun = Gowun_Dodum({
  variable: "--font-gowun",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "Busan Voyage",
  description: "부산 선박 스크러버 리스채권 토큰 투자자 화면",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf7f0" },
    { media: "(prefers-color-scheme: dark)", color: "#10142a" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // next-themes가 그리기 전에 class를 바꾸므로 suppressHydrationWarning(shadcn 다크 모드 문서)
    <html lang="ko" suppressHydrationWarning className={`${sans.variable} ${jua.variable} ${gowun.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {/* 지갑·리스 상태·알림. 지도 화면에서도 ECA 알림이 떠야 해서 루트에 둔다 */}
          <Providers>{children}</Providers>
        </ThemeProvider>
      </body>
    </html>
  );
}
