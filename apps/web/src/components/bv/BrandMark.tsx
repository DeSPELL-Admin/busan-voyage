// 머리글의 작은 배(지도 배 그림의 귀여운 포인트를 남긴다). 색은 토큰.
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <circle cx="16" cy="16" r="15" className="fill-parchment" />
      <path d="M8 18h16l-2.6 4.2a2 2 0 0 1-1.7.8h-7.4a2 2 0 0 1-1.7-.8Z" className="fill-card stroke-foreground" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="12" y="13" width="7" height="5" rx="1.2" className="fill-card stroke-foreground" strokeWidth="1.6" />
      <rect x="19.5" y="10.5" width="2.6" height="7.5" rx="0.8" className="fill-gold stroke-foreground" strokeWidth="1.4" />
      <path d="M5 25.5q2.75-1.6 5.5 0t5.5 0 5.5 0 5.5 0" fill="none" className="stroke-teal" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
