import { HealthBadge } from "@/components/HealthBadge";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <section className="w-full max-w-md rounded-xl border border-line bg-panel p-6 shadow-sm">
        <h1 className="font-serif text-2xl font-bold">Busan Voyage</h1>
        <p className="mt-2 text-sm leading-6">
          부산 선박의 스크러버 리스채권 토큰과, 그 배가 지금 어디서 돈을 버는지 보여 주는 투자자 화면.
        </p>
        <div className="mt-4">
          <HealthBadge />
        </div>
      </section>
    </main>
  );
}
