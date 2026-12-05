import type { Metadata } from "next";
import { Gowun_Dodum, Jua, Noto_Sans_KR, Noto_Serif_KR } from "next/font/google";
import { Providers } from "@/components/investor/Providers";
import "./globals.css";

const sans = Noto_Sans_KR({
  variable: "--font-noto-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const serif = Noto_Serif_KR({
  variable: "--font-noto-serif",
  subsets: ["latin"],
  weight: ["600", "700"],
});

// 메인 지도(작은 지구)의 둥근 제목·본문 글꼴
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${sans.variable} ${serif.variable} ${jua.variable} ${gowun.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {/* 지갑·리스 상태·알림 모달. 지도 화면에서도 ECA 알림이 떠야 해서 루트에 둔다 */}
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
