// 참고: Maple 대출 표(카드 없는 표, 얇은 줄, 오른쪽 주소 ↗) · Kamino 수익 표(숫자만 색, 표 아래 회색 한 줄)
// 배당·Reserve·운영자 회차표가 같이 쓴다. 칸은 화면이 정한다.
import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface RoundColumn<R> {
  key: string;
  header: ReactNode;
  cell: (row: R) => ReactNode;
  align?: "left" | "right";
  className?: string;
}

export function RoundHistoryTable<R>({
  title,
  summary,
  columns,
  rows,
  rowKey,
  rowTestId,
  empty,
  footer,
  className,
  labelledBy,
}: {
  title?: ReactNode;
  /** 제목 오른쪽 한 줄(「6회차 중 3회차 기록」) */
  summary?: ReactNode;
  columns: RoundColumn<R>[];
  rows: R[];
  rowKey: (row: R) => string | number;
  rowTestId?: (row: R) => string;
  empty?: ReactNode;
  /** 표 아래 회색 줄(주의 문구, 읽기 오류) */
  footer?: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <section className={cn("grid min-w-0 grid-cols-1 gap-3", className)} aria-labelledby={labelledBy}>
      {title || summary ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {title ? (
            <h2 id={labelledBy} className="font-heading text-xl">
              {title}
            </h2>
          ) : null}
          {summary ? <span className="text-sm text-muted-foreground">{summary}</span> : null}
        </div>
      ) : null}
      <div className="rounded-xl border bg-card px-2 sm:px-3">
        {rows.length === 0 ? (
          <p className="px-2 py-6 text-sm text-muted-foreground">{empty ?? "아직 기록이 없어요."}</p>
        ) : (
          <Table className="min-w-[36rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => (
                  <TableHead key={c.key} scope="col" className={cn("h-11 text-xs font-normal text-muted-foreground", c.align === "right" && "text-right", c.className)}>
                    {c.header}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={rowKey(r)} data-testid={rowTestId?.(r)}>
                  {columns.map((c) => (
                    <TableCell key={c.key} className={cn("tabular h-14 py-2", c.align === "right" && "text-right", c.className)}>
                      {c.cell(r)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {footer ? <div className="grid gap-1 text-xs text-muted-foreground">{footer}</div> : null}
    </section>
  );
}
